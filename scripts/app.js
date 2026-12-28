'use strict';
// Shared shell: helpers, tool registry, navigation, history and appearance.
window.App = (() => {
  const { formatBytes, safeName, fitDimensions, adjustPixels } = window.Core;
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];

  const HISTORY_KEY = 'imageToolkitHistory';
  const THEMES = { auto: 'Auto', light: 'Light', dark: 'Dark', amoled: 'AMOLED' };
  const ACCENTS = { '#5b5bd6': 'Indigo', '#0f766e': 'Teal', '#be123c': 'Rose', '#b45309': 'Amber', '#7c3aed': 'Violet', '#0369a1': 'Blue' };
  const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  const tools = [];
  let current = null;

  // ---------- DOM ----------
  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  const drop = (title, hint, multiple) =>
    `<label class="drop"><input type="file" class="sr-only" accept="image/*"${multiple ? ' multiple' : ''}><strong>＋ ${title}</strong><span>${hint}</span></label>`;

  let toastTimer;
  function toast(message, isError = false) {
    const node = $('#toast');
    node.textContent = message;
    node.className = isError ? 'show error' : 'show';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => node.classList.remove('show'), 3000);
  }

  function save(blob, name) {
    const url = URL.createObjectURL(blob);
    const link = el('a', { href: url, download: name });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  async function copy(text, done = 'Copied') {
    try {
      await navigator.clipboard.writeText(text);
      toast(done);
    } catch {
      toast('Copying is not allowed here', true);
    }
  }

  // Disables the button while the task runs and reports failures.
  async function busy(button, task) {
    button.disabled = true;
    try {
      await task();
    } catch (error) {
      if (error.name !== 'AbortError') toast(error.message || 'Something went wrong', true);
    } finally {
      button.disabled = false;
    }
  }

  // At most one run per animation frame, for live previews.
  function frame(task) {
    let queued = false;
    return () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; task(); });
    };
  }

  // ---------- Images ----------
  async function decode(file) {
    try {
      return await createImageBitmap(file); // applies camera (EXIF) rotation
    } catch {
      const url = URL.createObjectURL(file);
      try {
        const image = new Image();
        image.src = url;
        await image.decode();
        return image;
      } catch {
        throw new Error(`Can't read ${file.name}`);
      } finally {
        URL.revokeObjectURL(url);
      }
    }
  }

  const sizeOf = (source) => [source.naturalWidth || source.width, source.naturalHeight || source.height];

  function draw(source, { rotation = 0, flipX = false, flipY = false, maxSide = 0, scale = 1, background = '', readable = false } = {}) {
    const [w, h] = fitDimensions(...sizeOf(source), maxSide, scale);
    const sideways = Math.abs(rotation % 180) === 90;
    const canvas = el('canvas', { width: sideways ? h : w, height: sideways ? w : h });
    const context = canvas.getContext('2d', { willReadFrequently: readable });
    if (background) {
      context.fillStyle = background; // transparent areas would otherwise turn black in JPG
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.imageSmoothingQuality = 'high';
    context.translate(canvas.width / 2, canvas.height / 2);
    context.scale(flipX ? -1 : 1, flipY ? -1 : 1);
    context.rotate((rotation * Math.PI) / 180);
    context.drawImage(source, -w / 2, -h / 2, w, h);
    context.setTransform(1, 0, 0, 1, 0, 0);
    return canvas;
  }

  // The canvas should have been created with readable/willReadFrequently.
  function adjust(canvas, settings) {
    const context = canvas.getContext('2d');
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    adjustPixels(image.data, settings);
    context.putImageData(image, 0, 0);
  }

  const toBlob = (canvas, type = 'image/jpeg', quality = 0.92) => new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not process this image'))), type, quality);
  });

  const webpSupported = el('canvas', { width: 1, height: 1 }).toDataURL('image/webp').startsWith('data:image/webp');
  const keepType = (file) => (file.type === 'image/png' ? 'image/png' : 'image/jpeg'); // PNG keeps transparency
  const outputName = (file, suffix, type) => `${safeName(file.name.replace(/\.[^.]+$/, ''), 'image')}-${suffix}.${EXTENSIONS[type]}`;

  // ---------- History ----------
  function readHistory() {
    try {
      const items = JSON.parse(localStorage.getItem(HISTORY_KEY));
      return Array.isArray(items) ? items.filter(Boolean) : [];
    } catch {
      return [];
    }
  }

  function log(actionType, filename, details, saved = 0) {
    const item = { timestamp: Date.now(), actionType, filename, details, saved };
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify([item, ...readHistory()].slice(0, 30)));
    } catch { /* storage full or blocked: history is optional */ }
  }

  function renderHistory() {
    const items = readHistory();
    $('#stat-count').textContent = items.length;
    $('#stat-saved').textContent = formatBytes(items.reduce((sum, i) => sum + (Number(i.saved) || 0), 0));
    $('#history-empty').hidden = items.length > 0;
    $('#history-clear').disabled = !items.length;
    // textContent (not innerHTML), so file names can never inject markup
    $('#history-list').replaceChildren(...items.map((item) => el('li', { className: 'item' },
      el('div', { className: 'info' },
        el('p', { textContent: item.filename }),
        el('p', { className: 'meta', textContent: item.details }),
        el('p', { className: 'meta', textContent: `${item.actionType} · ${new Date(item.timestamp).toLocaleString()}` })))));
  }

  // ---------- Appearance ----------
  const store = (key, value) => { try { localStorage.setItem(key, value); } catch { /* storage blocked */ } };
  const press = (selector, value) => $$(selector).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === value)));

  function setTheme(theme) {
    const next = theme in THEMES ? theme : 'auto';
    document.documentElement.dataset.theme = next;
    store('theme', next);
    press('#themes button', next);
    $('meta[name="theme-color"]').content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  }

  function setAccent(accent) {
    const next = accent in ACCENTS ? accent : Object.keys(ACCENTS)[0];
    document.documentElement.style.setProperty('--accent', next);
    store('accent', next);
    press('#accents button', next);
  }

  // ---------- Tools and navigation ----------
  // html is static markup written by the tool, never user data.
  function register({ id, title, text, paths, html, setup }) {
    const view = el('section', { id: `view-${id}`, className: 'view', hidden: true });
    view.innerHTML = html;
    $('#views').append(view);
    tools.push({ id, title, accept: setup((selector) => view.querySelector(selector), view) });
    const card = el('a', { className: 'tool', href: `#${id}` });
    card.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg><strong>${title}</strong><span>${text}</span>`;
    card.style.animationDelay = `${tools.length * 35}ms`;
    $('#grid').append(card);
  }

  function route() {
    const id = window.location.hash.slice(1);
    current = tools.find((t) => t.id === id) || null;
    const name = current ? id : id === 'history' ? 'history' : 'home';
    $$('.view').forEach((view) => { view.hidden = view.id !== `view-${name}`; });
    $('#back').hidden = name === 'home';
    $('#title').textContent = current ? current.title : name === 'history' ? 'History' : 'ImageToolkit';
    if (name === 'history') renderHistory();
    window.scrollTo(0, 0);
  }

  function give(list) {
    const files = [...list].filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|heic|avif)$/i.test(f.name));
    if (!files.length) return toast('Please choose image files', true);
    if (!current) {
      window.location.hash = files.length > 1 ? 'pdf' : 'edit';
      route();
    }
    current.accept(files);
  }

  function start() {
    Object.entries(THEMES).forEach(([value, label]) => {
      const button = el('button', { type: 'button', textContent: label, onclick: () => setTheme(value) });
      button.dataset.value = value;
      $('#themes').append(button);
    });
    Object.entries(ACCENTS).forEach(([value, label]) => {
      const button = el('button', { type: 'button', title: label, onclick: () => setAccent(value) });
      button.setAttribute('aria-label', label);
      button.dataset.value = value;
      button.style.background = value;
      $('#accents').append(button);
    });
    $('#appearance').onclick = () => $('#settings').showModal();

    const views = $('#views');
    views.addEventListener('change', (e) => {
      if (e.target.type !== 'file') return;
      give(e.target.files);
      e.target.value = '';
    });
    views.addEventListener('input', (e) => {
      const output = e.target.type === 'range' && e.target.closest('label')?.querySelector('output');
      if (output) output.textContent = `${e.target.value}${e.target.dataset.unit ?? '%'}`;
    });
    window.addEventListener('paste', (e) => { if (e.clipboardData?.files.length) give(e.clipboardData.files); });
    window.addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('dragging'); });
    window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dragging'); });
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      document.body.classList.remove('dragging');
      if (e.dataTransfer.files.length) give(e.dataTransfer.files);
    });

    $('#search').oninput = (e) => {
      const query = e.target.value.trim().toLowerCase();
      const cards = $$('.tool');
      cards.forEach((card) => { card.hidden = !card.textContent.toLowerCase().includes(query); });
      $('#no-tools').hidden = cards.some((card) => !card.hidden);
    };
    $('#history-clear').onclick = () => {
      if (!window.confirm('Clear all activity history?')) return;
      try { localStorage.removeItem(HISTORY_KEY); } catch { /* storage blocked */ }
      renderHistory();
      toast('History cleared');
    };

    let accent = '';
    try { accent = localStorage.getItem('accent') || ''; } catch { /* storage blocked */ }
    setTheme(document.documentElement.dataset.theme);
    setAccent(accent);
    window.addEventListener('hashchange', route);
    route();
    if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }

  // Deferred scripts (all tools) have run by the time this fires.
  document.addEventListener('DOMContentLoaded', start);

  return { register, el, drop, toast, save, copy, busy, frame, decode, sizeOf, draw, adjust, toBlob, keepType, outputName, log, webpSupported };
})();
