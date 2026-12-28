'use strict';
(() => {
  const { register, el, drop, decode, sizeOf, draw, toBlob, save, copy, busy, toast, outputName, log, webpSupported } = window.App;
  const { formatBytes, readExif } = window.Core;

  register({
    id: 'info',
    title: 'Info & privacy',
    text: 'See hidden data and remove it',
    paths: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    html: `${drop('Choose a photo', 'Check size, camera and location data', false)}
      <div data-panel hidden>
        <div class="stage"><img alt="Selected photo"></div>
        <div class="card">
          <dl data-list></dl>
          <div class="row"><button type="button" data-base64>Copy Base64</button><button type="button" class="primary" data-clean>Remove metadata & download</button></div>
        </div>
      </div>`,
    setup(q) {
      let file;
      let url = '';

      async function sha256(buffer) {
        if (!window.crypto?.subtle) return 'Needs HTTPS';
        const hash = await window.crypto.subtle.digest('SHA-256', buffer);
        return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
      }

      const format = (name, value) => {
        if (name === 'Exposure (s)' && value > 0 && value < 1) return `1/${Math.round(1 / value)}`;
        return typeof value === 'number' ? String(+value.toFixed(2)) : String(value);
      };

      q('[data-base64]').onclick = (e) => busy(e.currentTarget, async () => {
        const reader = new FileReader();
        const text = await new Promise((resolve, reject) => {
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(file);
        });
        await copy(text, 'Base64 copied');
      });

      // Re-drawing the pixels leaves all camera, time and location tags behind.
      q('[data-clean]').onclick = (e) => busy(e.currentTarget, async () => {
        const keep = file.type === 'image/png' || (file.type === 'image/webp' && webpSupported);
        const type = keep ? file.type : 'image/jpeg';
        const source = await decode(file);
        const canvas = draw(source, { background: type === 'image/jpeg' ? '#fff' : '' });
        source.close?.();
        const blob = await toBlob(canvas, type, 0.95);
        const name = outputName(file, 'clean', type);
        save(blob, name);
        log('CLEAN', name, `Metadata removed · ${formatBytes(blob.size)}`);
        toast('Clean copy saved');
      });

      return async (files) => {
        try {
          const next = files[0];
          const source = await decode(next);
          const [w, h] = sizeOf(source);
          source.close?.();
          const buffer = await next.arrayBuffer();
          const exif = readExif(new Uint8Array(buffer));
          const gcd = (a, b) => (b ? gcd(b, a % b) : a);
          const d = gcd(w, h);
          const rows = {
            Name: next.name,
            Type: next.type || 'unknown',
            Size: formatBytes(next.size),
            Dimensions: `${w} × ${h} px`,
            Megapixels: ((w * h) / 1e6).toFixed(1),
            'Aspect ratio': w / d <= 50 ? `${w / d}:${h / d}` : `${(w / h).toFixed(2)}:1`,
            'SHA-256': await sha256(buffer),
            ...(Object.keys(exif).length ? exif : { Metadata: 'No camera or location data found' }),
          };
          file = next;
          URL.revokeObjectURL(url);
          url = URL.createObjectURL(file);
          q('img').src = url;
          q('[data-list]').replaceChildren(...Object.entries(rows).flatMap(([name, value]) => [
            el('dt', { textContent: name }),
            el('dd', { textContent: format(name, value) }),
          ]));
          q('[data-panel]').hidden = false;
        } catch (error) {
          toast(error.message, true);
        }
      };
    },
  });
})();
