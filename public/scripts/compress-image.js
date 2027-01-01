'use strict';
(() => {
  const { $, el, toast, save, log, onFiles } = window.App;
  const { formatBytes, safeName, uniqueName, fitDimensions, fitToSize, zipParts, crc32 } = window.Core;
  const { Problem, queue, open, draw, release, toBlob, encode, thumbnail, reason } = window.Images;
  const MAX_PHOTOS = 50;
  const TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

  let jobs = []; // { file, status, result, error, thumb, node }
  let version = 0; // goes up when settings change, so late results are thrown away
  let running = false;

  const picked = (name) => document.querySelector(`input[name="${name}"]:checked`).value;

  function settings() {
    const ext = picked('format');
    const type = TYPES[ext];
    const kb = Number($('#target').value);
    return {
      ext,
      type,
      maxSide: Number($('#side').value),
      quality: $('#quality').value / 100,
      targetBytes: type !== 'image/png' && kb > 0 ? kb * 1024 : 0,
    };
  }

  async function compress(file, { ext, type, maxSide, quality, targetBytes }, wantThumb) {
    const photo = await open(file);
    try {
      const thumb = wantThumb ? await thumbnail(photo) : null;
      const background = type === 'image/jpeg' ? '#fff' : '';
      let canvas = null;
      let drawnScale = 0;
      const encodeAt = (amount, scale = 1) => {
        if (drawnScale !== scale) {
          if (canvas) release(canvas);
          canvas = draw(photo, { maxSide, scale, background });
          drawnScale = scale;
        }
        return toBlob(canvas, type, amount);
      };
      let blob;
      let met = true;
      try {
        if (targetBytes) ({ blob, met } = await fitToSize(encodeAt, targetBytes));
        else blob = await encodeAt(quality);
      } finally {
        if (canvas) release(canvas);
      }
      if (blob.type !== type) throw new Problem('This browser cannot save that format. Choose JPG.');

      const [w, h] = fitDimensions(photo.width, photo.height, maxSide);
      const name = safeName(file.name.replace(/\.[^.]+$/, ''), 'image');
      // Keep the original when re-encoding would only make it bigger.
      if (photo.type === type && w === photo.width && h === photo.height && blob.size >= file.size && (!targetBytes || file.size <= targetBytes)) {
        return { thumb, blob: file, met: true, kept: true, name: `${name}.${ext}` };
      }
      return { thumb, blob, met, kept: false, name: `${name}-compressed.${ext}` };
    } finally {
      photo.free();
    }
  }

  // Works through the waiting photos, one at a time.
  async function work() {
    if (running) return;
    running = true;
    let job;
    while ((job = jobs.find((j) => j.status === 'waiting'))) {
      const current = job;
      const at = version;
      const options = settings();
      current.status = 'working';
      update();
      let result = null;
      let error = '';
      try {
        result = await queue(() => compress(current.file, options, !current.thumb));
      } catch (e) {
        error = reason(e);
      }
      if (!jobs.includes(current)) continue; // removed meanwhile
      if (result?.thumb) current.thumb = URL.createObjectURL(result.thumb);
      if (current.status === 'stopped') continue; // cancelled
      if (at !== version) {
        current.status = 'waiting'; // settings changed: do it again
        continue;
      }
      Object.assign(current, result ? { status: 'done', result } : { status: 'failed', error });
      update();
    }
    running = false;
    update();
  }

  function retry(job) {
    Object.assign(job, { status: 'waiting', result: null, error: '' });
    update();
    work();
  }

  function redo() {
    version++;
    jobs.forEach((job) => Object.assign(job, { status: 'waiting', result: null, error: '' }));
    update();
    work();
  }

  function forget(job) {
    if (job.thumb) URL.revokeObjectURL(job.thumb);
    jobs = jobs.filter((j) => j !== job);
  }

  function logResults(list) {
    const before = list.reduce((sum, j) => sum + j.file.size, 0);
    const after = list.reduce((sum, j) => sum + j.result.blob.size, 0);
    const title = list.length > 1 ? `${list.length} images` : list[0].result.name;
    log('COMPRESS', title, `${formatBytes(before)} → ${formatBytes(after)}`, Math.max(0, before - after));
  }

  // ---- Before and after ----
  const slide = (percent) => { $('#before').style.clipPath = `inset(0 ${100 - percent}% 0 0)`; };

  async function preview(blob) {
    const photo = await open(blob);
    try {
      return URL.createObjectURL((await encode(photo, { maxSide: 1600, background: '#fff', quality: 0.95 })).blob);
    } finally {
      photo.free();
    }
  }

  async function compare(job) {
    try {
      const [before, after] = await queue(async () => [await preview(job.file), await preview(job.result.blob)]);
      $('#before').src = before;
      $('#after').src = after;
      $('#slide').value = 50;
      slide(50);
      $('#compare').showModal();
    } catch (error) {
      toast(reason(error), true);
    }
  }

  $('#compare').addEventListener('close', () => {
    ['#before', '#after'].forEach((selector) => {
      const img = $(selector);
      URL.revokeObjectURL(img.src);
      img.removeAttribute('src');
    });
  });
  $('#slide').oninput = (e) => slide(Number(e.target.value));

  // ---- List ----
  const action = (name, text, label, onclick) => {
    const button = el('button', { type: 'button', textContent: text, title: label, onclick });
    button.setAttribute('aria-label', label);
    button.dataset.act = name;
    return button;
  };

  function row(job) {
    if (!job.node) {
      job.node = el('li', { className: 'item' },
        el('img', { alt: '', className: 'thumb' }),
        el('div', { className: 'info' }, el('p', { className: 'name' }), el('p', { className: 'meta' })),
        el('span', { className: 'state' }),
        el('div', { className: 'tools' },
          action('retry', 'Retry', 'Retry', () => retry(job)),
          action('compare', '⇆', 'Compare before and after', () => compare(job)),
          action('download', '⤓', 'Download', () => { save(job.result.blob, job.result.name); logResults([job]); }),
          action('remove', '✕', 'Remove', () => { forget(job); update(); })));
    }
    const { node, result, status } = job;
    const img = node.querySelector('img');
    if (job.thumb && img.getAttribute('src') !== job.thumb) img.src = job.thumb;
    node.dataset.status = status;
    node.querySelector('.name').textContent = result ? `${job.file.name} → .${result.name.split('.').pop()}` : job.file.name;
    const meta = node.querySelector('.meta');
    meta.textContent = formatBytes(job.file.size);
    if (status === 'failed') {
      meta.replaceChildren(el('span', { className: 'bad', textContent: job.error }));
    } else if (result) {
      const change = Math.round((1 - result.blob.size / job.file.size) * 100);
      const label = result.kept ? 'already optimal' : `${change < 0 ? '+' : '−'}${Math.abs(change)}%`;
      meta.replaceChildren(
        `${formatBytes(job.file.size)} → ${formatBytes(result.blob.size)} `,
        el('span', { className: change < 0 ? 'bad' : 'good', textContent: `(${label})` }),
        result.met ? '' : ' · could not reach target',
      );
    }
    node.querySelector('.state').textContent = { waiting: 'Waiting', working: 'Working…', done: 'Done', failed: 'Failed', stopped: 'Stopped' }[status];
    node.querySelector('[data-act="retry"]').hidden = status !== 'failed' && status !== 'stopped';
    node.querySelector('[data-act="compare"]').hidden = status !== 'done';
    node.querySelector('[data-act="download"]').hidden = status !== 'done';
    return node;
  }

  function update() {
    const count = (...states) => jobs.filter((j) => states.includes(j.status)).length;
    const left = count('waiting', 'working');
    const stopped = count('stopped');
    const done = count('done');
    $('#list').replaceChildren(...jobs.map(row));
    $('#progress').hidden = !left;
    $('#bar').value = jobs.length ? (jobs.length - left - stopped) / jobs.length : 0;
    $('#progress-text').textContent = `Photo ${Math.min(jobs.length, jobs.length - left - stopped + 1)} of ${jobs.length}`;
    $('#stopped').hidden = !stopped || left > 0;
    $('#stopped-text').textContent = `Stopped. ${stopped} photo${stopped === 1 ? '' : 's'} not done.`;
    $('#actions').hidden = !jobs.length;
    $('#zip').disabled = !done || left > 0;
  }

  function add(files) {
    const room = MAX_PHOTOS - jobs.length;
    if (files.length > room) toast(`Up to ${MAX_PHOTOS} photos at a time. ${files.length - room} not added.`, true);
    for (const file of files.slice(0, room)) jobs.push({ file, status: 'waiting', result: null, error: '', thumb: '', node: null });
    update();
    work();
  }

  $('#cancel').onclick = () => {
    jobs.forEach((job) => { if (job.status === 'waiting' || job.status === 'working') job.status = 'stopped'; });
    update();
  };
  $('#resume').onclick = () => {
    jobs.forEach((job) => { if (job.status === 'stopped') job.status = 'waiting'; });
    update();
    work();
  };
  $('#zip').onclick = async () => {
    const button = $('#zip');
    button.disabled = true;
    try {
      // A copy, so a settings change while the ZIP is being made cannot empty it half way.
      const done = jobs.filter((j) => j.status === 'done').map(({ file, result }) => ({ file, result }));
      const used = new Set();
      const files = [];
      for (const { result } of done) {
        // Read one at a time, only to get the checksum; the ZIP keeps the original blob.
        const crc = crc32(new Uint8Array(await result.blob.arrayBuffer()));
        files.push({ name: uniqueName(result.name, used), data: result.blob, crc });
      }
      save(new Blob(zipParts(files), { type: 'application/zip' }), 'ImageToolkit_compressed.zip');
      logResults(done);
    } catch {
      toast("Couldn't make the ZIP. Download the photos one by one.", true);
    } finally {
      update();
    }
  };
  $('#clear').onclick = () => {
    [...jobs].forEach(forget);
    update();
  };

  // ---- Settings ----
  function sync() {
    const target = $('#target').value;
    const lossless = picked('format') === 'png';
    document.querySelectorAll('[data-lossy]').forEach((node) => { node.hidden = lossless; });
    $('#quality').disabled = Number(target) > 0;
    $('#quality-value').textContent = `${$('#quality').value}%`;
    document.querySelectorAll('[data-kb]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kb === target)));
  }

  document.querySelectorAll('input[name="format"], #side, #quality, #target').forEach((input) => {
    input.addEventListener('change', () => { sync(); redo(); });
  });
  $('#quality').addEventListener('input', sync);
  document.querySelectorAll('[data-kb]').forEach((button) => {
    button.onclick = () => {
      $('#target').value = button.dataset.kb;
      sync();
      redo();
    };
  });

  const probe = document.createElement('canvas');
  probe.width = 1;
  probe.height = 1;
  if (!probe.toDataURL('image/webp').startsWith('data:image/webp')) {
    $('input[name="format"][value="webp"]').disabled = true;
    $('#webp-note').hidden = false;
  }
  release(probe);

  sync();
  onFiles(add);
  update();
})();
