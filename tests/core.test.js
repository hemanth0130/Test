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
