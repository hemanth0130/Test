// Runs before first paint so the saved theme and accent never flash.
(() => {
  try {
    document.documentElement.dataset.theme = localStorage.getItem('theme') || 'auto';
    const accent = localStorage.getItem('accent');
    if (/^#[0-9a-f]{6}$/i.test(accent)) document.documentElement.style.setProperty('--accent', accent);
  } catch { /* storage blocked: defaults apply */ }
})();
