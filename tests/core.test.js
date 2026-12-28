const test = require('node:test');
const assert = require('node:assert');
const core = require('../scripts/core.js');

test('formats sizes and file names', () => {
  assert.strictEqual(core.formatBytes(0), '0 B');
  assert.strictEqual(core.formatBytes(1536), '1.5 KB');
  assert.strictEqual(core.safeName('../a/b?.pdf', 'x'), '_a_b_.pdf');
  assert.strictEqual(core.safeName('   ', 'x'), 'x');
  const used = new Set();
  assert.strictEqual(core.uniqueName('a.jpg', used), 'a.jpg');
  assert.strictEqual(core.uniqueName('A.jpg', used), 'A (2).jpg');
});

test('fits images within limits', () => {
  assert.deepStrictEqual(core.fitDimensions(4000, 2000, 800), [800, 400]);
  const [w, h] = core.fitDimensions(8000, 6000);
  assert.ok(w * h <= 16.01e6);
});

test('lays pages out inside the margins', () => {
  const wide = core.layoutPage(2000, 1000);
  assert.ok(wide.pageW > wide.pageH);
  assert.ok(wide.x >= 28 && wide.w <= wide.pageW - 56);
});

test('writes a PDF whose cross-reference offsets are correct', () => {
  const image = { jpeg: new Uint8Array([255, 216, 255, 217]), width: 10, height: 20 };
  const text = Buffer.from(core.buildPdf([image, image])).toString('latin1');
  const xref = Number(text.match(/startxref\n(\d+)/)[1]);
  assert.ok(text.startsWith('xref\n0 9\n', xref));
  text.slice(xref).match(/^\d{10} 00000 n /gm).forEach((line, i) => {
    assert.ok(text.startsWith(`${i + 1} 0 obj`, Number(line.slice(0, 10))));
  });
});

test('computes CRC-32 and writes a ZIP', () => {
  const data = new TextEncoder().encode('123456789');
  assert.strictEqual(core.crc32(data), 0xcbf43926);
  const zip = core.buildZip([{ name: 'a.txt', data }]);
  assert.strictEqual(Buffer.from(zip).readUInt32LE(0), 0x04034b50);
  assert.strictEqual(Buffer.from(zip).readUInt32LE(zip.length - 22), 0x06054b50);
});

test('reaches a target size, or says it could not', async () => {
  const encode = async (quality, scale) => ({ size: Math.round(100000 * quality * scale * scale) });
  const fit = await core.fitToSize(encode, 20000);
  assert.ok(fit.met && fit.blob.size <= 20000 && fit.blob.size > 18000);
  const miss = await core.fitToSize(async () => ({ size: 5000 }), 100);
  assert.strictEqual(miss.met, false);
});

test('keeps a crop inside the image and at the chosen ratio', () => {
  assert.deepStrictEqual(core.initialCrop(1, 2), { x: 0.25, y: 0, w: 0.5, h: 1 });
  const moved = core.dragCrop({ x: 0.2, y: 0.2, w: 0.5, h: 0.5 }, 'move', 9, -9);
  assert.deepStrictEqual(moved, { x: 0.5, y: 0, w: 0.5, h: 0.5 });
  const sized = core.dragCrop(core.initialCrop(1, 2), 'se', 5, 5, 1, 2);
  assert.ok(sized.x + sized.w <= 1 && sized.y + sized.h <= 1);
  assert.ok(Math.abs((sized.w * 2) / sized.h - 1) < 1e-9);
});

test('adjusts colours', () => {
  const pixel = () => new Uint8ClampedArray([200, 100, 50, 255]);
  assert.deepStrictEqual([...core.adjustPixels(pixel(), {})], [200, 100, 50, 255]);
  const mono = core.adjustPixels(pixel(), { effect: 'mono' });
  assert.ok(mono[0] === mono[1] && mono[1] === mono[2]);
  assert.deepStrictEqual([...core.adjustPixels(pixel(), { effect: 'invert' })], [55, 155, 205, 255]);
});

test('finds the main colours', () => {
  const data = new Uint8ClampedArray([255, 0, 0, 255, 255, 0, 0, 255, 0, 0, 255, 255, 9, 9, 9, 0]);
  assert.deepStrictEqual(core.palette(data).map(core.toHex), ['#FF0000', '#0000FF']);
});

test('lays out collages and split tiles', () => {
  const grid = core.collageLayout([[10, 10], [10, 10], [10, 10]], { width: 100, columns: 2 });
  assert.deepStrictEqual([grid.width, grid.height], [100, 100]);
  const tall = core.collageLayout(Array(20).fill([100, 1000]), { layout: 'vertical', width: 3000 });
  assert.ok(tall.width * tall.height <= 16.1e6 && tall.height <= 8192);
  const tiles = core.splitTiles(100, 50, 3, 3);
  assert.strictEqual(tiles.reduce((sum, t) => sum + t.w * t.h, 0), 5000);
});

test('reads camera details from a JPEG', () => {
  const tiff = [73, 73, 42, 0, 8, 0, 0, 0, 1, 0, 15, 1, 2, 0, 4, 0, 0, 0, 67, 97, 109, 0, 0, 0, 0, 0];
  const jpeg = new Uint8Array([255, 216, 255, 225, 0, tiff.length + 8, 69, 120, 105, 102, 0, 0, ...tiff, 255, 217]);
  assert.strictEqual(core.readExif(jpeg)['Camera make'], 'Cam');
  assert.deepStrictEqual(core.readExif(new Uint8Array([1, 2, 3])), {});
});
