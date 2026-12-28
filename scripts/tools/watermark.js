'use strict';
(() => {
  const { register, drop, decode, draw, toBlob, save, busy, toast, frame, keepType, outputName, log } = window.App;
  const { uniqueName, buildZip } = window.Core;

  // position: tl, tr, bl, br, c or tile. size is a percentage of the image width.
  function stamp(canvas, { text, position, size, opacity, color }) {
    const context = canvas.getContext('2d');
    const px = Math.max(8, Math.round((canvas.width * size) / 100));
    context.save();
    context.font = `600 ${px}px system-ui, sans-serif`;
    context.fillStyle = color;
    context.globalAlpha = opacity;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.shadowColor = 'rgba(0, 0, 0, .4)';
    context.shadowBlur = px / 6;
    const width = context.measureText(text).width;
    const pad = px * 0.8;
    if (position === 'tile') {
      context.translate(canvas.width / 2, canvas.height / 2);
      context.rotate(-Math.PI / 6);
      const reach = Math.hypot(canvas.width, canvas.height) / 2;
      for (let y = -reach; y <= reach; y += px * 4) {
        for (let x = -reach; x <= reach; x += width + px * 3) context.fillText(text, x, y);
      }
    } else {
      const x = position === 'c' ? canvas.width / 2 : position[1] === 'l' ? pad + width / 2 : canvas.width - pad - width / 2;
      const y = position === 'c' ? canvas.height / 2 : position[0] === 't' ? pad + px / 2 : canvas.height - pad - px / 2;
      context.fillText(text, x, y);
    }
    context.restore();
  }

  register({
    id: 'watermark',
    title: 'Watermark',
    text: 'Protect one photo or a whole batch',
    paths: '<path d="M4 7V4h16v3M9 20h6M12 4v16"/>',
    html: `${drop('Add photos', 'The same watermark goes on all of them', true)}
      <div data-panel hidden>
        <div class="stage"><canvas></canvas></div>
        <div class="card">
          <label>Text<input type="text" data-text value="© ImageToolkit" maxlength="80"></label>
          <div class="grid2">
            <label>Position<select data-position><option value="br">Bottom right</option><option value="bl">Bottom left</option><option value="tr">Top right</option><option value="tl">Top left</option><option value="c">Center</option><option value="tile">Tiled</option></select></label>
            <label>Colour<input type="color" data-color value="#ffffff"></label>
          </div>
          <label class="range">Size <output>5%</output><input type="range" data-size min="2" max="15" value="5"></label>
          <label class="range">Opacity <output>70%</output><input type="range" data-opacity min="10" max="100" step="5" value="70"></label>
          <p class="size" data-count></p>
          <button type="button" class="primary" data-save>Download</button>
        </div>
      </div>`,
    setup(q) {
      const canvas = q('canvas');
      let files = [];
      let preview;

      const settings = () => ({
        text: q('[data-text]').value,
        position: q('[data-position]').value,
        size: Number(q('[data-size]').value),
        opacity: q('[data-opacity]').value / 100,
        color: q('[data-color]').value,
      });

      const paint = frame(() => {
        if (!preview) return;
        canvas.width = preview.width;
        canvas.height = preview.height;
        canvas.getContext('2d').drawImage(preview, 0, 0);
        stamp(canvas, settings());
      });

      ['[data-text]', '[data-position]', '[data-color]', '[data-size]', '[data-opacity]'].forEach((selector) => {
        q(selector).oninput = paint;
        q(selector).onchange = paint;
      });

      q('[data-save]').onclick = (e) => busy(e.currentTarget, async () => {
        const options = settings();
        const used = new Set();
        const results = [];
        for (const file of files) {
          const type = keepType(file);
          const source = await decode(file);
          const out = draw(source, { background: type === 'image/jpeg' ? '#fff' : '' });
          source.close?.();
          stamp(out, options);
          results.push({ name: uniqueName(outputName(file, 'watermarked', type), used), blob: await toBlob(out, type) });
        }
        if (results.length === 1) {
          save(results[0].blob, results[0].name);
        } else {
          const entries = [];
          for (const { name, blob } of results) entries.push({ name, data: new Uint8Array(await blob.arrayBuffer()) });
          save(new Blob([buildZip(entries)], { type: 'application/zip' }), 'ImageToolkit_watermarked.zip');
        }
        log('WATERMARK', results.length === 1 ? results[0].name : `${results.length} images`, options.text);
        toast('Watermark added');
      });

      return async (list) => {
        try {
          const source = await decode(list[0]);
          preview = draw(source, { maxSide: 900, background: keepType(list[0]) === 'image/jpeg' ? '#fff' : '' });
          source.close?.();
          files = list;
          q('[data-panel]').hidden = false;
          q('[data-count]').textContent = `${files.length} photo${files.length > 1 ? 's' : ''} selected`;
          q('[data-save]').textContent = files.length > 1 ? 'Download all (.zip)' : 'Download';
          paint();
        } catch (error) {
          toast(error.message, true);
        }
      };
    },
  });
})();
