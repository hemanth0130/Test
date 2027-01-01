'use strict';
// Shared by every page: small DOM helpers, messages, saving, history, appearance and file input.
window.App = (() => {
  const here = document.currentScript.src;
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];

  const HISTORY_KEY = 'imageToolkitHistory';
  const THEMES = { dark: 'Dark', amoled: 'AMOLED', light: 'Light', auto: 'Auto' };
  const ACCENTS = { '#7c8cff': 'Periwinkle', '#2dd4bf': 'Teal', '#fb7185': 'Rose', '#fbbf24': 'Amber', '#a78bfa': 'Violet', '#38bdf8': 'Blue' };
  let takesFiles = false;

  // ---------- DOM ----------
  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  let toastTimer;
  function toast(message, isError = false) {
    const node = $('#toast');
    if (!node) return;
    node.textContent = message;
    node.className = isError ? 'show error' : 'show';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => node.classList.remove('show'), 4000);
  }

  function save(blob, name) {
    const url = URL.createObjectURL(blob);
    const link = el('a', { href: url, download: name });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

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

  function clearHistory() {
    try {
      localStorage.removeItem(HISTORY_KEY);
    } catch { /* storage blocked */ }
  }

  // ---------- Appearance ----------
  const store = (key, value) => { try { localStorage.setItem(key, value); } catch { /* storage blocked */ } };
  const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
  const press = (selector, value) => $$(selector).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === value)));

  function paintThemeColor() {
    $('meta[name="theme-color"]').content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  }

  function setTheme(theme) {
    document.documentElement.dataset.theme = theme;
    store('ui-theme', theme);
    press('#themes button', theme);
    paintThemeColor();
  }

  function setAccent(accent) {
    document.documentElement.style.setProperty('--brand', accent);
    store('ui-accent', accent);
    press('#accents button', accent);
  }

  function appearance() {
    const opener = $('[data-appearance]');
    if (!opener) return;
    const themes = el('div', { className: 'chips', id: 'themes' });
    const accents = el('div', { className: 'swatches', id: 'accents' });
    const done = el('form', { method: 'dialog' }, el('button', { className: 'go', textContent: 'Done' }));
    const dialog = el('dialog', { id: 'settings' }, el('h2', { textContent: 'Theme' }), themes, el('h2', { textContent: 'Accent' }), accents, done);
    dialog.setAttribute('aria-label', 'Appearance');
    Object.entries(THEMES).forEach(([value, label]) => {
      const button = el('button', { type: 'button', textContent: label, onclick: () => setTheme(value) });
      button.dataset.value = value;
      themes.append(button);
    });
    Object.entries(ACCENTS).forEach(([value, label]) => {
      const button = el('button', { type: 'button', title: label, onclick: () => setAccent(value) });
      button.setAttribute('aria-label', label);
      button.dataset.value = value;
      button.style.background = value;
      accents.append(button);
    });
    document.body.append(dialog);
    opener.onclick = () => {
      press('#themes button', document.documentElement.dataset.theme);
      press('#accents button', read('ui-accent') || Object.keys(ACCENTS)[0]);
      dialog.showModal();
    };
  }

  // ---------- Files ----------
  // Calls handler(files) for picked, dropped and pasted files.
  function onFiles(handler) {
    takesFiles = true;
    document.addEventListener('change', (e) => {
      if (e.target.type !== 'file') return;
      const files = [...e.target.files];
      e.target.value = '';
      if (files.length) handler(files);
    });
    window.addEventListener('paste', (e) => {
      if (e.clipboardData?.files.length) handler([...e.clipboardData.files]);
    });
    window.addEventListener('drop', (e) => {
      if (e.dataTransfer?.files.length) handler([...e.dataTransfer.files]);
    });
  }

  function start() {
    document.body.append(el('div', { id: 'toast', role: 'status' }));
    appearance();
    paintThemeColor();
    // Without this, dropping a file anywhere would leave the page and open the file.
    window.addEventListener('dragover', (e) => {
      e.preventDefault();
      document.body.classList.add('dragging');
    });
    window.addEventListener('dragleave', (e) => {
      if (!e.relatedTarget) document.body.classList.remove('dragging');
    });
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      document.body.classList.remove('dragging');
      if (!takesFiles && e.dataTransfer?.files.length) toast('Open a tool first, then add your photos');
    });
    if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
      navigator.serviceWorker.register(new URL('../sw.js', here)).catch(() => {});
    }
  }

  // Every deferred script has run by the time this fires.
  document.addEventListener('DOMContentLoaded', start);

  return { $, el, toast, save, log, readHistory, clearHistory, onFiles };
})();
