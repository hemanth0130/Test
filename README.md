# ImageToolkit Pro

Minimal, private image tools that run entirely in your browser. No uploads, no build step, no dependencies.

![Home screen and photo editor](docs/screenshot.png)

## Tools

| Tool | What it does |
| --- | --- |
| Images to PDF | Reorder, rotate, page size, margins, grayscale, share |
| Compress & convert | Batch, "keep under N KB", resize, JPG / PNG / WebP, before/after slider, ZIP |
| Photo editor | Crop with ratios, rotate, flip, filters, adjustments, resize |
| Watermark | Text watermark, corner or tiled, single or batch |
| Collage & stitch | Grid, vertical or horizontal with spacing and background |
| Split image | Rows × columns tiles as a ZIP |
| Colour picker | Pick colours, extract a palette, copy as CSS |
| Info & privacy | Dimensions, SHA-256, camera and GPS data, remove metadata, Base64 |

Also: Auto / Light / Dark / AMOLED themes, accent colours, smooth transitions, history, drag and drop, paste, and an installable app that works offline.

## Run

Open `index.html`, or serve the folder and visit http://localhost:8000:

```bash
npm start
```

Installing, offline mode and SHA-256 need HTTPS or localhost.

## Publish free with GitHub Pages

Settings → Pages → Deploy from a branch → `main` / `(root)`.

## Test

```bash
npm test
```

## Project layout

```
index.html           page shell
styles/main.css      themes, layout, transitions
scripts/core.js      image, PDF, ZIP and EXIF logic (tested)
scripts/app.js       navigation, history, appearance
scripts/tools/       one file per tool
sw.js                offline support
tests/               unit tests
```

## Credits

The choice of tools was inspired by [ImageToolbox](https://github.com/T8RIN/ImageToolbox) by T8RIN, an Apache-2.0 Android app. This project is an independent web implementation and contains no code from it.
