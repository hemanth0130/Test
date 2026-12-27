// Runs before first paint so the saved theme never flashes.
(() => {
  let theme = 'auto';
  try { theme = localStorage.getItem('theme') || 'auto'; } catch { /* storage blocked */ }
  document.documentElement.dataset.theme = theme;
})();
