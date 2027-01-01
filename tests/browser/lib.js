// Shared by the browser tests: a server that behaves like the hosts, test pictures and readers.
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const playwright = require('playwright');
const { crc32 } = require('../../public/scripts/core.js');

const ROOT = path.join(__dirname, '..', '..');
const SITE = path.join(ROOT, 'public');
const BROWSER = process.env.BROWSER || 'chromium';
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png',
};

const launch = () => playwright[BROWSER].launch();

// The headers Cloudflare adds to every page, from public/_headers.
function siteHeaders() {
  const lines = fs.readFileSync(path.join(SITE, '_headers'), 'utf8').split('\n').filter((line) => /^\s+\S+:/.test(line));
  return Object.fromEntries(lines.map((line) => [line.slice(0, line.indexOf(':')).trim(), line.slice(line.indexOf(':') + 1).trim()]));
}

// Folders serve index.html, a missing slash is redirected and unknown addresses get 404.html.
async function serve({ root = SITE, prefix = '/', headers = siteHeaders(), files = {} } = {}) {
  const server = http.createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://localhost');
    const send = (status, type, body) => {
      response.writeHead(status, { ...headers, 'Content-Type': type, 'Cache-Control': 'no-cache' });
      response.end(body);
    };
    if (files[pathname] !== undefined) return send(200, TYPES[path.extname(pathname)], files[pathname]);
    let file = path.join(root, decodeURIComponent(pathname.slice(prefix.length)));
    if (!pathname.startsWith(prefix) || !file.startsWith(root) || path.basename(file) === '_headers') file = '';
    if (file && fs.existsSync(file) && fs.statSync(file).isDirectory()) {
      if (!pathname.endsWith('/')) {
        response.writeHead(307, { Location: `${pathname}/` });
        return response.end();
      }
      file = path.join(file, 'index.html');
    }
    if (!file || !fs.existsSync(file)) return send(404, TYPES['.html'], fs.readFileSync(path.join(SITE, '404.html')));
    return send(200, TYPES[path.extname(file)] || 'application/octet-stream', fs.readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}${prefix}`,
    close: () => new Promise((resolve) => {
      server.closeAllConnections();
      server.close(resolve);
    }),
  };
}

// The site under test: SITE_URL (for example `wrangler dev`) or the server above.
const site = () => (process.env.SITE_URL ? { url: process.env.SITE_URL, close: async () => {} } : serve());

// Everything a visitor would see as a broken page.
function watch(page) {
  const problems = [];
  page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('requestfailed', (request) => {
    const error = request.failure()?.errorText;
    // Browsers drop an icon that is still loading when the next page opens (seen in Firefox).
    if (request.url().includes('/icons/') && /ABORTED|cancell?ed/i.test(error)) return;
    problems.push(`failed: ${request.url()} ${error}`);
  });
  page.on('response', (response) => { if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`); });
  return problems;
}

// Waits until the function, run in the page, returns true. (Works under the page's security rules.)
async function until(page, check, arg, timeout = 60000) {
  const end = Date.now() + timeout;
  while (!(await page.evaluate(check, arg))) {
    if (Date.now() > end) throw new Error(`Timed out waiting for ${check}`);
    await page.waitForTimeout(100);
  }
}

// ---- Test pictures, drawn by the browser itself ----
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'imagetoolkit-'));

function file(name, data) {
  const target = path.join(folder, name);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, data);
  return target;
}

async function picture(page, options) {
  const data = await page.evaluate(({ width, height, color = '#c33', mark, noise = 0, type = 'image/jpeg', quality = 0.9, transparent }) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    context.fillStyle = color;
    if (transparent) context.fillRect(width / 4, height / 4, width / 2, height / 2);
    else context.fillRect(0, 0, width, height);
    let seed = 7;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let i = 0; i < noise; i++) {
      context.fillStyle = `hsl(${random() * 360} 70% 50%)`;
      context.fillRect(random() * width, random() * height, (random() * width) / 12, (random() * height) / 12);
    }
    if (mark) {
      context.fillStyle = mark; // top left corner, to check which way up a result is
      context.fillRect(0, 0, width / 3, height / 3);
    }
    const url = canvas.toDataURL(type, quality);
    canvas.width = 0;
    canvas.height = 0;
    return url.slice(url.indexOf(',') + 1);
  }, options);
  return Buffer.from(data, 'base64');
}

// Adds a camera orientation tag to a JPEG (6 = turn a quarter clockwise to view).
function turned(jpeg, orientation = 6) {
  const tiff = Buffer.from([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0]);
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const marker = Buffer.from([0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255]);
  return Buffer.concat([jpeg.subarray(0, 2), marker, body, jpeg.subarray(2)]);
}

// Files every tool has to skip, with the message it should show.
const badFiles = () => [
  [file('empty.jpg', ''), 'This file is empty'],
  [file('notes.jpg', 'just some text'), 'This is not a photo'],
  [file('broken.jpg', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 7)])), "Can't open this photo. It may be damaged or too large."],
  [file('phone.heic', Buffer.concat([Buffer.from('\0\0\0\x18ftypheic', 'latin1'), Buffer.alloc(200)])), "This browser can't open HEIC photos yet"],
];

// ---- Reading results ----
async function download(page, selector) {
  const [result] = await Promise.all([page.waitForEvent('download'), page.click(selector)]);
  return { name: result.suggestedFilename(), data: fs.readFileSync(await result.path()) };
}

function readPdf(data) {
  const text = data.toString('latin1');
  const xref = Number(text.match(/startxref\n(\d+)\n%%EOF\n$/)[1]);
  assert.ok(text.startsWith('xref\n', xref), 'the cross-reference table is where the file says');
  text.slice(xref).match(/^\d{10} 00000 n /gm).forEach((line, i) => {
    assert.ok(text.startsWith(`${i + 1} 0 obj`, Number(line.slice(0, 10))), `object ${i + 1} is where the table says`);
  });
  const boxes = [...text.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map((m) => [Math.round(m[1]), Math.round(m[2])]);
  const images = [...text.matchAll(/\/Subtype \/Image \/Width (\d+) \/Height (\d+) [^\n]*\/Length (\d+) >>\nstream\n/g)].map((m) => {
    const start = m.index + m[0].length;
    return { width: Number(m[1]), height: Number(m[2]), data: data.subarray(start, start + Number(m[3])) };
  });
  assert.strictEqual(images.length, boxes.length);
  return { boxes, images };
}

function readZip(data) {
  const end = data.length - 22;
  assert.strictEqual(data.readUInt32LE(end), 0x06054b50, 'ZIP ending');
  let entry = data.readUInt32LE(end + 16);
  return Array.from({ length: data.readUInt16LE(end + 10) }, () => {
    const size = data.readUInt32LE(entry + 20);
    const nameLength = data.readUInt16LE(entry + 28);
    const local = data.readUInt32LE(entry + 42);
    const name = data.subarray(entry + 46, entry + 46 + nameLength).toString('utf8');
    const start = local + 30 + data.readUInt16LE(local + 26) + data.readUInt16LE(local + 28);
    const content = data.subarray(start, start + size);
    assert.strictEqual(crc32(content), data.readUInt32LE(entry + 16), `checksum of ${name}`);
    entry += 46 + nameLength;
    return { name, data: content };
  });
}

// Size of an encoded picture and its colours at some points (fractions of width and height).
function look(page, data, points = []) {
  return page.evaluate(async ({ base64, points: at }) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes]));
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0);
    const colours = at.map(([x, y]) => [...context.getImageData(Math.floor(x * bitmap.width), Math.floor(y * bitmap.height), 1, 1).data]);
    const result = { width: bitmap.width, height: bitmap.height, colours };
    bitmap.close();
    canvas.width = 0;
    canvas.height = 0;
    return result;
  }, { base64: data.toString('base64'), points });
}

const near = (colour, wanted) => wanted.every((value, i) => Math.abs(colour[i] - value) < 40);

module.exports = {
  ROOT, SITE, BROWSER, launch, serve, site, watch, until, file, picture, turned, badFiles, download, readPdf, readZip, look, near,
};
