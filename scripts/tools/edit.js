'use strict';
(() => {
  const { register, el, drop, decode, sizeOf, draw, adjust, toBlob, save, busy, toast, frame, keepType, outputName, log, webpSupported } = window.App;
  const { formatBytes, initialCrop, dragCrop, fitDimensions, PRESETS } = window.Core;
  const RATIOS = { Free: 0, '1:1': 1, '4:5': 4 / 5, '3:4': 3 / 4, '16:9': 16 / 9, '9:16': 9 / 16 };
  const SLIDERS = ['brightness', 'contrast', 'saturation', 'warmth'];

  register({
    id: 'edit',
    title: 'Photo editor',
    text: 'Crop, rotate, filters and resize',
    paths: '<path d="M6 2v14a2 2 0 0 0 2 2h14M18 22V8a2 2 0 0 0-2-2H2"/>',
    html: `${drop('Choose a photo', 'Crop, rotate, adjust and resize', false)}
      <div data-panel hidden>
        <div class="stage"><div class="frame"><canvas></canvas><div class="crop"><i data-h="nw"></i><i data-h="ne"></i><i data-h="sw"></i><i data-h="se"></i></div></div></div>
        <div class="card">
          <div class="row"><button type="button" data-turn="-90">⟲ Left</button><button type="button" data-turn="90">⟳ Right</button><button type="button" data-flip="flipX">Flip ↔</button><button type="button" data-flip="flipY">Flip ↕</button></div>
          <div class="chips" data-ratios></div>
          <div class="chips" data-presets></div>
          ${SLIDERS.map((name) => `<label class="range">${name[0].toUpperCase()}${name.slice(1)} <output>0</output><input type="range" data-${name} data-unit="" min="-100" max="100" value="0"></label>`).join('')}
          <div class="grid2">
            <label>Width (px)<input type="number" data-width min="1" max="8192" inputmode="numeric"></label>
            <label>Format<select data-format><option value="image/jpeg">JPG</option><option value="image/png">PNG</option><option value="image/webp">WebP</option></select></label>
          </div>
          <p class="size" data-out></p>
          <div class="row"><button type="button" data-reset>Reset</button><button type="button" class="primary" data-save>Download</button></div>
        </div>
      </div>`,
    setup(q, view) {
      const canvas = q('canvas');
      const box = q('.crop');
      const initial = () => ({ rotation: 0, flipX: false, flipY: false, ratio: 'Free', preset: 'Original', crop: initialCrop(0, 1) });
      let file;
      let source;
      let base; // oriented, downscaled copy used for the live preview
      let state = initial();
      let dragging = null;

      const orientation = () => ({ rotation: state.rotation, flipX: state.flipX, flipY: state.flipY });
      const settings = () => {
        const preset = PRESETS[state.preset];
        const values = { effect: preset.effect || 'none', fade: preset.fade || 0 };
        SLIDERS.forEach((name) => { values[name] = Number(q(`[data-${name}]`).value); });
        return values;
      };

      function fullSize() {
        const [w, h] = fitDimensions(...sizeOf(source));
        return state.rotation % 180 ? [h, w] : [w, h];
      }

      function cropPixels() {
        const [width, height] = fullSize();
        const { x, y, w, h } = state.crop;
        return { sx: Math.round(x * width), sy: Math.round(y * height), sw: Math.max(1, Math.round(w * width)), sh: Math.max(1, Math.round(h * height)) };
      }

      function outputSize() {
        const { sw, sh } = cropPixels();
        const wanted = Math.min(8192, Math.max(1, Math.round(Number(q('[data-width]').value) || sw)));
        return fitDimensions(wanted, Math.max(1, Math.round((wanted * sh) / sw)));
      }

      function placeCrop() {
        const { x, y, w, h } = state.crop;
        Object.assign(box.style, { left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` });
        q('[data-width]').placeholder = cropPixels().sw;
        const [outW, outH] = outputSize();
        q('[data-out]').textContent = `Output: ${outW} × ${outH} px`;
      }

      const paint = frame(() => {
        const context = canvas.getContext('2d', { willReadFrequently: true });
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(base, 0, 0);
        adjust(canvas, settings());
      });

      const resetCrop = () => {
        state.crop = initialCrop(RATIOS[state.ratio], base.width / base.height);
        placeCrop();
      };

      function rebase() {
        base = draw(source, { ...orientation(), maxSide: 900 });
        canvas.width = base.width;
        canvas.height = base.height;
        resetCrop();
        paint();
      }

      function sync() {
        view.querySelectorAll('[data-ratios] button').forEach((b) => b.setAttribute('aria-pressed', String(b.textContent === state.ratio)));
        view.querySelectorAll('[data-presets] button').forEach((b) => b.setAttribute('aria-pressed', String(b.textContent === state.preset)));
        SLIDERS.forEach((name) => {
          const input = q(`[data-${name}]`);
          input.closest('label').querySelector('output').textContent = input.value;
        });
      }

      function reset() {
        state = initial();
        SLIDERS.forEach((name) => { q(`[data-${name}]`).value = 0; });
        q('[data-width]').value = '';
        sync();
        rebase();
      }

      Object.keys(RATIOS).forEach((name) => {
        q('[data-ratios]').append(el('button', { type: 'button', textContent: name, onclick: () => { state.ratio = name; sync(); resetCrop(); } }));
      });
      Object.entries(PRESETS).forEach(([name, preset]) => {
        q('[data-presets]').append(el('button', {
          type: 'button',
          textContent: name,
          onclick: () => {
            state.preset = name;
            SLIDERS.forEach((slider) => { q(`[data-${slider}]`).value = preset[slider] || 0; });
            sync();
            paint();
          },
        }));
      });
      SLIDERS.forEach((name) => { q(`[data-${name}]`).oninput = paint; });
      view.querySelectorAll('[data-turn]').forEach((button) => {
        button.onclick = () => {
          const step = Number(button.dataset.turn);
          const mirrored = state.flipX !== state.flipY; // one mirror reverses the turning direction
          state.rotation = (state.rotation + (mirrored ? -step : step) + 360) % 360;
          rebase();
        };
      });
      view.querySelectorAll('[data-flip]').forEach((button) => {
        button.onclick = () => {
          state[button.dataset.flip] = !state[button.dataset.flip];
          rebase();
        };
      });

      box.onpointerdown = (e) => {
        e.preventDefault();
        box.setPointerCapture(e.pointerId);
        dragging = { handle: e.target.dataset.h || 'move', x: e.clientX, y: e.clientY, rect: { ...state.crop } };
      };
      box.onpointermove = (e) => {
        if (!dragging) return;
        const area = canvas.getBoundingClientRect();
        state.crop = dragCrop(dragging.rect, dragging.handle, (e.clientX - dragging.x) / area.width, (e.clientY - dragging.y) / area.height, RATIOS[state.ratio], base.width / base.height);
        placeCrop();
      };
      box.onpointerup = () => { dragging = null; };
      box.onpointercancel = box.onpointerup;

      q('[data-width]').oninput = placeCrop;
      q('[data-reset]').onclick = reset;
      q('[data-save]').onclick = (e) => busy(e.currentTarget, async () => {
        const type = q('[data-format]').value;
        const full = draw(source, { ...orientation(), background: type === 'image/jpeg' ? '#fff' : '' });
        const { sx, sy, sw, sh } = cropPixels();
        const [width, height] = outputSize();
        const out = el('canvas', { width, height });
        const context = out.getContext('2d', { willReadFrequently: true });
        context.imageSmoothingQuality = 'high';
        context.drawImage(full, sx, sy, sw, sh, 0, 0, width, height);
        adjust(out, settings());
        const blob = await toBlob(out, type);
        const name = outputName(file, 'edited', type);
        save(blob, name);
        log('EDIT', name, `${width} × ${height} · ${state.preset} · ${formatBytes(blob.size)}`);
        toast('Photo saved');
      });
      if (!webpSupported) q('option[value="image/webp"]').disabled = true;

      return async (files) => {
        try {
          const next = await decode(files[0]);
          source?.close?.();
          source = next;
          file = files[0];
          q('[data-format]').value = keepType(file);
          q('[data-panel]').hidden = false;
          reset();
        } catch (error) {
          toast(error.message, true);
        }
      };
    },
  });
})();
