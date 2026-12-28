'use strict';
(() => {
  const { register, el, drop, decode, draw, adjust, toBlob, save, busy, toast, log } = window.App;
  const { formatBytes, safeName, buildPdf } = window.Core;

  register({
    id: 'pdf',
    title: 'Images to PDF',
    text: 'Combine photos into one document',
    paths: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
    html: `${drop('Add images', 'Tap, drag and drop, or paste', true)}
      <div data-panel hidden>
        <ol class="list" data-list></ol>
        <div class="card">
          <div class="grid3">
            <label>Page<select data-page><option value="a4">A4</option><option value="letter">Letter</option><option value="fit">Fit image</option></select></label>
            <label>Orientation<select data-orient><option value="auto">Auto</option><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></label>
            <label>Margin<select data-margin><option value="none">None</option><option value="small" selected>Small</option><option value="large">Large</option></select></label>
          </div>
          <label class="range">Quality <output>80%</output><input type="range" data-quality min="10" max="100" step="5" value="80"></label>
          <label class="check"><input type="checkbox" data-gray> Grayscale</label>
          <label>File name<input type="text" data-name value="ImageToolkit_PDF" maxlength="100"></label>
          <p class="size" data-size role="status"></p>
          <button type="button" class="primary" data-save>Download PDF</button>
          <div class="row"><button type="button" data-share hidden>Share</button><button type="button" data-clear>Clear all</button></div>
        </div>
      </div>`,
    setup(q) {
      let pages = [];
      let sizeRun = 0;

      const options = () => ({
        size: q('[data-page]').value,
        orientation: q('[data-orient]').value,
        margin: q('[data-margin]').value,
        quality: q('[data-quality]').value / 100,
        gray: q('[data-gray]').checked,
      });

      // Cached per page, so changing one page does not redo the others.
      function encode(page, { quality, gray }) {
        const { rotation } = page;
        const key = `${rotation}|${quality}|${gray}`;
        if (page.key !== key) {
          page.key = key;
          page.encoded = (async () => {
            const source = await decode(page.file);
            try {
              const canvas = draw(source, { rotation, background: '#fff', readable: gray });
              if (gray) adjust(canvas, { effect: 'mono' });
              const blob = await toBlob(canvas, 'image/jpeg', quality);
              return { jpeg: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
            } finally {
              source.close?.();
            }
          })();
          page.encoded.catch(() => { page.key = ''; });
        }
        return page.encoded;
      }

      async function create() {
        const settings = options();
        const images = [];
        for (const page of [...pages]) images.push(await encode(page, settings));
        return buildPdf(images, settings);
      }

      async function measure() {
        const run = ++sizeRun;
        if (!pages.length) return;
        q('[data-size]').textContent = 'Calculating size…';
        let text;
        try {
          text = `PDF size: ${formatBytes((await create()).length)} · ${pages.length} page${pages.length > 1 ? 's' : ''}`;
        } catch (error) {
          text = error.message;
        }
        if (run === sizeRun) q('[data-size]').textContent = text;
      }

      const action = (text, label, onclick, disabled = false) => {
        const button = el('button', { type: 'button', textContent: text, title: label, disabled, onclick });
        button.setAttribute('aria-label', label);
        return button;
      };

      const move = (i, step) => {
        [pages[i], pages[i + step]] = [pages[i + step], pages[i]];
        render();
      };

      function render() {
        q('[data-panel]').hidden = !pages.length;
        q('[data-list]').replaceChildren(...pages.map((page, i) => {
          const thumb = el('img', { src: page.url, alt: '' });
          thumb.style.transform = `rotate(${page.rotation}deg)`;
          return el('li', { className: 'item' },
            thumb,
            el('div', { className: 'info' },
              el('p', { textContent: `${i + 1}. ${page.file.name}` }),
              el('p', { className: 'meta', textContent: formatBytes(page.file.size) })),
            el('div', { className: 'tools' },
              action('↑', 'Move up', () => move(i, -1), i === 0),
              action('↓', 'Move down', () => move(i, 1), i === pages.length - 1),
              action('↻', 'Rotate', () => { page.rotation = (page.rotation + 90) % 360; render(); }),
              action('✕', 'Remove', () => { URL.revokeObjectURL(page.url); pages.splice(i, 1); render(); })));
        }));
        measure();
      }

      const exportPdf = (button, share) => busy(button, async () => {
        const count = pages.length;
        const { gray, quality } = options();
        const name = `${safeName(q('[data-name]').value, 'ImageToolkit_PDF')}.pdf`;
        const blob = new Blob([await create()], { type: 'application/pdf' });
        if (share) await navigator.share({ files: [new File([blob], name, { type: blob.type })], title: name });
        else save(blob, name);
        log('PDF', name, `${count} image(s) · ${gray ? 'Grayscale' : 'Color'} · quality ${Math.round(quality * 100)}% · ${formatBytes(blob.size)}`);
        toast(share ? 'PDF shared' : 'PDF downloaded');
      });

      ['[data-page]', '[data-orient]', '[data-margin]', '[data-quality]', '[data-gray]'].forEach((selector) => {
        q(selector).onchange = () => {
          q('[data-orient]').disabled = q('[data-page]').value === 'fit';
          measure();
        };
      });
      q('[data-save]').onclick = (e) => exportPdf(e.currentTarget, false);
      q('[data-share]').onclick = (e) => exportPdf(e.currentTarget, true);
      q('[data-share]').hidden = !navigator.canShare?.({ files: [new File([''], 'a.pdf', { type: 'application/pdf' })] });
      q('[data-clear]').onclick = () => {
        pages.forEach((p) => URL.revokeObjectURL(p.url));
        pages = [];
        render();
      };

      return (files) => {
        pages.push(...files.map((file) => ({ file, url: URL.createObjectURL(file), rotation: 0, key: '', encoded: null })));
        render();
      };
    },
  });
})();
