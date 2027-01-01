// Sends visitors of the old GitHub Pages address to the new one.
// NEW_SITE stays empty until the Cloudflare site is live, e.g. 'https://imagetoolkit.NAME.workers.dev/'.
(() => {
  'use strict';
  const NEW_SITE = '';

  const script = document.currentScript;
  const stub = 'stub' in script.dataset; // the old address's own index.html
  const site = new URL('../', script.src); // the folder that holds the pages
  const { hostname, pathname, hash } = window.location;

  // Links from the old single-page site, e.g. /#pdf
  const OLD = { '#pdf': 'image-to-pdf/', '#compress': 'compress-image/', '#history': 'history/' };
  const page = stub ? OLD[hash] || '' : pathname.slice(site.pathname.length).replace(/index\.html$/, '');

  let settled = false;
  const stay = () => {
    if (settled) return;
    settled = true;
    if (stub) window.location.replace(new URL(page, site));
  };

  if (!NEW_SITE || !hostname.endsWith('.github.io')) {
    stay();
    return;
  }
  // Move only once the new site really answers, so nobody lands on a dead address.
  const probe = new Image();
  probe.onload = () => {
    if (settled) return;
    settled = true;
    window.location.replace(new URL(page, NEW_SITE));
  };
  probe.onerror = stay;
  setTimeout(stay, 5000);
  probe.src = new URL(`icons/icon-192.png?check=${Date.now()}`, NEW_SITE);
})();
