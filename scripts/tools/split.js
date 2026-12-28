'use strict';
(() => {
  const { register, el, drop, decode, draw, toBlob, save, busy, toast, keepType, outputName, log } = window.App;
  const { splitTiles, buildZip } = window.Core;
  const choices = [1, 2, 3, 4, 5].map((n) => `<option${n === 3 ? ' selected' : ''}>${n}</option>`).join('');

  register({
    id: 'split',
    title: 'Split image',
    text: 'Cut into tiles for social grids',
    paths: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18"/>',
    html: `${drop('Choose a photo', 'Split it into rows and columns', false)}
      <div data-panel hidden>
        <div class="stage"><canvas></canvas></div>
        <div class="card">
          <div class="grid2"><label>Rows<select data-rows>${choices}</select></label><label>Columns<select data-cols>${choices}</select></label></div>
          <p class="size" data-info></p>
          <button type="button" class="primary" data-save>Download tiles (.zip)</button>
        </div>
      </div>`,
    setup(q) {
      const canvas = q('canvas');
      let file;
      let full;
      let preview;

      const grid = () => [Number(q('[data-rows]').value), Number(q('[data-cols]').value)];

      function paint() {
        const context = canvas.getContext('2d');
        canvas.width = preview.width;
        canvas.height = preview.height;
        context.drawImage(preview, 0, 0);
        context.lineWidth = Math.max(2, preview.width / 300);
        context.strokeStyle = '#fff';
        context.shadowColor = '#000';
        context.shadowBlur = 4;
        const tiles = splitTiles(preview.width, preview.height, ...grid());
        tiles.forEach((t) => context.strokeRect(t.x, t.y, t.w, t.h));
        const [first] = splitTiles(full.width, full.height, ...grid());
        q('[data-info]').textContent = `${tiles.length} tiles · about ${first.w} × ${first.h} px each`;
      }

      q('[data-rows]').onchange = paint;
      q('[data-cols]').onchange = paint;
      q('[data-save]').onclick = (e) => busy(e.currentTarget, async () => {
        const type = keepType(file);
        const entries = [];
        for (const tile of splitTiles(full.width, full.height, ...grid())) {
          const piece = el('canvas', { width: tile.w, height: tile.h });
          piece.getContext('2d').drawImage(full, tile.x, tile.y, tile.w, tile.h, 0, 0, tile.w, tile.h);
          const blob = await toBlob(piece, type, 0.95);
          entries.push({ name: outputName(file, `r${tile.row}c${tile.col}`, type), data: new Uint8Array(await blob.arrayBuffer()) });
        }
        save(new Blob([buildZip(entries)], { type: 'application/zip' }), 'ImageToolkit_tiles.zip');
        log('SPLIT', file.name, `${entries.length} tiles`);
        toast('Tiles saved');
      });

      return async (files) => {
        try {
          const source = await decode(files[0]);
          full = draw(source, { background: keepType(files[0]) === 'image/jpeg' ? '#fff' : '' });
          preview = draw(source, { maxSide: 900 });
          source.close?.();
          file = files[0];
          q('[data-panel]').hidden = false;
          paint();
        } catch (error) {
          toast(error.message, true);
        }
      };
    },
  });
})();
