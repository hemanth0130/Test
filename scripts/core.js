/* Pure helpers with no DOM access. Used by the app and tested with `node --test`. */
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

  function concat(chunks) {
    const out = new Uint8Array(chunks.reduce((sum, c) => sum + c.length, 0));
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    return out;
  }

  // images: [{ jpeg: Uint8Array (RGB JPEG), width, height }]
  function buildPdf(images, options) {
    if (!images.length) throw new Error('Add at least one image');
    const encoder = new TextEncoder();
    const chunks = [];
    const offsets = [];
    let length = 0;
    const push = (data) => {
      const bytes = typeof data === 'string' ? encoder.encode(data) : data;
      chunks.push(bytes);
      length += bytes.length;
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
      object(page + 2, `<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.jpeg.length} >>`, image.jpeg);
    });

    const count = 3 + images.length * 3;
    const xref = length;
    push(`xref\n0 ${count}\n0000000000 65535 f \n`);
    for (let id = 1; id < count; id++) push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
    push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return concat(chunks);
  }

  const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  // ZIP without compression (images are already compressed). files: [{ name, data: Uint8Array }]
  function buildZip(files, date = new Date()) {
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
    for (const { name, data } of files) {
      const nameBytes = encoder.encode(name);
      const crc = crc32(data);
      // version, flags (UTF-8 names), method, time, date, crc, two sizes, name length, extra length
      const common = [[2, 20], [2, 0x0800], [2, 0], [2, time], [2, day], [4, crc], [4, data.length], [4, data.length], [2, nameBytes.length], [2, 0]];
      const header = record([[4, 0x04034b50], ...common]);
      central.push(record([[4, 0x02014b50], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]]), nameBytes);
      locals.push(header, nameBytes, data);
      offset += header.length + nameBytes.length + data.length;
    }
    const size = central.reduce((sum, c) => sum + c.length, 0);
    const end = record([[4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, offset], [2, 0]]);
    return concat([...locals, ...central, end]);
  }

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

  // ---- Crop: every value is a fraction of the image (0..1) ----
  // ratio is the wanted pixel width/height (0 = free).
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

  // ---- Colour ----
  const PRESETS = {
    Original: {},
    Vivid: { saturation: 35, contrast: 12 },
    Mono: { effect: 'mono' },
    Noir: { effect: 'mono', contrast: 35 },
    Sepia: { effect: 'sepia' },
    Warm: { warmth: 45, saturation: 8 },
    Cool: { warmth: -45 },
    Fade: { fade: 22, saturation: -15 },
    Invert: { effect: 'invert' },
  };

  // In-place adjustment of RGBA data (a Uint8ClampedArray). Sliders are -100..100.
  function adjustPixels(data, { brightness = 0, contrast = 0, saturation = 0, warmth = 0, fade = 0, effect = 'none' }) {
    const c = contrast * 1.5;
    const factor = (259 * (c + 255)) / (255 * (259 - c));
    const light = brightness * 1.27;
    const sat = effect === 'mono' ? 0 : 1 + saturation / 100;
    const warm = warmth * 0.4;
    const lift = fade / 100;
    for (let i = 0; i < data.length; i += 4) {
      let r = data[i];
      let g = data[i + 1];
      let b = data[i + 2];
      if (effect === 'sepia') {
        [r, g, b] = [0.393 * r + 0.769 * g + 0.189 * b, 0.349 * r + 0.686 * g + 0.168 * b, 0.272 * r + 0.534 * g + 0.131 * b];
      } else if (effect === 'invert') {
        [r, g, b] = [255 - r, 255 - g, 255 - b];
      }
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      r = factor * (gray + (r - gray) * sat - 128) + 128 + light + warm;
      g = factor * (gray + (g - gray) * sat - 128) + 128 + light;
      b = factor * (gray + (b - gray) * sat - 128) + 128 + light - warm;
      data[i] = r + (150 - r) * lift;
      data[i + 1] = g + (150 - g) * lift;
      data[i + 2] = b + (150 - b) * lift;
    }
    return data;
  }

  // Dominant colours of RGBA data as [r, g, b], most common first.
  function palette(data, count = 6) {
    const buckets = new Map();
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
      const bucket = buckets.get(key) || [0, 0, 0, 0];
      bucket[0] += data[i];
      bucket[1] += data[i + 1];
      bucket[2] += data[i + 2];
      bucket[3] += 1;
      buckets.set(key, bucket);
    }
    const picked = [];
    for (const [r, g, b, n] of [...buckets.values()].sort((x, y) => y[3] - x[3])) {
      const color = [r, g, b].map((v) => Math.round(v / n));
      if (picked.every((p) => Math.hypot(p[0] - color[0], p[1] - color[1], p[2] - color[2]) > 40)) picked.push(color);
      if (picked.length === count) break;
    }
    return picked;
  }

  const toHex = (rgb) => `#${Array.from(rgb).slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;

  // ---- Layout ----
  function collageLayout(sizes, { layout = 'grid', columns = 2, gap = 0, width = 1080 } = {}) {
    const count = sizes.length;
    const space = Math.min(gap, width / (2 * (count + 1))); // gaps never swallow the picture
    let height;
    let rects;
    if (layout === 'vertical') {
      let y = space;
      rects = sizes.map(([w, h]) => {
        const rect = { x: space, y, w: width - 2 * space, h: (h * (width - 2 * space)) / w };
        y += rect.h + space;
        return rect;
      });
      height = y;
    } else if (layout === 'horizontal') {
      const row = (width - space * (count + 1)) / sizes.reduce((sum, [w, h]) => sum + w / h, 0);
      let x = space;
      rects = sizes.map(([w, h]) => {
        const rect = { x, y: space, w: (row * w) / h, h: row };
        x += rect.w + space;
        return rect;
      });
      height = row + 2 * space;
    } else {
      const cols = Math.min(columns, count);
      const cell = (width - space * (cols + 1)) / cols;
      rects = sizes.map((_, i) => ({ x: space + (i % cols) * (cell + space), y: space + Math.floor(i / cols) * (cell + space), w: cell, h: cell }));
      height = Math.ceil(count / cols) * (cell + space) + space;
    }
    const scale = Math.min(1, Math.sqrt(16e6 / (width * height)), 8192 / Math.max(width, height));
    return {
      width: Math.round(width * scale),
      height: Math.max(1, Math.round(height * scale)),
      rects: rects.map((r) => ({ x: r.x * scale, y: r.y * scale, w: r.w * scale, h: r.h * scale })),
    };
  }

  function splitTiles(width, height, rows, cols) {
    const tiles = [];
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const x = Math.round((col * width) / cols);
        const y = Math.round((row * height) / rows);
        tiles.push({ row: row + 1, col: col + 1, x, y, w: Math.round(((col + 1) * width) / cols) - x, h: Math.round(((row + 1) * height) / rows) - y });
      }
    }
    return tiles;
  }

  // ---- Photo metadata (EXIF in JPEG files) ----
  const EXIF_TAGS = {
    0x010f: 'Camera make', 0x0110: 'Camera model', 0x0131: 'Software', 0x9003: 'Date taken',
    0x829a: 'Exposure (s)', 0x829d: 'F-number', 0x8827: 'ISO', 0x920a: 'Focal length (mm)',
  };

  function parseTiff(view, start, out) {
    const little = view.getUint16(start) === 0x4949;
    const u16 = (o) => view.getUint16(start + o, little);
    const u32 = (o) => view.getUint32(start + o, little);
    const sizes = { 2: 1, 3: 2, 4: 4, 5: 8 };
    const value = (entry) => {
      const type = u16(entry + 2);
      const count = u32(entry + 4);
      const at = (sizes[type] || 1) * count > 4 ? u32(entry + 8) : entry + 8;
      if (type === 2) {
        let text = '';
        for (let i = 0; i < count - 1 && i < 200; i++) text += String.fromCharCode(view.getUint8(start + at + i));
        return text.trim();
      }
      if (type === 3) return u16(at);
      if (type === 4) return u32(at);
      if (type === 5) {
        const list = Array.from({ length: Math.min(count, 3) }, (_, i) => u32(at + i * 8) / (u32(at + i * 8 + 4) || 1));
        return count === 1 ? list[0] : list;
      }
      return undefined;
    };
    const walk = (dir, visit) => {
      const entries = u16(dir);
      for (let i = 0; i < entries; i++) visit(u16(dir + 2 + i * 12), dir + 2 + i * 12);
    };
    const gps = {};
    const read = (tag, entry) => {
      if (tag === 0x8825) walk(u32(entry + 8), (t, e) => { gps[t] = value(e); });
      else if (tag === 0x8769) walk(u32(entry + 8), read);
      else if (EXIF_TAGS[tag]) out[EXIF_TAGS[tag]] = value(entry);
    };
    walk(u32(4), read);
    const degrees = (v, ref) => (Array.isArray(v) ? ((v[0] + v[1] / 60 + v[2] / 3600) * (ref === 'S' || ref === 'W' ? -1 : 1)).toFixed(5) : '');
    const lat = degrees(gps[2], gps[1]);
    const lon = degrees(gps[4], gps[3]);
    if (lat && lon) out['GPS location'] = `${lat}, ${lon}`;
  }

  function readExif(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const out = {};
    try {
      if (view.getUint16(0) !== 0xffd8) return out;
      for (let offset = 2; offset + 10 < bytes.length; offset += 2 + view.getUint16(offset + 2)) {
        const marker = view.getUint16(offset);
        if (marker === 0xffe1 && view.getUint32(offset + 4) === 0x45786966) {
          parseTiff(view, offset + 10, out);
          break;
        }
        if (marker === 0xffda || marker >> 8 !== 0xff) break;
      }
    } catch { /* damaged metadata: show what was readable */ }
    return out;
  }

  return {
    formatBytes, safeName, uniqueName, fitDimensions, layoutPage, buildPdf, crc32, buildZip, fitToSize,
    initialCrop, dragCrop, PRESETS, adjustPixels, palette, toHex, collageLayout, splitTiles, readExif,
  };
});
