// Temporary: why does WebKit sometimes keep dark colours on a page set to light?
const lib = require('./lib.js');

const info = () => ({
  theme: document.documentElement.getAttribute('data-theme'),
  stored: localStorage.getItem('ui-theme'),
  body: getComputedStyle(document.body).backgroundColor,
  html: getComputedStyle(document.documentElement).backgroundColor,
  rootVar: getComputedStyle(document.documentElement).getPropertyValue('--bg'),
  bodyVar: getComputedStyle(document.body).getPropertyValue('--bg'),
  matches: document.documentElement.matches(':root[data-theme="light"]'),
  rules: [...document.styleSheets].map((s) => s.cssRules.length),
  sw: Boolean(navigator.serviceWorker?.controller),
});

(async () => {
  const server = await lib.serve();
  const browser = await lib.launch();
  for (const workers of ['allow', 'block']) {
    let bad = 0;
    for (let round = 0; round < 25; round++) {
      const context = await browser.newContext({ colorScheme: 'light', serviceWorkers: workers });
      const page = await context.newPage();
      await page.goto(server.url);
      await page.click('[data-appearance]');
      await page.click('#themes [data-value="light"]');
      await page.click('#accents [data-value="#2dd4bf"]');
      await page.click('#settings .go');
      for (const route of ['', 'image-to-pdf/', 'compress-image/', 'history/']) {
        await page.goto(server.url + route);
        const first = await page.evaluate(info);
        if (first.body === 'rgb(245, 246, 250)') continue;
        await page.waitForTimeout(1500);
        const later = await page.evaluate(info);
        const poked = await page.evaluate(() => {
          document.documentElement.dataset.theme = 'dark';
          getComputedStyle(document.body).backgroundColor;
          document.documentElement.dataset.theme = 'light';
          return getComputedStyle(document.body).backgroundColor;
        });
        bad++;
        console.log(JSON.stringify({ workers, round, route, first, later, poked }));
      }
      await context.close();
    }
    console.log(`service workers ${workers}: ${bad} wrong pages of 100`);
  }
  await browser.close();
  await server.close();
})();
