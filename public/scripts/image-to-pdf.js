'use strict';
(() => {
  const { $, el, toast, save, log, onFiles } = window.App;
  const { formatBytes, safeName, pdfParts } = window.Core;
  const { queue, open, encode, thumbnail, reason } = window.Images;
  const MAX_PHOTOS = 50;

  let pages = []; // { file, rotation, ready, url, node }
  let skipped = []; // { file, reason }
  let selected = null;
  let job = null; // set while a PDF is being made: { cancelled }
  let output = null; // the finished PDF: { blob, count, gray }

  const picked = (name) => document.querySelector(`input[name="${name}"]:checked`).value;
  const settings = () => ({
    size: picked('size'),
    orientation: picked('orientation'),
    margin: picked('margin'),
    quality: $('#quality').value / 100,
    gray: $('#gray').checked,
  });
  const fileName = () => `${safeName($('#name').value, 'ImageToolkit_PDF')}.pdf`;
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  const addTile = el('li', {}, el('label', { className: 'add-tile' },
    el('input', { type: 'file', accept: 'image/*', multiple: true, className: 'sr-only' }),
    '＋ Photos'));

  function forget(page) {
    if (page.url) URL.revokeObjectURL(page.url);
    page.url = '';
    pages = pages.filter((p) => p !== page);
    if (selected === page) selected = null;
  }

  // Any change makes a finished PDF out of date.
  function changed() {
    output = null;
    $('#result').hidden = true;
    render();
  }

  // Checks the file and makes its small preview, one photo at a time.
  function load(page) {
    queue(async () => {
      if (!pages.includes(page)) return; // removed while waiting
      const photo = await open(page.file);
      let blob;
      try {
        blob = await thumbnail(photo);
      } finally {
        photo.free();
      }
      if (pages.includes(page)) page.url = URL.createObjectURL(blob);
    }).then(() => {
      page.ready = true;
    }, (error) => {
      if (!pages.includes(page)) return;
      forget(page);
      skipped.push({ file: page.file, reason: reason(error) });
    }).finally(render);
  }

  function add(files) {
    if (job) {
      toast('Please wait for the PDF, or cancel it first', true);
      return;
    }
    const room = MAX_PHOTOS - pages.length;
    if (files.length > room) toast(`A PDF holds up to ${MAX_PHOTOS} photos. ${files.length - room} not added.`, true);
    for (const file of files.slice(0, room)) {
      const page = { file, rotation: 0, ready: false, url: '', node: null };
      pages.push(page);
      load(page);
    }
    changed();
  }

  function tile(page, index) {
    if (!page.node) {
      const button = el('button', { type: 'button', className: 'page' }, el('img', { alt: '' }), el('span', { className: 'num' }));
      button.onclick = () => {
        selected = selected === page ? null : page;
        render();
      };
      page.node = el('li', {}, button);
    }
    const button = page.node.firstChild;
    const img = button.querySelector('img');
    if (page.url && img.getAttribute('src') !== page.url) img.src = page.url;
    img.className = `turn-${page.rotation}`;
    button.querySelector('.num').textContent = index + 1;
    button.setAttribute('aria-label', `Page ${index + 1}: ${page.file.name}`);
    button.setAttribute('aria-pressed', String(page === selected));
    return page.node;
  }

  function renderSkipped() {
    $('#skipped').replaceChildren(...skipped.map((item) => {
      const drop = () => { skipped = skipped.filter((s) => s !== item); };
      return el('li', { className: 'item' },
        el('div', { className: 'info' },
          el('p', { className: 'name', textContent: item.file.name }),
          el('p', { className: 'meta bad', textContent: item.reason })),
        el('div', { className: 'tools' },
          el('button', { type: 'button', textContent: 'Retry', onclick: () => { if (!job) { drop(); add([item.file]); } } }),
          el('button', { type: 'button', textContent: 'Dismiss', onclick: () => { drop(); render(); } })));
    }));
  }

  function render() {
    const waiting = pages.filter((p) => !p.ready).length;
    $('#drop').hidden = pages.length > 0;
    $('#panel').hidden = !pages.length;
    addTile.hidden = pages.length >= MAX_PHOTOS;
    $('#pages').replaceChildren(...pages.map(tile), addTile);
    const i = pages.indexOf(selected);
    $('#earlier').disabled = i <= 0;
    $('#later').disabled = i < 0 || i === pages.length - 1;
    $('#rotate').disabled = i < 0;
    $('#remove').disabled = i < 0;
    $('#orientation').disabled = picked('size') === 'fit';
    $('#create').disabled = !pages.length || waiting > 0;
    $('#create').textContent = `Create PDF · ${plural(pages.length, 'page')}`;
    if (!job) progress(waiting ? (pages.length - waiting) / pages.length : null, `Reading photos… ${pages.length - waiting} of ${pages.length}`);
    renderSkipped();
  }

  // The bar and its Cancel button take the place of the Create button. done: 0 to 1, or null.
  function progress(done, text) {
    $('#create').hidden = done !== null;
    $('#progress').hidden = done === null;
    if (done === null) return;
    $('#bar').value = done;
    $('#progress-text').textContent = text;
  }

  function lock(on) {
    $('#controls').disabled = on;
    $('#clear').disabled = on;
  }

  function showResult(failed) {
    $('#result').hidden = false;
    $('#result-text').textContent = output
      ? `Ready: ${plural(output.count, 'page')} · ${formatBytes(output.blob.size)}`
      : 'No PDF was made.';
    $('#result-actions').hidden = !output;
    $('#failed').replaceChildren(...failed.map(({ page, reason: why }) => el('li', { className: 'bad', textContent: `${page.file.name}: ${why}` })));
    $('#retry').hidden = !failed.length;
  }

  async function create() {
    const run = { cancelled: false };
    job = run;
    output = null;
    $('#result').hidden = true;
    lock(true);
    const options = settings();
    const list = [...pages];
    const images = [];
    const failed = [];
    for (const [i, page] of list.entries()) {
      progress(i / list.length, `Photo ${i + 1} of ${list.length}`);
      try {
        images.push(await queue(async () => {
          if (run.cancelled) return null;
          const photo = await open(page.file);
          try {
            const { blob, width, height } = await encode(photo, { rotation: page.rotation, quality: options.quality, gray: options.gray, background: '#fff' });
            return { jpeg: blob, width, height };
          } finally {
            photo.free();
          }
        }));
      } catch (error) {
        failed.push({ page, reason: reason(error) });
      }
      if (run.cancelled) break;
    }
    job = null;
    lock(false);
    render();
    if (run.cancelled) {
      toast('Cancelled. Your photos are still here.');
      return;
    }
    const done = images.filter(Boolean);
    if (done.length) {
      try {
        output = { blob: new Blob(pdfParts(done, options), { type: 'application/pdf' }), count: done.length, gray: options.gray };
      } catch {
        toast("Couldn't put the PDF together. Try fewer photos.", true);
        return;
      }
    }
    showResult(failed);
  }

  const record = () => log('PDF', fileName(), `${plural(output.count, 'photo')} · ${output.gray ? 'Grayscale' : 'Color'} · ${formatBytes(output.blob.size)}`);

  $('#create').onclick = create;
  $('#retry').onclick = create;
  $('#cancel').onclick = () => {
    if (job) {
      job.cancelled = true;
      return;
    }
    // Still reading: drop the photos that have not been read yet.
    pages.filter((p) => !p.ready).forEach(forget);
    changed();
    toast('Cancelled');
  };
  $('#download').onclick = () => {
    save(output.blob, fileName());
    record();
    toast('PDF downloaded');
  };
  $('#share').onclick = async () => {
    try {
      const file = new File([output.blob], fileName(), { type: 'application/pdf' });
      await navigator.share({ files: [file], title: file.name });
      record();
    } catch (error) {
      if (error.name !== 'AbortError') toast("Couldn't share. Use Download instead.", true);
    }
  };
  $('#share').hidden = !navigator.canShare?.({ files: [new File([''], 'a.pdf', { type: 'application/pdf' })] });

  $('#earlier').onclick = () => move(-1);
  $('#later').onclick = () => move(1);
  function move(step) {
    const i = pages.indexOf(selected);
    const j = i + step;
    if (i < 0 || j < 0 || j >= pages.length) return;
    [pages[i], pages[j]] = [pages[j], pages[i]];
    changed();
  }
  $('#rotate').onclick = () => {
    selected.rotation = (selected.rotation + 90) % 360;
    changed();
  };
  $('#remove').onclick = () => {
    const i = pages.indexOf(selected);
    forget(selected);
    selected = pages[Math.min(i, pages.length - 1)] || null;
    changed();
  };
  $('#clear').onclick = () => {
    [...pages].forEach(forget);
    skipped = [];
    changed();
  };

  document.querySelectorAll('input[name="size"], input[name="orientation"], input[name="margin"], #quality, #gray')
    .forEach((input) => input.addEventListener('change', changed));
  $('#quality').addEventListener('input', () => { $('#quality-value').textContent = `${$('#quality').value}%`; });

  $('#quality-value').textContent = `${$('#quality').value}%`;
  onFiles(add);
  render();
})();
