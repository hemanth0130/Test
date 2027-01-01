'use strict';
(() => {
  const { $ } = window.App;

  // Links from the old single-page site, e.g. /#pdf
  const OLD = { '#pdf': 'image-to-pdf/', '#compress': 'compress-image/', '#history': 'history/' };
  if (OLD[window.location.hash]) window.location.replace(OLD[window.location.hash]);

  const search = $('#search');
  function filter() {
    const words = search.value.trim().toLowerCase().split(/\s+/);
    let shown = 0;
    document.querySelectorAll('[data-group]').forEach((group) => {
      let any = false;
      group.querySelectorAll('[data-tool]').forEach((tool) => {
        const text = `${tool.textContent} ${tool.dataset.tool}`.toLowerCase();
        tool.hidden = !words.every((word) => text.includes(word));
        any ||= !tool.hidden;
      });
      group.hidden = !any;
      if (any) shown++;
    });
    $('#no-tools').hidden = shown > 0;
  }
  search.addEventListener('input', filter);
  filter(); // the browser may restore the search text after going back
})();
