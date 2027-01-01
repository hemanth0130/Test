// A 50-photo batch on a simulated iPhone. Every decoded picture is counted (canvases, bitmaps
// and pictures on screen) and nothing new is allowed past 384 MB, the limit Safari on iPhone
// puts on canvas memory. Not a real phone, but it fails the way the old site failed.
const test = require('node:test');
const assert = require('node:assert');
const lib = require('./lib.js');

const LIMIT = 384 * 1024 * 1024;
const MB = (bytes) => `${Math.round(bytes / 1024 / 1024)} MB`;
const LONG = 600000;

// Runs in the page before its own scripts.
function phone(limit) {
  const canvases = new Map();
  const bitmaps = new Map();
  const loose = new Set(); // pictures decoded without being on screen
  const stats = { peak: 0, refused: 0, decoded: 0, largestShown: 0 };
  const sum = (map) => [...map.values()].reduce((a, b) => a + b, 0);
  const pictures = () => {
    let bytes = 0;
    for (const img of new Set([...document.images, ...loose])) {
      if (!img.getAttribute('src') || !img.naturalWidth) continue;
      bytes += img.naturalWidth * img.naturalHeight * 4;
      if (img.isConnected) stats.largestShown = Math.max(stats.largestShown, img.naturalWidth, img.naturalHeight);
    }
    return bytes;
  };
  const used = () => sum(canvases) + sum(bitmaps) + pictures();
  const count = () => { stats.peak = Math.max(stats.peak, used()); };

  const canvas = HTMLCanvasElement.prototype;
  const { getContext, toBlob } = canvas;
  for (const side of ['width', 'height']) {
    const property = Object.getOwnPropertyDescriptor(canvas, side);
    Object.defineProperty(canvas, side, {
      configurable: true,
      get: property.get,
      set(value) {
        property.set.call(this, value);
        if (!canvases.has(this)) return;
        canvases.set(this, this.width * this.height * 4);
        count();
      },
    });
  }
  canvas.getContext = function (...args) {
    const bytes = this.width * this.height * 4;
    if (!canvases.has(this) && used() + bytes > limit) { stats.refused += 1; return null; }
    canvases.set(this, bytes);
    count();
    return getContext.apply(this, args);
  };
  canvas.toBlob = function (done, ...args) {
    if (used() <= limit) return toBlob.call(this, done, ...args);
    stats.refused += 1;
    return void setTimeout(() => done(null));
  };

  const create = window.createImageBitmap.bind(window);
  window.createImageBitmap = async (...args) => {
    const bitmap = await create(...args);
    const bytes = bitmap.width * bitmap.height * 4;
    if (used() + bytes > limit) {
      bitmap.close();
      stats.refused += 1;
      throw new DOMException('Out of memory', 'InvalidStateError');
    }
    bitmaps.set(bitmap, bytes);
    stats.decoded += 1;
    count();
    return bitmap;
  };
  const { close } = ImageBitmap.prototype;
  ImageBitmap.prototype.close = function () {
    bitmaps.delete(this);
    return close.call(this);
  };

  const { decode } = HTMLImageElement.prototype;
  HTMLImageElement.prototype.decode = async function () {
    await decode.call(this);
    if (!this.isConnected) loose.add(this);
    count();
    if (used() > limit) {
      stats.refused += 1;
      throw new DOMException('Out of memory', 'EncodingError');
    }
  };
  document.addEventListener('load', count, true); // pictures appearing on screen

  window.phone = () => {
    const shown = pictures();
    return { ...stats, canvases: sum(canvases), bitmaps: sum(bitmaps), pictures: shown };
  };
}

let server;
let browser;
let batch; // 49 photos of 12 megapixels and one of 48

test.before(async () => {
  server = await lib.site();
  browser = await lib.launch();
  const page = await browser.newPage();
  const usual = await lib.picture(page, { width: 4032, height: 3024, noise: 900 });
  const huge = lib.file('batch/huge.jpg', await lib.picture(page, { width: 8064, height: 6048, noise: 900 }));
  batch = [...Array.from({ length: 49 }, (_, i) => lib.file(`batch/IMG_${i + 1}.jpg`, usual)), huge];
  await page.close();
});
test.after(async () => {
  await browser.close();
  await server.close();
});

async function onPhone(route) {
  const context = await browser.newContext();
  await context.addInitScript(phone, LIMIT);
  const page = await context.newPage();
  const problems = lib.watch(page);
  await page.goto(server.url + route);
  return { context, page, problems };
}

// Nothing was refused, the peak stayed inside the limit and only small previews are left.
async function checkMemory(t, page) {
  const memory = await page.evaluate(() => window.phone());
  t.diagnostic(`peak ${MB(memory.peak)}, left over: previews ${MB(memory.pictures)}, canvases ${MB(memory.canvases)}, bitmaps ${MB(memory.bitmaps)}`);
  assert.strictEqual(memory.refused, 0);
  assert.ok(memory.decoded > 0, 'the simulation saw the photos being decoded');
  assert.ok(memory.peak <= LIMIT, MB(memory.peak));
  assert.strictEqual(memory.canvases, 0, 'every canvas is released');
  assert.strictEqual(memory.bitmaps, 0, 'every decoded photo is closed');
  assert.ok(memory.pictures < 16 * 1024 * 1024, MB(memory.pictures));
  assert.ok(memory.largestShown <= 1600, 'no full-size photo is ever on screen');
}

const idle = (page) => lib.until(page, () => document.querySelector('#list li') && !document.querySelector('[data-status="waiting"], [data-status="working"]'), null, LONG);

test('Image to PDF: 50 large photos, no failures', async (t) => {
  const { context, page, problems } = await onPhone('image-to-pdf/');
  await page.setInputFiles('#drop input', batch);
  await lib.until(page, () => !document.querySelector('#panel').hidden && !document.querySelector('#create').disabled, null, LONG);
  assert.strictEqual(await page.locator('#pages .page').count(), 50);
  assert.strictEqual(await page.locator('#skipped li').count(), 0);
  await page.click('#create');
  await lib.until(page, () => !document.querySelector('#result').hidden, null, LONG);
  assert.strictEqual(await page.locator('#failed li').count(), 0);
  await checkMemory(t, page);
  const pdf = lib.readPdf((await lib.download(page, '#download')).data);
  assert.strictEqual(pdf.images.length, 50);
  assert.ok(pdf.images.every((i) => i.width * i.height <= 16.01e6), 'big photos are scaled down to 16 megapixels');
  assert.deepStrictEqual(problems, []);
  await context.close();
});

test('Compress: 50 large photos, no failures', async (t) => {
  const { context, page, problems } = await onPhone('compress-image/');
  await page.setInputFiles('#drop input', batch);
  await idle(page);
  assert.strictEqual(await page.locator('[data-status="done"]').count(), 50);
  await checkMemory(t, page);
  await page.locator('#list li').last().getByRole('button', { name: 'Compare before and after' }).click();
  await lib.until(page, () => document.querySelector('#compare').open && document.querySelector('#after').naturalWidth > 0, null, LONG);
  await page.getByRole('button', { name: 'Close' }).click();
  await lib.until(page, () => !document.querySelector('#after').hasAttribute('src'));
  await checkMemory(t, page);
  const files = lib.readZip((await lib.download(page, '#zip')).data);
  assert.strictEqual(files.length, 50);
  assert.deepStrictEqual(problems, []);
  await context.close();
});

test('Compress: size targets on large photos stay inside the limit', async (t) => {
  const { context, page, problems } = await onPhone('compress-image/');
  await page.fill('#target', '200');
  await page.locator('#target').blur();
  await page.setInputFiles('#drop input', [batch[0], batch[49]]);
  await idle(page);
  assert.strictEqual(await page.locator('[data-status="done"]').count(), 2);
  await checkMemory(t, page);
  for (const file of lib.readZip((await lib.download(page, '#zip')).data)) assert.ok(file.data.length <= 200 * 1024, `${file.name}: ${file.data.length}`);
  assert.deepStrictEqual(problems, []);
  await context.close();
});
