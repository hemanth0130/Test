// Checks the files as they will be published: links, offline list, security rules and config.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const site = path.join(root, 'public');
const read = (file) => fs.readFileSync(file, 'utf8');
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((entry) => (entry.isDirectory() ? walk(path.join(dir, entry.name)) : path.join(dir, entry.name)));
const pages = walk(site).filter((file) => file.endsWith('.html'));

// The file a link on a page leads to, the way the hosts serve it.
function target(from, link, base = site) {
  const clean = link.split(/[?#]/)[0];
  if (!clean) return from;
  const full = clean.startsWith('/') ? path.join(base, clean) : path.resolve(path.dirname(from), clean);
  return clean.endsWith('/') || (fs.existsSync(full) && fs.statSync(full).isDirectory()) ? path.join(full, 'index.html') : full;
}

test('every link and file on every page exists', () => {
  assert.strictEqual(pages.length, 5);
  for (const page of [...pages, path.join(root, 'index.html')]) {
    const base = page.startsWith(site) ? site : root;
    for (const [, link] of read(page).matchAll(/\s(?:href|src)="([^"]*)"/g)) {
      if (/^(https?:|data:|mailto:)/.test(link)) continue;
      assert.ok(fs.existsSync(target(page, link, base)), `${path.relative(root, page)} → ${link}`);
    }
  }
});

test('pages follow their own security rules', () => {
  for (const page of [...pages, path.join(root, 'index.html')]) {
    const html = read(page);
    const name = path.relative(root, page);
    assert.match(html, /http-equiv="Content-Security-Policy"/, name);
    assert.match(html, /<meta name="viewport"/, name);
    assert.ok(!/\sstyle="/.test(html), `${name} has an inline style, which the policy blocks`);
    assert.ok(!/\son[a-z]+="/.test(html), `${name} has an inline event handler`);
    assert.ok(!/<script(?![^>]*\ssrc=)/.test(html), `${name} has an inline script`);
    assert.ok(!/manifest/.test(html), `${name} still links the install manifest`);
  }
  assert.match(read(path.join(site, '_headers')), /Content-Security-Policy:/);
});

test('the offline list only names files that exist', () => {
  const source = read(path.join(site, 'sw.js'));
  const listed = [...source.match(/const ASSETS = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const scripts = listed.slice(listed.indexOf('moved'), listed.indexOf('history') + 1);
  const files = listed.filter((item) => !scripts.includes(item) && !item.includes('$')).concat(scripts.map((n) => `scripts/${n}.js`));
  for (const file of files) assert.ok(fs.existsSync(target(path.join(site, 'index.html'), file)), file);
  // Every script a page loads is available offline.
  for (const page of pages.filter((p) => !p.endsWith('404.html'))) {
    for (const [, name] of read(page).matchAll(/src="[^"]*scripts\/([\w-]+)\.js"/g)) assert.ok(scripts.includes(name), `${name} is missing from sw.js`);
  }
});

test('the removed tools are gone', () => {
  const published = walk(site).filter((file) => /\.(html|js|css)$/.test(file));
  for (const file of published) {
    assert.ok(!/collage|watermark|colou?r picker|split image|photo editor|beforeinstallprompt/i.test(read(file)), path.relative(root, file));
  }
  assert.ok(!fs.existsSync(path.join(site, 'manifest.webmanifest')));
});

test('the Cloudflare settings point at the site', () => {
  const config = JSON.parse(read(path.join(root, 'wrangler.jsonc')).replace(/^\s*\/\/.*$/gm, ''));
  assert.strictEqual(config.name, 'imagetoolkit');
  assert.strictEqual(path.resolve(root, config.assets.directory), site);
  assert.strictEqual(config.assets.not_found_handling, '404-page');
  assert.ok(new Date(config.compatibility_date) <= new Date());
});
