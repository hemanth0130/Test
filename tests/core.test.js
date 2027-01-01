const test = require('node:test');
const assert = require('node:assert');
const core = require('../public/scripts/core.js');

const bytes = (text) => Uint8Array.from(text, (c) => c.charCodeAt(0));

test('formats sizes and file names', () => {
  assert.strictEqual(core.formatBytes(0), '0 B');
  assert.strictEqual(core.formatBytes(1536), '1.5 KB');
  assert.strictEqual(core.safeName('../a/b?.pdf', 'x'), '_a_b_.pdf');
  assert.strictEqual(core.safeName('   ', 'x'), 'x');
  const used = new Set();
  assert.strictEqual(core.uniqueName('a.jpg', used), 'a.jpg');
  assert.strictEqual(core.uniqueName('A.jpg', used), 'A (2).jpg');
});

test('tells file types from their content', () => {
  const cases = [
    [[0xff, 0xd8, 0xff, 0xe0], 'image/jpeg'],
    [[0x89, ...bytes('PNG\r\n')], 'image/png'],
    [bytes('GIF89a'), 'image/gif'],
    [bytes('RIFF\0\0\0\0WEBPVP8 '), 'image/webp'],
    [bytes('BM\0\0'), 'image/bmp'],
    [bytes('\0\0\0\x18ftypheic'), 'image/heic'],
    [bytes('\0\0\0\x18ftypavif'), 'image/avif'],
    [bytes('II*\0\x08\0'), 'image/tiff'],
    [bytes('%PDF-1.7'), 'application/pdf'],
    [bytes('<?xml version="1.0"?><svg>'), 'image/svg+xml'],
    [bytes('\0\0\0\x18ftypisom'), ''],
    [bytes('just some text'), ''],
  ];
  for (const [head, type] of cases) assert.strictEqual(core.sniffType(new Uint8Array(head)), type, String(head));
});

test('fits images within limits', () => {
  assert.deepStrictEqual(core.fitDimensions(4000, 2000, 800), [800, 400]);
  assert.deepStrictEqual(core.fitDimensions(100, 50, 800), [100, 50]);
  const [w, h] = core.fitDimensions(8000, 6000);
  assert.ok(w * h <= 16.01e6);
});

test('lays pages out inside the margins', () => {
  const wide = core.layoutPage(2000, 1000);
  assert.ok(wide.pageW > wide.pageH);
  assert.ok(wide.x >= 28 && wide.w <= wide.pageW - 56);
  const portrait = core.layoutPage(2000, 1000, { orientation: 'portrait', margin: 'none', size: 'letter' });
  assert.ok(portrait.pageH > portrait.pageW);
  assert.strictEqual(portrait.x, 0);
  const fit = core.layoutPage(400, 300, { size: 'fit', margin: 'none' });
  assert.deepStrictEqual([fit.pageW, fit.pageH], [300, 225]);
});

// Every cross-reference entry must point at the object it names.
function checkPdf(text, pages) {
  assert.ok(text.startsWith('%PDF-1.4\n'));
  assert.ok(text.endsWith('%%EOF\n'));
  assert.match(text, new RegExp(`/Type /Pages /Kids \\[[^\\]]*\\] /Count ${pages} >>`));
  const xref = Number(text.match(/startxref\n(\d+)/)[1]);
  assert.ok(text.startsWith(`xref\n0 ${3 + pages * 3}\n`, xref));
  const entries = text.slice(xref).match(/^\d{10} 00000 n /gm);
  assert.strictEqual(entries.length, 2 + pages * 3);
  entries.forEach((line, i) => assert.ok(text.startsWith(`${i + 1} 0 obj`, Number(line.slice(0, 10)))));
}

test('writes a PDF whose cross-reference offsets are correct', () => {
  const image = { jpeg: new Uint8Array([255, 216, 255, 217]), width: 10, height: 20 };
  checkPdf(Buffer.from(core.buildPdf([image, image])).toString('latin1'), 2);
  assert.throws(() => core.pdfParts([]), /at least one/);
});

test('builds the same PDF from Blobs without copying them', async () => {
  const data = new Uint8Array([255, 216, 255, 10, 13, 255, 217]);
  const jpeg = new Blob([data]);
  const parts = core.pdfParts([{ jpeg, width: 30, height: 20 }]);
  assert.ok(parts.includes(jpeg), 'the photo itself is a part of the file');
  const pdf = Buffer.from(await new Blob(parts).arrayBuffer());
  checkPdf(pdf.toString('latin1'), 1);
  assert.deepStrictEqual(pdf, Buffer.from(core.buildPdf([{ jpeg: data, width: 30, height: 20 }])));
});

test('computes CRC-32 and writes a ZIP', async () => {
  const data = new TextEncoder().encode('123456789');
  assert.strictEqual(core.crc32(data), 0xcbf43926);
  const zip = Buffer.from(core.buildZip([{ name: 'a.txt', data }, { name: 'é.txt', data }], new Date(2027, 0, 1)));
  assert.strictEqual(zip.readUInt32LE(0), 0x04034b50);
  const end = zip.length - 22;
  assert.strictEqual(zip.readUInt32LE(end), 0x06054b50);
  assert.strictEqual(zip.readUInt16LE(end + 10), 2);
  // Follow the central directory to each file.
  let entry = zip.readUInt32LE(end + 16);
  for (const name of ['a.txt', 'é.txt']) {
    assert.strictEqual(zip.readUInt32LE(entry), 0x02014b50);
    assert.strictEqual(zip.readUInt32LE(entry + 16), 0xcbf43926);
    const nameLength = zip.readUInt16LE(entry + 28);
    assert.strictEqual(zip.subarray(entry + 46, entry + 46 + nameLength).toString('utf8'), name);
    const local = zip.readUInt32LE(entry + 42);
    assert.strictEqual(zip.readUInt32LE(local), 0x04034b50);
    const start = local + 30 + zip.readUInt16LE(local + 26);
    assert.strictEqual(zip.subarray(start, start + 9).toString(), '123456789');
    entry += 46 + nameLength;
  }
  const blobs = core.zipParts([{ name: 'a.txt', data: new Blob([data]), crc: 0xcbf43926 }], new Date(2027, 0, 1));
  const fromBlobs = Buffer.from(await new Blob(blobs).arrayBuffer());
  assert.deepStrictEqual(fromBlobs, Buffer.from(core.buildZip([{ name: 'a.txt', data }], new Date(2027, 0, 1))));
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
