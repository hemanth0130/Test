'use strict';
(() => {
  const { register, drop, decode, draw, toBlob, save, busy, toast, frame, log } = window.App;
  const { collageLayout } = window.Core;

  // Fills the box and crops the overflow, like CSS object-fit: cover.
  function cover(context, image, { x, y, w, h }) {
    const scale = Math.max(w / image.width, h / image.height);
    const sw = w / scale;
    const sh = h / scale;
    context.drawImage(image, (image.width - sw) / 2, (image.height - sh) / 2, sw, sh, x, y, w, h);
  }

  register({
    id: 'collage',
    title: 'Collage & stitch',
    text: 'Grid, side by side or one long image',
    paths: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 12h18M12 12v9"/>',
    html: `${drop('Add photos', 'Add two or more, in order', true)}
      <div data-panel hidden>
        <div class="stage"><canvas></canvas></div>
        <div class="card">
          <div class="grid3">
            <label>Layout<select data-layout><option value="grid">Grid</option><option value="vertical">Vertical</option><option value="horizontal">Horizontal</option></select></label>
            <label>Columns<select data-columns><option>2</option><option>3</option><option>4</option></select></label>
            <label>Width<select data-width><option value="1080">1080 px</option><option value="2048">2048 px</option><option value="3000">3000 px</option></select></label>
          </div>
          <label class="range">Spacing <output>12 px</output><input type="range" data-gap data-unit=" px" min="0" max="60" step="2" value="12"></label>
          <label>Background<input type="color" data-background value="#ffffff"></label>
          <p class="size" data-count></p>
          <div class="row"><button type="button" data-clear>Clear</button><button type="button" class="primary" data-save>Download</button></div>
        </div>
      </div>`,
    setup(q) {
      const canvas = q('canvas');
      let images = [];

      const paint = frame(() => {
        q('[data-panel]').hidden = !images.length;
        if (!images.length) return;
        const layout = q('[data-layout]').value;
        const { width, height, rects } = collageLayout(images.map((i) => [i.width, i.height]), {
          layout,
          columns: Number(q('[data-columns]').value),
          gap: Number(q('[data-gap]').value),
          width: Number(q('[data-width]').value),
        });
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        context.fillStyle = q('[data-background]').value;
        context.fillRect(0, 0, width, height);
        context.imageSmoothingQuality = 'high';
        rects.forEach((rect, i) => cover(context, images[i], rect));
        q('[data-columns]').disabled = layout !== 'grid';
        q('[data-count]').textContent = `${images.length} photo${images.length > 1 ? 's' : ''} · ${width} × ${height} px`;
      });

      ['[data-layout]', '[data-columns]', '[data-width]', '[data-gap]', '[data-background]'].forEach((selector) => {
        q(selector).oninput = paint;
        q(selector).onchange = paint;
      });
      q('[data-clear]').onclick = () => {
        images = [];
        paint();
      };
      q('[data-save]').onclick = (e) => busy(e.currentTarget, async () => {
        const blob = await toBlob(canvas);
        save(blob, 'ImageToolkit_collage.jpg');
        log('COLLAGE', 'ImageToolkit_collage.jpg', `${images.length} photos · ${canvas.width} × ${canvas.height}`);
        toast('Collage saved');
      });

      return async (files) => {
        for (const file of files) {
          if (images.length >= 30) {
            toast('A collage holds up to 30 photos', true);
            break;
          }
          try {
            const source = await decode(file);
            images.push(draw(source, { maxSide: 2000 })); // smaller copy saves memory
            source.close?.();
          } catch (error) {
            toast(error.message, true);
          }
        }
        paint();
      };
    },
  });
})();
