// Pages, links, search, appearance, layout, the old GitHub Pages address and offline use.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const lib = require('./lib.js');

const PAGES = ['', 'image-to-pdf/', 'compress-image/', 'history/'];
let server;
let browser;

test.before(async () => {
  server = await lib.site();
  browser = await lib.launch();
});
test.after(async () => {
  await browser.close();
  await server.close();
});

// A fresh visitor on one page.
async function visit(route = '', options = {}) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const problems = lib.watch(page);
  await page.goto(server.url + route);
  return { context, page, problems };
}

test('every page loads with no errors and every link works', async () => {
  const { context, page, problems } = await visit();
  const links = new Set();
  for (const route of PAGES) {
    const response = await page.goto(server.url + route);
    await page.waitForLoadState('networkidle');
    assert.strictEqual(response.status(), 200, route);
    assert.match(await page.title(), /ImageToolkit/);
    for (const link of await page.$$eval('a[href]', (all) => all.map((a) => a.href))) links.add(link);
  }
  assert.deepStrictEqual(problems, []);
  assert.ok(links.size >= 4);
  for (const link of links) assert.strictEqual((await context.request.get(link)).status(), 200, link);
  await context.close();
});

test('pages are sent with the security headers', async () => {
  const { context } = await visit();
  for (const route of PAGES) {
    const headers = (await context.request.get(server.url + route)).headers();
    assert.match(headers['content-security-policy'], /frame-ancestors 'none'/, route);
    assert.strictEqual(headers['x-content-type-options'], 'nosniff', route);
  }
  await context.close();
});

test('an unknown address shows the not-found page with a way home', async () => {
  const { context, page } = await visit();
  const response = await page.goto(`${server.url}no/such/page`);
  assert.strictEqual(response.status(), 404);
  await page.getByRole('heading', { name: 'Page not found' }).waitFor();
  await page.getByRole('link', { name: 'All tools' }).click();
  await page.getByRole('link', { name: 'Image to PDF' }).waitFor();
  await context.close();
});

test('search on the home page finds tools', async () => {
  const { context, page, problems } = await visit();
  const shown = () => page.locator('.tool:visible').allTextContents();
  assert.deepStrictEqual(await shown(), ['Image to PDF', 'Compress image']);
  await page.fill('#search', 'jpg to pdf');
  assert.deepStrictEqual(await shown(), ['Image to PDF']);
  assert.strictEqual(await page.locator('[data-group]:visible').count(), 1);
  await page.fill('#search', 'KB');
  assert.deepStrictEqual(await shown(), ['Compress image']);
  await page.fill('#search', 'spreadsheet');
  assert.deepStrictEqual(await shown(), []);
  await page.getByText('No tool matches that.').waitFor();
  await page.fill('#search', '');
  assert.strictEqual((await shown()).length, 2);
  assert.deepStrictEqual(problems, []);
  await context.close();
});

test('links from the old single-page site still arrive', async () => {
  const { context, page } = await visit();
  for (const [hash, route] of [['#pdf', 'image-to-pdf/'], ['#compress', 'compress-image/'], ['#history', 'history/']]) {
    await page.goto('about:blank');
    await page.goto(server.url + hash);
    await page.waitForURL(server.url + route);
  }
  await context.close();
});

test('theme and accent are kept on every page', async () => {
  const { context, page, problems } = await visit('', { colorScheme: 'light' });
  const look = () => page.evaluate(() => [
    document.documentElement.dataset.theme,
    getComputedStyle(document.body).backgroundColor,
    document.documentElement.style.getPropertyValue('--brand'),
  ]);
  assert.deepStrictEqual((await look()).slice(0, 2), ['dark', 'rgb(7, 9, 15)']);
  await page.click('[data-appearance]');
  await page.click('#themes [data-value="light"]');
  await page.click('#accents [data-value="#2dd4bf"]');
  await page.click('#settings .go');
  for (const route of PAGES) {
    await page.goto(server.url + route);
    // Safari's engine can report the old colours for an instant after loading.
    await lib.until(page, () => getComputedStyle(document.body).backgroundColor === 'rgb(245, 246, 250)', null, 5000);
    assert.deepStrictEqual(await look(), ['light', 'rgb(245, 246, 250)', '#2dd4bf'], route);
  }
  await page.click('[data-appearance]');
  await page.click('#themes [data-value="auto"]');
  assert.strictEqual((await look())[1], 'rgb(245, 246, 250)');
  await page.emulateMedia({ colorScheme: 'dark' });
  assert.strictEqual((await look())[1], 'rgb(7, 9, 15)');
  await page.click('#themes [data-value="amoled"]');
  assert.strictEqual((await look())[1], 'rgb(0, 0, 0)');
  assert.deepStrictEqual(problems, []);
  await context.close();
});

test('no page is wider than the screen', async () => {
  const { context, page } = await visit();
  for (const width of [320, 375, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const route of PAGES) {
      await page.goto(server.url + route);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(wide <= width, `${route || 'home'} is ${wide}px wide on a ${width}px screen`);
    }
  }
  await context.close();
});

test('the old GitHub Pages address still opens the site', async () => {
  const host = await lib.serve({ root: lib.ROOT, prefix: '/Test/', headers: {} });
  const context = await browser.newContext();
  const page = await context.newPage();
  const problems = lib.watch(page);
  await page.goto(host.url);
  await page.waitForURL(`${host.url}public/`);
  await page.getByRole('link', { name: 'Image to PDF' }).click();
  await page.waitForURL(`${host.url}public/image-to-pdf/`);
  await page.waitForLoadState('networkidle');
  await page.goto(`${host.url}#compress`);
  await page.waitForURL(`${host.url}public/compress-image/`);
  await page.waitForLoadState('networkidle');
  assert.deepStrictEqual(problems, []);
  await context.close();
  await host.close();
});

test('once the new address is set, old visitors are sent there', async () => {
  const OLD = 'https://hemanth0130.github.io/Test/';
  const NEW = 'https://imagetoolkit.example.workers.dev/';
  const source = fs.readFileSync(path.join(lib.SITE, 'scripts', 'moved.js'), 'utf8');
  const switched = source.replace(/const NEW_SITE = '[^']*';/, `const NEW_SITE = '${NEW}';`);
  assert.notStrictEqual(switched, source);
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  let down = false;
  const from = (root, cut, body) => (route) => {
    const { pathname } = new URL(route.request().url());
    if (body && pathname.endsWith('/moved.js')) return route.fulfill({ contentType: 'text/javascript', body });
    const target = path.join(root, pathname.slice(cut.length));
    return route.fulfill({ path: pathname.endsWith('/') ? path.join(target, 'index.html') : target });
  };
  await context.route(`${OLD}**`, from(lib.ROOT, '/Test/', switched));
  const newSite = from(lib.SITE, '/', switched);
  await context.route(`${NEW}**`, (route) => (down ? route.abort() : newSite(route)));

  await page.goto(OLD);
  await page.waitForURL(NEW);
  await page.goto(`${OLD}#compress`);
  await page.waitForURL(`${NEW}compress-image/`);
  await page.goto(`${OLD}public/image-to-pdf/`);
  await page.waitForURL(`${NEW}image-to-pdf/`);
  await page.waitForTimeout(500);
  assert.strictEqual(page.url(), `${NEW}image-to-pdf/`, 'the new site does not redirect again');

  down = true; // if the new site does not answer, nobody is sent to a dead address
  await page.goto(OLD);
  await page.waitForURL(`${OLD}public/`);
  await page.getByRole('link', { name: 'Image to PDF' }).click();
  await page.getByRole('heading', { name: 'Image to PDF' }).waitFor();
  assert.strictEqual(page.url(), `${OLD}public/image-to-pdf/`);
  await context.close();
});

const chromiumOnly = { skip: lib.BROWSER !== 'chromium' || Boolean(process.env.SITE_URL) };

test('the old offline copy removes itself', chromiumOnly, async () => {
  const files = {
    // Stands in for the single-page app's service worker, registered for the whole site.
    '/Test/sw.js': `self.addEventListener('install', (e) => e.waitUntil(caches.open('imagetoolkit-v2').then((c) => c.put('old', new Response('old'))).then(() => self.skipWaiting())));
      self.addEventListener('fetch', (e) => e.respondWith(fetch(e.request)));`,
  };
  const host = await lib.serve({ root: lib.ROOT, prefix: '/Test/', headers: {}, files });
  const context = await browser.newContext();
  const page = await context.newPage();
  const state = () => page.evaluate(async () => ({
    scopes: (await navigator.serviceWorker.getRegistrations()).map((r) => new URL(r.scope).pathname),
    caches: await caches.keys(),
  }));
  await page.goto(`${host.url}public/history/`);
  await page.evaluate(() => navigator.serviceWorker.register('/Test/sw.js'));
  await lib.until(page, async () => (await caches.keys()).includes('imagetoolkit-v2'));
  assert.ok((await state()).scopes.includes('/Test/'));

  delete files['/Test/sw.js']; // the site is updated
  await page.goto(host.url);
  await page.waitForURL(`${host.url}public/`);
  await lib.until(page, async () => {
    const scopes = (await navigator.serviceWorker.getRegistrations()).map((r) => new URL(r.scope).pathname);
    return !scopes.includes('/Test/') && !(await caches.keys()).includes('imagetoolkit-v2');
  });
  await context.close();
  await host.close();
});

test('works offline after the first visit', chromiumOnly, async () => {
  const own = await lib.serve();
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(own.url);
  await lib.until(page, async () => Boolean(navigator.serviceWorker.controller) && (await caches.keys()).includes('imagetoolkit-v3'));
  await own.close();
  const problems = lib.watch(page);
  for (const route of PAGES) {
    await page.goto(own.url + route);
    assert.match(await page.title(), /ImageToolkit/, route);
  }
  await page.goto(`${own.url}image-to-pdf/`);
  const photo = lib.file('offline.jpg', await lib.picture(page, { width: 400, height: 300 }));
  await page.setInputFiles('#drop input', photo);
  await lib.until(page, () => !document.querySelector('#panel').hidden && !document.querySelector('#create').disabled);
  await page.click('#create');
  await page.getByText(/^Ready: 1 page/).waitFor();
  assert.deepStrictEqual(problems.filter((p) => !/sw\.js|ERR_CONNECTION_REFUSED/.test(p)), []);
  await context.close();
});
