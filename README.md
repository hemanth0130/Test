# ImageToolkit Pro

Private image tools that run entirely in your browser. No uploads, no build step, no dependencies.

## Features

- **Images to PDF:** reorder, rotate, A4 / Letter / fit-to-image, orientation, margins, grayscale, exact size preview, share
- **Compressor:** batch processing, JPG / WebP / PNG, resize, "keep under N KB" for exam and job forms, before/after slider, ZIP download
- **Comfort:** drag and drop, paste, history with space saved, Auto / Light / Dark / AMOLED themes
- **Installable app (PWA):** works offline after the first visit

## Run

Open `index.html`, or serve the folder and visit http://localhost:8000:

```bash
python3 -m http.server
```

Installing and offline mode need HTTPS or localhost.

## Publish free with GitHub Pages

Settings → Pages → Deploy from a branch → `main` / `(root)`.

## Test

```bash
node --test
```

## Project layout

```
index.html            page
styles/main.css       themes and layout
scripts/core.js       PDF, ZIP and sizing logic (tested)
scripts/main.js       user interface
scripts/theme.js      applies the saved theme early
sw.js                 offline support
tests/core.test.js    unit tests
```
