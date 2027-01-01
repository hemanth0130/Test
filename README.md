# ImageToolkit

Free image tools that run in your browser. Your photos stay on your device.

![Home page, Image to PDF and Compress image on a phone](docs/screenshot.png)

## Tools

| Tool | What it does |
| --- | --- |
| Image to PDF | Up to 50 photos into one PDF: reorder, rotate, page size, orientation, margins, quality, grayscale, share |
| Compress image | Up to 50 photos: JPG, JPEG, PNG or WebP, quality or a KB limit, resize, before/after, ZIP |

One photo is worked on at a time, so large batches fit in a phone's memory. A bad file is skipped and listed with the reason. More tools come in later phases and appear on the home page once they work.

Also: Dark, AMOLED, Light and Auto themes, accent colours, history, drag and drop, paste and offline use.

## Run

```bash
npm start
```

Then visit http://localhost:8000. The site is the `public/` folder, with no build step.

## Publish

**Cloudflare (the new home).** In the dashboard: Workers & Pages → Import a repository → this one. The project name must be `imagetoolkit` (see `wrangler.jsonc`). Turn on preview builds to get a test link for each branch.

**GitHub Pages (the old address).** Keeps working from `main` and opens `public/`. Once the Cloudflare address is live, put it in `NEW_SITE` in `public/scripts/moved.js`: old visitors are then sent there, but only when it answers.

## Test

```bash
npm test                                   # logic and file checks
npm install --no-save playwright@1.63.0    # once, for the browser tests
npx playwright install chromium
npm run test:browser
```

The browser tests cover every page and run 50-photo batches against a simulated iPhone memory limit. `BROWSER=webkit` (Safari's engine) or `BROWSER=firefox` picks another browser. GitHub Actions runs all three on every push.

## Project layout

```
public/              the website
  index.html         home page and search
  image-to-pdf/      one folder per tool
  compress-image/
  history/
  scripts/           core.js (logic), images.js (photo memory), one file per page
  styles/main.css    themes and layout
  sw.js              offline support
  _headers           security headers on Cloudflare
index.html, sw.js    keep the old GitHub Pages address working
wrangler.jsonc       Cloudflare settings
tests/               unit tests, browser tests in tests/browser/
```

## Credits

The choice of tools was inspired by [ImageToolbox](https://github.com/T8RIN/ImageToolbox) by T8RIN, an Apache-2.0 Android app. This project is an independent web implementation and contains no code from it.
