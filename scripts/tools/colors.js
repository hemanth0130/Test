'use strict';
(() => {
  const { register, el, drop, decode, draw, copy, toast } = window.App;
  const { palette, toHex } = window.Core;

  register({
    id: 'colors',
    title: 'Colour picker',
    text: 'Pick colours and build a palette',
    paths: '<path d="M12 3s6 6.4 6 11a6 6 0 0 1-12 0c0-4.6 6-11 6-11z"/>',
    html: `${drop('Choose a photo', 'Tap anywhere on it to read the colour', false)}
      <div data-panel hidden>
        <div class="stage"><canvas class="picker"></canvas></div>
        <div class="card">
          <button type="button" class="picked" data-picked><i></i><span>Tap the image to pick a colour</span></button>
          <div class="row palette" data-palette></div>
          <button type="button" data-css>Copy palette as CSS</button>
        </div>
      </div>`,
    setup(q) {
      const canvas = q('canvas');
      let picked = '';
      let colors = [];

      canvas.onclick = (e) => {
        const x = Math.min(canvas.width - 1, Math.max(0, Math.floor((e.offsetX / canvas.clientWidth) * canvas.width)));
        const y = Math.min(canvas.height - 1, Math.max(0, Math.floor((e.offsetY / canvas.clientHeight) * canvas.height)));
        const data = canvas.getContext('2d').getImageData(x, y, 1, 1).data;
        picked = toHex(data);
        q('[data-picked] i').style.background = picked;
        q('[data-picked] span').textContent = `${picked} · rgb(${data[0]}, ${data[1]}, ${data[2]})`;
      };
      q('[data-picked]').onclick = () => { if (picked) copy(picked, `Copied ${picked}`); };
      q('[data-css]').onclick = () => copy(`:root {\n${colors.map((c, i) => `  --color-${i + 1}: ${c};`).join('\n')}\n}`, 'CSS copied');

      return async (files) => {
        try {
          const source = await decode(files[0]);
          const view = draw(source, { maxSide: 1200, readable: true });
          const small = draw(source, { maxSide: 120, readable: true });
          source.close?.();
          canvas.width = view.width;
          canvas.height = view.height;
          canvas.getContext('2d', { willReadFrequently: true }).drawImage(view, 0, 0);
          colors = palette(small.getContext('2d').getImageData(0, 0, small.width, small.height).data).map(toHex);
          q('[data-palette]').replaceChildren(...colors.map((hex) => {
            const button = el('button', { type: 'button', textContent: hex, onclick: () => copy(hex, `Copied ${hex}`) });
            const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
            button.style.background = hex;
            button.style.color = r * 0.299 + g * 0.587 + b * 0.114 > 150 ? '#000' : '#fff';
            return button;
          }));
          q('[data-panel]').hidden = false;
        } catch (error) {
          toast(error.message, true);
        }
      };
    },
  });
})();
