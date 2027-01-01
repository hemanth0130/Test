// Image to PDF and Compress image, from picking photos to the downloaded file.
const test = require('node:test');
const assert = require('node:assert');
const lib = require('./lib.js');

let server;
let browser;
let photos;

test.before(async () => {
  server = await lib.site();
  browser = await lib.launch();
  const page = await browser.newPage();
  const draw = async (name, options) => lib.file(name, await lib.picture(page, options));
  photos = {
    red: await draw('red.jpg', { width: 800, height: 600, color: '#d00000', mark: '#000000' }),
    wide: await draw('wide.jpg', { width: 900, height: 500, color: '#d0d000' }),
    green: await draw('green.jpg', { width: 600, height: 800, color: '#00a000' }),
    // Stored sideways with a camera rotation tag: upright it is 600 × 800, mark at the top right.
    turned: lib.file('turned.jpg', lib.turned(await lib.picture(page, { width: 800, height: 600, color: '#d0d0d0', mark: '#0000d0' }))),
    clear: await draw('clear.png', { width: 400, height: 400, color: '#008000', type: 'image/png', transparent: true }),
    photo: await draw('photo.jpg', { width: 1600, height: 1200, noise: 600, quality: 0.95 }),
    web: await draw('web.webp', { width: 640, height: 480, noise: 100, type: 'image/webp' }), // PNG data where WebP cannot be saved
    tiny: await draw('tiny.jpg', { width: 900, height: 700, noise: 900, quality: 0.05 }),
    same1: await draw('a/same.jpg', { width: 300, height: 200, color: '#111111' }),
    same2: await draw('b/same.jpg', { width: 300, height: 200, color: '#eeeeee' }),
    medium: await draw('medium.jpg', { width: 2400, height: 1800, noise: 200 }),
    small: await draw('small.jpg', { width: 120, height: 90 }),
  };
  await page.close();
});
test.after(async () => {
  await browser.close();
  await server.close();
});

async function open(route) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const problems = lib.watch(page);
  await page.goto(server.url + route);
  return { context, page, problems };
}

const copies = (source, count) => {
  const data = require('node:fs').readFileSync(source);
  return Array.from({ length: count }, (_, i) => lib.file(`many/${count}/${i + 1}.jpg`, data));
};
const pdfReady = (page) => lib.until(page, () => !document.querySelector('#panel').hidden && !document.querySelector('#create').disabled);
const finished = (page) => lib.until(page, () => document.querySelector('#list li') && !document.querySelector('[data-status="waiting"], [data-status="working"]'), null, 120000);
const choose = (page, name, value) => page.click(`label:has(input[name="${name}"][value="${value}"])`);
const setRange = (page, selector, value) => page.$eval(selector, (input, v) => {
  input.value = v;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}, String(value));

async function makePdf(page) {
  await page.click('#create');
  await lib.until(page, () => !document.querySelector('#result').hidden, null, 120000);
  const file = await lib.download(page, '#download');
  return { ...file, ...lib.readPdf(file.data) };
}

const A4 = [595, 842];
const A4_WIDE = [842, 595];

test('Image to PDF: arrange the photos, then create the PDF', async () => {
  const { context, page, problems } = await open('image-to-pdf/');
  const bad = lib.badFiles();
  await page.setInputFiles('#drop input', [photos.red, photos.wide, photos.green, photos.turned, photos.clear, ...bad.map(([file]) => file)]);
  await pdfReady(page);
  assert.strictEqual(await page.locator('#pages .page').count(), 5);

  // Bad files are listed with the reason; the rest carry on.
  const skipped = await page.locator('#skipped li').allInnerTexts();
  assert.strictEqual(skipped.length, 4);
  for (const [file, reason] of bad) {
    const name = file.split('/').pop();
    assert.ok(skipped.some((text) => text.includes(name) && text.includes(reason)), `${name}: ${skipped.join(' | ')}`);
  }
  await page.locator('#skipped li').first().getByRole('button', { name: 'Retry' }).click();
  await lib.until(page, () => document.querySelectorAll('#skipped li').length === 4);
  await pdfReady(page);
  await page.locator('#skipped li').first().getByRole('button', { name: 'Dismiss' }).click();
  assert.strictEqual(await page.locator('#skipped li').count(), 3);

  // red, wide, green, turned, clear → red (rotated), wide, clear, turned
  const tile = (n) => page.locator('#pages .page').nth(n);
  assert.ok(await page.locator('#rotate').isDisabled());
  await tile(4).click();
  await page.click('#earlier');
  await tile(0).click();
  await page.click('#rotate');
  await tile(2).click();
  await page.click('#remove');
  const order = await page.locator('#pages .page').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')));
  assert.deepStrictEqual(order, ['Page 1: red.jpg', 'Page 2: wide.jpg', 'Page 3: clear.png', 'Page 4: turned.jpg']);
  assert.strictEqual(await page.locator('#create').textContent(), 'Create PDF · 4 pages');

  const pdf = await makePdf(page);
  assert.strictEqual(pdf.name, 'ImageToolkit_PDF.pdf');
  assert.deepStrictEqual(pdf.boxes, [A4, A4_WIDE, A4, A4]);
  assert.deepStrictEqual(pdf.images.map((i) => [i.width, i.height]), [[600, 800], [900, 500], [400, 400], [600, 800]]);
  const corners = [[0.1, 0.1], [0.9, 0.1], [0.5, 0.5]];
  const red = await lib.look(page, pdf.images[0].data, corners);
  assert.ok(lib.near(red.colours[1], [0, 0, 0]), `rotated clockwise, the mark is at the top right: ${red.colours}`);
  assert.ok(lib.near(red.colours[0], [208, 0, 0]), String(red.colours));
  const upright = await lib.look(page, pdf.images[3].data, corners);
  assert.ok(lib.near(upright.colours[1], [0, 0, 208]), `the camera rotation is applied: ${upright.colours}`);
  assert.ok(lib.near(upright.colours[0], [208, 208, 208]), String(upright.colours));
  const clear = await lib.look(page, pdf.images[2].data, corners);
  assert.ok(lib.near(clear.colours[0], [255, 255, 255]), `transparent areas are white: ${clear.colours}`);
  assert.ok(lib.near(clear.colours[2], [0, 128, 0]), String(clear.colours));

  // Changing a setting makes the old PDF out of date; the next one uses it.
  await page.locator('label.switch').click();
  assert.ok(await page.locator('#result').isHidden());
  const gray = await makePdf(page);
  for (const image of gray.images) {
    for (const [r, g, b] of (await lib.look(page, image.data, corners)).colours) assert.ok(Math.max(r, g, b) - Math.min(r, g, b) < 8, `gray: ${[r, g, b]}`);
  }
  await page.locator('label.switch').click();

  await choose(page, 'size', 'fit');
  assert.ok(await page.locator('#orientation input').first().isDisabled());
  await choose(page, 'margin', 'none');
  assert.deepStrictEqual((await makePdf(page)).boxes, [[450, 600], [675, 375], [300, 300], [450, 600]]);

  await choose(page, 'size', 'letter');
  await choose(page, 'orientation', 'landscape');
  await choose(page, 'margin', 'large');
  assert.deepStrictEqual((await makePdf(page)).boxes, Array(4).fill([792, 612]));

  await setRange(page, '#quality', 10);
  assert.strictEqual(await page.locator('#quality-value').textContent(), '10%');
  const low = await makePdf(page);
  await setRange(page, '#quality', 100);
  const high = await makePdf(page);
  // How much smaller depends on each browser's JPEG encoder, so only the direction is checked.
  low.images.forEach((image, i) => assert.ok(image.data.length < high.images[i].data.length, `page ${i + 1}: ${image.data.length} vs ${high.images[i].data.length}`));

  await page.fill('#name', 'my/doc');
  assert.strictEqual((await lib.download(page, '#download')).name, 'my_doc.pdf');
  await page.goto(`${server.url}history/`);
  await page.getByText('my_doc.pdf').waitFor();
  assert.match(await page.locator('#history-list li').first().innerText(), /4 photos · Color/);
  assert.deepStrictEqual(problems, []);
  await context.close();
});

test('Image to PDF: 50 photos at most, drag and drop, clear', async () => {
  const { context, page, problems } = await open('image-to-pdf/');
  await page.setInputFiles('#drop input', copies(photos.small, 52));
  await page.getByText('2 not added').waitFor();
  await pdfReady(page);
  assert.strictEqual(await page.locator('#pages .page').count(), 50);
  assert.ok(await page.locator('.add-tile').isHidden());
  await page.click('#clear');
  assert.strictEqual(await page.locator('#pages .page').count(), 0);
  await page.locator('#drop').waitFor();

  const data = require('node:fs').readFileSync(photos.small).toString('base64');
  await page.evaluate((base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], 'dropped.jpg', { type: 'image/jpeg' }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
  }, data);
  await pdfReady(page);
  assert.strictEqual(await page.locator('#pages .page').getAttribute('aria-label'), 'Page 1: dropped.jpg');
  assert.deepStrictEqual(problems, []);
  await context.close();
});

test('Image to PDF: reading and creating can be cancelled', async () => {
  const { context, page, problems } = await open('image-to-pdf/');
  await page.setInputFiles('#drop input', copies(photos.medium, 50));
  await page.click('#cancel'); // while the photos are still being read
  await page.getByText('Cancelled', { exact: true }).waitFor();
  const read = await page.locator('#pages .page').count();
  assert.ok(read < 50, `${read} photos kept`);
  assert.ok(await page.locator('#progress').isHidden());
  await page.click('#clear');
  await page.setInputFiles('#drop input', copies(photos.medium, 20));
  await pdfReady(page);
  await page.click('#create');
  await page.click('#cancel');
  await page.getByText('Cancelled. Your photos are still here.').waitFor();
  assert.ok(await page.locator('#result').isHidden());
  assert.strictEqual(await page.locator('#pages .page').count(), 20);
  assert.strictEqual((await makePdf(page)).boxes.length, 20);
  assert.deepStrictEqual(problems, []);
  await context.close();
});

test('Compress: a batch with bad files, then the ZIP and single downloads', async () => {
  const { context, page, problems } = await open('compress-image/');
  const bad = lib.badFiles();
  await page.setInputFiles('#drop input', [photos.photo, photos.clear, photos.web, ...bad.map(([file]) => file)]);
  await finished(page);
  const status = () => page.locator('#list li').evaluateAll((all) => all.map((li) => li.dataset.status));
  assert.deepStrictEqual(await status(), ['done', 'done', 'done', 'failed', 'failed', 'failed', 'failed']);
  for (const [i, [, reason]] of bad.entries()) assert.match(await page.locator('#list li').nth(3 + i).innerText(), new RegExp(reason.replace(/\./g, '\\.')));
  await page.locator('#list li').nth(3).getByRole('button', { name: 'Retry' }).click();
  await finished(page);
  assert.deepStrictEqual((await status()).slice(3, 4), ['failed']);

  const zip = async () => {
    const file = await lib.download(page, '#zip');
    assert.strictEqual(file.name, 'ImageToolkit_compressed.zip');
    return lib.readZip(file.data);
  };
  let files = await zip();
  assert.deepStrictEqual(files.map((f) => f.name), ['photo-compressed.jpg', 'clear-compressed.jpg', 'web-compressed.jpg']);
  for (const file of files) assert.strictEqual(file.data.readUInt16BE(0), 0xffd8);
  assert.ok(files[0].data.length < require('node:fs').statSync(photos.photo).size / 1.3);
  const corner = (await lib.look(page, files[1].data, [[0.05, 0.05]])).colours[0];
  assert.ok(lib.near(corner, [255, 255, 255]), `transparent areas are white in JPG: ${corner}`);
  const single = await lib.download(page, '#list li:first-child [data-act="download"]');
  assert.strictEqual(single.name, 'photo-compressed.jpg');
  assert.deepStrictEqual(single.data, files[0].data);

  await choose(page, 'format', 'jpeg');
  await finished(page);
  assert.deepStrictEqual((await zip()).map((f) => f.name), ['photo-compressed.jpeg', 'clear-compressed.jpeg', 'web-compressed.jpeg']);

  await choose(page, 'format', 'png');
  await finished(page);
  assert.ok(await page.locator('#quality').isHidden());
  files = await zip();
  for (const file of files) assert.strictEqual(file.data.readUInt32BE(0), 0x89504e47, file.name);
  assert.strictEqual((await lib.look(page, files[1].data, [[0.05, 0.05]])).colours[0][3], 0, 'PNG keeps transparency');

  if (await page.locator('input[value="webp"]').isEnabled()) {
    await choose(page, 'format', 'webp');
    await finished(page);
    for (const file of await zip()) assert.strictEqual(file.data.toString('latin1', 8, 12), 'WEBP', file.name);
  } else {
    await page.locator('#webp-note').waitFor();
  }

  await choose(page, 'format', 'jpg');
  await page.selectOption('#side', '800');
  await finished(page);
  const sizes = [];
  for (const file of await zip()) sizes.push(await lib.look(page, file.data));
  assert.deepStrictEqual(sizes.map((s) => [s.width, s.height]), [[800, 600], [400, 400], [640, 480]]);

  await page.selectOption('#side', '0');
  await page.click('[data-kb="50"]');
  await finished(page);
  assert.ok(await page.locator('#quality').isDisabled());
  for (const file of await zip()) assert.ok(file.data.length <= 50 * 1024, `${file.name}: ${file.data.length}`);
  await page.fill('#target', '6');
  await page.locator('#target').blur();
  await finished(page);
  for (const file of await zip()) assert.ok(file.data.length <= 6 * 1024, `${file.name}: ${file.data.length}`);

  await page.goto(`${server.url}history/`);
  await page.getByText('3 images').first().waitFor();
  assert.deepStrictEqual(problems, []);
  await context.close();
});

test('Compress: keeps small originals, renames doubles, compares and removes', async () => {
  const { context, page, problems } = await open('compress-image/');
  await page.setInputFiles('#drop input', [photos.tiny, photos.same1, photos.same2]);
  await finished(page);
  assert.match(await page.locator('#list li').first().innerText(), /already optimal/);
  const kept = await lib.download(page, '#list li:first-child [data-act="download"]');
  assert.strictEqual(kept.name, 'tiny.jpg');
  assert.deepStrictEqual(kept.data, require('node:fs').readFileSync(photos.tiny));

  const names = lib.readZip((await lib.download(page, '#zip')).data).map((f) => f.name);
  assert.strictEqual(new Set(names).size, 3, names.join());

  await page.locator('#list li').nth(1).getByRole('button', { name: 'Compare before and after' }).click();
  await lib.until(page, () => document.querySelector('#compare').open && [...document.querySelectorAll('#compare img')].every((i) => i.naturalWidth === 300));
  await setRange(page, '#slide', 10);
  await page.getByRole('button', { name: 'Close' }).click();
  await lib.until(page, () => !document.querySelector('#before').hasAttribute('src') && !document.querySelector('#after').hasAttribute('src'));

  await page.locator('#list li').first().getByRole('button', { name: 'Remove' }).click();
  assert.strictEqual(await page.locator('#list li').count(), 2);
  await page.click('#clear');
  assert.strictEqual(await page.locator('#list li').count(), 0);
  assert.ok(await page.locator('#actions').isHidden());
  assert.deepStrictEqual(problems, []);
  await context.close();
});

test('Compress: cancel, resume, and settings changed half way', async () => {
  const { context, page, problems } = await open('compress-image/');
  await page.setInputFiles('#drop input', copies(photos.medium, 20));
  await page.click('#cancel');
  await page.getByText(/^Stopped\. \d+ photos? not done\.$/).waitFor();
  assert.ok(await page.locator('[data-status="stopped"]').count() > 0);
  await page.click('#resume');
  await choose(page, 'format', 'png'); // while photos are still being worked on
  await finished(page);
  assert.strictEqual(await page.locator('[data-status="done"]').count(), 20);
  const files = lib.readZip((await lib.download(page, '#zip')).data);
  assert.ok(files.every((f) => f.name.endsWith('.png') && f.data.readUInt32BE(0) === 0x89504e47), 'no result from the old settings is left');

  await page.setInputFiles('#drop input', copies(photos.small, 52));
  await page.getByText('22 not added').waitFor();
  await finished(page);
  assert.strictEqual(await page.locator('#list li').count(), 50);
  assert.deepStrictEqual(problems, []);
  await context.close();
});

test('Image to PDF: upright even where bitmaps ignore the camera rotation (older Safari)', async () => {
  const context = await browser.newContext();
  await context.addInitScript(() => {
    const create = window.createImageBitmap.bind(window);
    window.createImageBitmap = async (source, ...rest) => {
      if (!(source instanceof Blob)) return create(source, ...rest);
      const bytes = new Uint8Array(await source.arrayBuffer());
      const camera = bytes[2] === 0xff && bytes[3] === 0xe1 ? 4 + bytes[4] * 256 + bytes[5] : 2; // drop the tag
      return create(new Blob([bytes.subarray(0, 2), bytes.subarray(camera)], { type: source.type }), ...rest);
    };
  });
  const page = await context.newPage();
  const problems = lib.watch(page);
  await page.goto(`${server.url}image-to-pdf/`);
  await page.setInputFiles('#drop input', [photos.turned, ...lib.badFiles().map(([file]) => file)]);
  await pdfReady(page);
  const pdf = await makePdf(page);
  assert.deepStrictEqual(pdf.images.map((i) => [i.width, i.height]), [[600, 800]]);
  assert.strictEqual(await page.locator('#skipped li').count(), 4);
  assert.deepStrictEqual(problems, []);
  await context.close();
});
