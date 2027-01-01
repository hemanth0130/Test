/* Pure helpers with no DOM access. Used by the pages and tested with `node --test`. */
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(this, () => {
  'use strict';

  const PT_PER_MM = 72 / 25.4;
  const PAGE_SIZES = { a4: [210, 297], letter: [215.9, 279.4] };
  const MARGINS = { none: 0, small: 10, large: 20 }; // millimetres

  function formatBytes(bytes) {
    if (!bytes) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    return `${+(bytes / 1024 ** i).toFixed(i ? 1 : 0)} ${units[i]}`;
  }

  function safeName(name, fallback) {
    const clean = String(name).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().replace(/^\.+/, '').slice(0, 100);
    return clean || fallback;
  }

  function uniqueName(name, used) {
    const dot = name.lastIndexOf('.');
    const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    let candidate = name;
    for (let i = 2; used.has(candidate.toLowerCase()); i++) candidate = `${base} (${i})${ext}`;
    used.add(candidate.toLowerCase());
    return candidate;
  }

  // File type from its first bytes, never from its name. '' when unknown.
  function sniffType(bytes) {
    const text = (from, to) => String.fromCharCode(...bytes.slice(from, to));
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
    if (bytes[0] === 0x89 && text(1, 4) === 'PNG') return 'image/png';
    if (text(0, 4) === 'GIF8') return 'image/gif';
    if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'image/webp';
    if (text(0, 2) === 'BM') return 'image/bmp';
    if (text(4, 8) === 'ftyp') {
      const brand = text(8, 12);
      if (brand === 'avif' || brand === 'avis') return 'image/avif';
      if (/^(hei[cmsx]|hev[cx]|mif1|msf1)$/.test(brand)) return 'image/heic';
      return '';
    }
    if (text(0, 4) === 'II*\0' || text(0, 4) === 'MM\0*') return 'image/tiff';
    if (text(0, 5) === '%PDF-') return 'application/pdf';
    if (/^\uFEFF?\s*<(\?xml|svg|!--|!DOCTYPE svg)/i.test(new TextDecoder().decode(bytes))) return 'image/svg+xml';
    return '';
  }

  // Output pixel size. maxArea keeps canvases inside mobile browser limits.
  function fitDimensions(width, height, maxSide = 0, scale = 1, maxArea = 16e6) {
    const cap = Math.min(1, Math.sqrt(maxArea / (width * height)), maxSide ? maxSide / Math.max(width, height) : 1);
    return [Math.max(1, Math.round(width * cap * scale)), Math.max(1, Math.round(height * cap * scale))];
  }

  // Page size and image box in PDF points.
  function layoutPage(imgW, imgH, { size = 'a4', orientation = 'auto', margin = 'small' } = {}) {
    const m = (MARGINS[margin] ?? MARGINS.small) * PT_PER_MM;
    if (size === 'fit') {
      const scale = Math.min(0.75, (14400 - 2 * m) / Math.max(imgW, imgH)); // 14400 pt is the PDF page limit
      const w = imgW * scale;
      const h = imgH * scale;
      return { pageW: w + 2 * m, pageH: h + 2 * m, x: m, y: m, w, h };
    }
    let [pageW, pageH] = (PAGE_SIZES[size] || PAGE_SIZES.a4).map((v) => v * PT_PER_MM);
    if (orientation === 'landscape' || (orientation === 'auto' && imgW > imgH)) [pageW, pageH] = [pageH, pageW];
    const scale = Math.min((pageW - 2 * m) / imgW, (pageH - 2 * m) / imgH);
    const w = imgW * scale;
    const h = imgH * scale;
    return { pageW, pageH, x: (pageW - w) / 2, y: (pageH - h) / 2, w, h };
  }

  const lengthOf = (part) => part.size ?? part.length; // Blob or Uint8Array

  function concat(chunks) {
    const out = new Uint8Array(chunks.reduce((sum, c) => sum + c.length, 0));
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    return out;
  }

  // images: [{ jpeg: Blob or Uint8Array (RGB JPEG), width, height }]
  // Returns the PDF in parts, so photo data is never copied: new Blob(pdfParts(…)).
  function pdfParts(images, options) {
    if (!images.length) throw new Error('Add at least one image');
    const encoder = new TextEncoder();
    const parts = [];
    const offsets = [];
    let length = 0;
    const push = (data) => {
      const part = typeof data === 'string' ? encoder.encode(data) : data;
      parts.push(part);
      length += lengthOf(part);
    };
    const object = (id, dict, stream) => {
      offsets[id] = length;
      push(`${id} 0 obj\n${dict}\n`);
      if (stream) {
        push('stream\n');
        push(stream);
        push('\nendstream\n');
      }
      push('endobj\n');
    };
    const num = (v) => +v.toFixed(2);

    push('%PDF-1.4\n');
    push(new Uint8Array([37, 226, 227, 207, 211, 10])); // marks the file as binary
    object(1, '<< /Type /Catalog /Pages 2 0 R >>');
    object(2, `<< /Type /Pages /Kids [${images.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] /Count ${images.length} >>`);
    images.forEach((image, i) => {
      const page = 3 + i * 3;
      const p = layoutPage(image.width, image.height, options);
      const draw = encoder.encode(`q ${num(p.w)} 0 0 ${num(p.h)} ${num(p.x)} ${num(p.y)} cm /Im0 Do Q`);
      object(page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(p.pageW)} ${num(p.pageH)}] /Resources << /XObject << /Im0 ${page + 2} 0 R >> >> /Contents ${page + 1} 0 R >>`);
      object(page + 1, `<< /Length ${draw.length} >>`, draw);
      object(page + 2, `<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${lengthOf(image.jpeg)} >>`, image.jpeg);
    });

    const count = 3 + images.length * 3;
    const xref = length;
    push(`xref\n0 ${count}\n0000000000 65535 f \n`);
    for (let id = 1; id < count; id++) push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
    push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return parts;
  }

  // The same PDF as one array. Only for Uint8Array photos.
  const buildPdf = (images, options) => concat(pdfParts(images, options));

  const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  // ZIP without compression (images are already compressed), returned in parts.
  // files: [{ name, data: Blob or Uint8Array, crc }]
  function zipParts(files, date = new Date()) {
    const encoder = new TextEncoder();
    const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
    const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
    const record = (fields) => {
      const view = new DataView(new ArrayBuffer(fields.reduce((sum, [size]) => sum + size, 0)));
      let offset = 0;
      for (const [size, value] of fields) {
        if (size === 2) view.setUint16(offset, value, true);
        else view.setUint32(offset, value, true);
        offset += size;
      }
      return new Uint8Array(view.buffer);
    };
    const locals = [];
    const central = [];
    let offset = 0;
    for (const { name, data, crc } of files) {
      const nameBytes = encoder.encode(name);
      const length = lengthOf(data);
      // version, flags (UTF-8 names), method, time, date, crc, two sizes, name length, extra length
      const common = [[2, 20], [2, 0x0800], [2, 0], [2, time], [2, day], [4, crc], [4, length], [4, length], [2, nameBytes.length], [2, 0]];
      const header = record([[4, 0x04034b50], ...common]);
      central.push(record([[4, 0x02014b50], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]]), nameBytes);
      locals.push(header, nameBytes, data);
      offset += header.length + nameBytes.length + length;
    }
    const size = central.reduce((sum, c) => sum + c.length, 0);
    const end = record([[4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, offset], [2, 0]]);
    return [...locals, ...central, end];
  }

  // The same ZIP as one array. Only for Uint8Array files.
  const buildZip = (files, date) => concat(zipParts(files.map((f) => ({ ...f, crc: crc32(f.data) })), date));

  // Highest quality that fits in maxBytes, shrinking the image only when needed.
  // encode(quality, scale) resolves to anything with a `size`.
  async function fitToSize(encode, maxBytes) {
    let scale = 1;
    let smallest;
    for (let attempt = 0; attempt < 12; attempt++) {
      smallest = await encode(0.4, scale);
      if (smallest.size <= maxBytes) {
        let low = 0.4;
        let high = 0.95;
        let blob = smallest;
        for (let i = 0; i < 6; i++) {
          const mid = (low + high) / 2;
          const result = await encode(mid, scale);
          if (result.size <= maxBytes) {
            blob = result;
            low = mid;
          } else high = mid;
        }
        return { blob, met: true };
      }
      scale *= Math.min(0.9, Math.max(0.5, Math.sqrt(maxBytes / smallest.size)));
    }
    return { blob: smallest, met: false };
  }

  // ---- Crop maths, kept for cropping in Image to PDF (next phase) ----
  // Every value is a fraction of the image (0..1). ratio is the wanted pixel width/height (0 = free).
  function initialCrop(ratio, imageRatio) {
    if (!ratio) return { x: 0, y: 0, w: 1, h: 1 };
    const r = ratio / imageRatio;
    const w = Math.min(1, r);
    const h = Math.min(1, 1 / r);
    return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
  }

  function dragCrop(rect, handle, dx, dy, ratio = 0, imageRatio = 1, min = 0.05) {
    const clamp = (v, low, high) => Math.min(high, Math.max(low, v));
    if (handle === 'move') return { ...rect, x: clamp(rect.x + dx, 0, 1 - rect.w), y: clamp(rect.y + dy, 0, 1 - rect.h) };
    const west = handle.includes('w');
    const north = handle.includes('n');
    const ax = west ? rect.x + rect.w : rect.x; // the opposite corner stays put
    const ay = north ? rect.y + rect.h : rect.y;
    const maxW = west ? ax : 1 - ax;
    const maxH = north ? ay : 1 - ay;
    let w = clamp(rect.w + (west ? -dx : dx), min, maxW);
    let h = clamp(rect.h + (north ? -dy : dy), min, maxH);
    if (ratio) {
      const r = ratio / imageRatio;
      h = w / r;
      if (h > maxH) {
        h = maxH;
        w = h * r;
      }
    }
    return { x: west ? ax - w : ax, y: north ? ay - h : ay, w, h };
  }

  return {
    formatBytes, safeName, uniqueName, sniffType, fitDimensions, layoutPage, pdfParts, buildPdf,
    crc32, zipParts, buildZip, fitToSize, initialCrop, dragCrop,
  };
});
