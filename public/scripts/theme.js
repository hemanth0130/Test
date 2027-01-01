// Runs before first paint so the saved theme and accent never flash.
(() => {
  try {
    const theme = localStorage.getItem('ui-theme');
    if (/^(dark|amoled|light|auto)$/.test(theme)) document.documentElement.dataset.theme = theme;
    const accent = localStorage.getItem('ui-accent');
    if (/^#[0-9a-f]{6}$/i.test(accent)) document.documentElement.style.setProperty('--brand', accent);
  } catch { /* storage blocked: the default look applies */ }
})();
