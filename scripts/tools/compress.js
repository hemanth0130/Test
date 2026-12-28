'use strict';
(() => {
  const { register, el, drop, decode, sizeOf, draw, toBlob, save, busy, log, outputName, webpSupported } = window.App;
  const { formatBytes, uniqueName, fitDimensions, fitToSize, buildZip } = window.Core;

  register({
    id: 'compress',
    title: 'Compress & convert',
    text: 'Smaller files, exact KB targets, JPG / PNG / WebP',
    paths: '<path d="M4 14h6v6M20 10h-6V4M10 14l-7 7M14 10l7-7"/>',
    html: `${drop('Add photos', 'One or many. Results appear automatically.', true)}
      <div class="card">
        <div class="grid2">
          <label>Format<select data-format><option value="image/jpeg">JPG</option><option value="image/webp">WebP</option><option value="image/png">PNG (lossless)</option></select></label>
          <label>Longest side<select data-side><option value="0">Original</option><option value="2048">2048 px</option><option value="1280">1280 px</option><option value="800">800 px</option></select></label>
        </div>
        <label class="range" data-lossy>Quality <output>80%</output><input type="range" data-quality min="10" max="100" step="5" value="80"></label>
        <label data-lossy>Or keep under (KB), handy for exam and job forms<input type="number" data-target min="5" max="50000" inputmode="numeric" placeholder="Off"></label>
        <div class="chips" data-lossy>
          <button type="button" data-kb="">Off</button><button type="button" data-kb="20">20 KB</button><button type="button" data-kb="50">50 KB</button><button type="button" data-kb="100">100 KB</button><button type="button" data-kb="200">200 KB</button>
        </div>
      </div>
      <ul class="list" data-list></ul>
      <div class="row" data-actions hidden>
        <button type="button" class="primary" data-zip>Download all (.zip)</button>
        <button type="button" data-clear>Clear all</button>
      </div>
      <dialog class="wide" aria-label="Compare before and after">
        <div class="compare"><img alt="Compressed image" data-after><img alt="Original image" data-before></div>
        <input type="range" data-slide data-unit="" min="0" max="100" value="50" aria-label="Slide to compare">
        <p class="compare-labels"><span>◀ Original</span><span>Compressed ▶</span></p>
        <form method="dialog"><button class="primary">Close</button></form>
      </dialog>`,
    setup(q, view) {
      let jobs = [];
      let jobRun = 0;

      function options() {
        const type = q('[data-format]').value;
        const kb = Number(q('[data-target]').value);
        return {
          type,
          maxSide: Number(q('[data-side]').value),
          quality: q('[data-quality]').value / 100,
          targetBytes: type !== 'image/png' && kb > 0 ? kb * 1024 : 0,
        };
      }

      async function compress(file, { type, maxSide, quality, targetBytes }) {
        const source = await decode(file);
        try {
          const background = type === 'image/jpeg' ? '#fff' : '';
          let cache = {};
          const encode = (amount, scale = 1) => {
            if (cache.scale !== scale) cache = { scale, canvas: draw(source, { maxSide, scale, background }) };
            return toBlob(cache.canvas, type, amount);
          };
          let blob;
          let met = true;
          if (targetBytes) ({ blob, met } = await fitToSize(encode, targetBytes));
          else blob = await encode(quality);
          if (blob.type !== type) throw new Error('This browser cannot save that format. Choose JPG.');

          const [sw, sh] = sizeOf(source);
          const [w, h] = fitDimensions(sw, sh, maxSide);
          // Keep the original when re-encoding would only make it bigger.
          if (file.type === type && w === sw && h === sh && blob.size >= file.size && (!targetBytes || file.size <= targetBytes)) {
            return { blob: file, met: true, kept: true, name: file.name };
          }
          return { blob, met, kept: false, name: outputName(file, 'compressed', type) };
        } finally {
          source.close?.();
        }
      }

      async function process() {
        const run = ++jobRun;
        const settings = options();
        for (const job of jobs) {
          if (job.result || job.error) continue;
          let result = null;
          let error = '';
          try {
            result = await compress(job.file, settings);
          } catch (e) {
            error = e.message || 'Could not process this image';
          }
          if (run !== jobRun) return; // settings changed meanwhile
          if (result) result.url = URL.createObjectURL(result.blob);
          Object.assign(job, { result, error });
          render();
        }
      }

      function dropResult(job) {
        if (job.result) URL.revokeObjectURL(job.result.url);
        job.result = null;
        job.error = '';
      }

      function redo() {
        jobs.forEach(dropResult);
        render();
        process();
      }

      function logResults(list) {
        const before = list.reduce((sum, j) => sum + j.file.size, 0);
        const after = list.reduce((sum, j) => sum + j.result.blob.size, 0);
        const title = list.length > 1 ? `${list.length} images` : list[0].result.name;
        log('COMPRESS', title, `${formatBytes(before)} → ${formatBytes(after)}`, Math.max(0, before - after));
      }

      const slide = (percent) => { q('[data-before]').style.clipPath = `inset(0 ${100 - percent}% 0 0)`; };

      function compare(job) {
        q('[data-before]').src = job.url;
        q('[data-after]').src = job.result.url;
        q('[data-slide]').value = 50;
        slide(50);
        q('dialog').showModal();
      }

      const action = (text, label, onclick, disabled = false) => {
        const button = el('button', { type: 'button', textContent: text, title: label, disabled, onclick });
        button.setAttribute('aria-label', label);
        return button;
      };

      function render() {
        q('[data-actions]').hidden = !jobs.length;
        q('[data-zip]').disabled = !jobs.some((j) => j.result) || jobs.some((j) => !j.result && !j.error);
        q('[data-list]').replaceChildren(...jobs.map((job) => {
          const { result } = job;
          const meta = el('p', { className: 'meta' });
          if (job.error) {
            meta.append(el('span', { className: 'bad', textContent: job.error }));
          } else if (!result) {
            meta.textContent = `${formatBytes(job.file.size)} · working…`;
          } else {
            const change = Math.round((1 - result.blob.size / job.file.size) * 100);
            const label = result.kept ? 'already optimal' : `${change < 0 ? '+' : '−'}${Math.abs(change)}%`;
            meta.append(
              `${formatBytes(job.file.size)} → ${formatBytes(result.blob.size)} `,
              el('span', { className: change < 0 ? 'bad' : 'good', textContent: `(${label})` }),
              result.met ? '' : ' · could not reach target',
            );
          }
          const thumb = el('img', { src: job.url, alt: '' });
          thumb.onerror = () => thumb.removeAttribute('src');
          return el('li', { className: 'item' },
            thumb,
            el('div', { className: 'info' }, el('p', { textContent: job.file.name }), meta),
            el('div', { className: 'tools' },
              action('⇆', 'Compare before and after', () => compare(job), !result),
              action('⤓', 'Download', () => { save(result.blob, result.name); logResults([job]); }, !result),
              action('✕', 'Remove', () => {
                dropResult(job);
                URL.revokeObjectURL(job.url);
                jobs = jobs.filter((j) => j !== job);
                render();
                process();
              })));
        }));
      }

      function sync() {
        const target = q('[data-target]').value;
        const lossless = q('[data-format]').value === 'image/png';
        view.querySelectorAll('[data-lossy]').forEach((node) => { node.hidden = lossless; });
        q('[data-quality]').disabled = Number(target) > 0;
        view.querySelectorAll('[data-kb]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kb === target)));
      }

      ['[data-format]', '[data-side]', '[data-quality]', '[data-target]'].forEach((selector) => {
        q(selector).onchange = () => { sync(); redo(); };
      });
      view.querySelectorAll('[data-kb]').forEach((b) => {
        b.onclick = () => {
          q('[data-target]').value = b.dataset.kb;
          sync();
          redo();
        };
      });
      q('[data-slide]').oninput = (e) => slide(Number(e.target.value));
      q('[data-zip]').onclick = (e) => busy(e.currentTarget, async () => {
        const done = jobs.filter((j) => j.result);
        const used = new Set();
        const files = [];
        for (const { result } of done) {
          files.push({ name: uniqueName(result.name, used), data: new Uint8Array(await result.blob.arrayBuffer()) });
        }
        save(new Blob([buildZip(files)], { type: 'application/zip' }), 'ImageToolkit_compressed.zip');
        logResults(done);
      });
      q('[data-clear]').onclick = () => {
        jobRun++;
        jobs.forEach((job) => { dropResult(job); URL.revokeObjectURL(job.url); });
        jobs = [];
        render();
      };
      if (!webpSupported) q('option[value="image/webp"]').disabled = true;
      sync();

      return (files) => {
        jobs.push(...files.map((file) => ({ file, url: URL.createObjectURL(file), result: null, error: '' })));
        render();
        process();
      };
    },
  });
})();
