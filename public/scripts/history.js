'use strict';
(() => {
  const { $, el, toast, readHistory, clearHistory } = window.App;
  const { formatBytes } = window.Core;

  function render() {
    const items = readHistory();
    $('#stat-count').textContent = items.length;
    $('#stat-saved').textContent = formatBytes(items.reduce((sum, i) => sum + (Number(i.saved) || 0), 0));
    $('#history-empty').hidden = items.length > 0;
    $('#history-clear').disabled = !items.length;
    // textContent (not innerHTML), so file names can never inject markup
    $('#history-list').replaceChildren(...items.map((item) => el('li', { className: 'item' },
      el('div', { className: 'info' },
        el('p', { className: 'name', textContent: item.filename }),
        el('p', { className: 'meta', textContent: item.details }),
        el('p', { className: 'meta', textContent: `${item.actionType} · ${new Date(item.timestamp).toLocaleString()}` })))));
  }

  $('#history-clear').onclick = () => {
    if (!window.confirm('Clear all activity history?')) return;
    clearHistory();
    render();
    toast('History cleared');
  };
  window.addEventListener('pageshow', render);
})();
