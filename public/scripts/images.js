'use strict';
// Photo work that stays inside phone memory limits: one photo at a time,
// and every decoded picture and canvas is freed as soon as it has been used.
window.Images = (() => {
  const { sniffType, fitDimensions } = window.Core;

  // An error whose message is safe to show to people.
  class Problem extends Error {}
  const NO_MEMORY = 'Not enough memory for this photo. Close other tabs and retry.';
  const reason = (error) => (error instanceof Problem ? error.message : "Couldn't process this photo. Please retry.");

  // Runs photo jobs one after another.
  let tail = Promise.resolve();
  function queue(task) {
    const run = tail.then(task);
    tail = run.catch(() => {});
    return run;
  }

  async function typeOf(file) {
    if (!file.size) throw new Problem('This file is empty');
    let head;
    try {
      head = new Uint8Array(await file.slice(0, 64).arrayBuffer());
    } catch {
      throw new Problem("Couldn't read this file. Add it again.");
    }
    const type = sniffType(head);
    if (!type.startsWith('image/')) throw new Problem('This is not a photo');
    return type;
  }

  // Some Safari versions ignore the camera's rotation in createImageBitmap, which would turn
  // iPhone photos sideways. Checked once with a 2×1 picture tagged "turn a quarter".
  const TURNED = '/9j/4QAiRXhpZgAATU0AKgAAAAgAAQESAAMAAAABAAYAAAAAAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/wAALCAABAAIBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AP//Z';
  let turns;
  const bitmapTurns = () => (turns ||= (async () => {
    try {
      const data = Uint8Array.from(atob(TURNED), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([data], { type: 'image/jpeg' }));
      const turned = bitmap.height === 2;
      bitmap.close();
      return turned;
    } catch {
      return false;
    }
  })());

  // The decoded photo, upright. Always call free() when done with it.
  async function open(file) {
    const type = await typeOf(file);
    if (await bitmapTurns()) {
      try {
        const bitmap = await createImageBitmap(file);
        return { type, source: bitmap, width: bitmap.width, height: bitmap.height, free: () => bitmap.close() };
      } catch { /* some formats only decode through <img> */ }
    }
    const url = URL.createObjectURL(file);
    const image = new Image();
    const free = () => {
      image.removeAttribute('src');
      URL.revokeObjectURL(url);
    };
    try {
      image.src = url;
      await image.decode();
    } catch {
      free();
      throw new Problem(type === 'image/heic' || type === 'image/tiff'
        ? `This browser can't open ${type === 'image/heic' ? 'HEIC' : 'TIFF'} photos yet`
        : "Can't open this photo. It may be damaged or too large.");
    }
    return { type, source: image, width: image.naturalWidth || 1, height: image.naturalHeight || 1, free };
  }

  // Frees the canvas memory at once instead of waiting for the browser to collect it.
  function release(canvas) {
    canvas.width = 0;
    canvas.height = 0;
  }

  // A new canvas holding the photo. The caller must release() it.
  function draw(photo, { rotation = 0, maxSide = 0, scale = 1, background = '', gray = false } = {}) {
    const [w, h] = fitDimensions(photo.width, photo.height, maxSide, scale);
    const sideways = rotation % 180 !== 0;
    const canvas = document.createElement('canvas');
    canvas.width = sideways ? h : w;
    canvas.height = sideways ? w : h;
    const context = canvas.getContext('2d');
    if (!context) {
      release(canvas);
      throw new Problem(NO_MEMORY);
    }
    if (background) {
      context.fillStyle = background; // transparent areas would otherwise turn black in JPG
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.imageSmoothingQuality = 'high';
    context.translate(canvas.width / 2, canvas.height / 2);
    context.rotate((rotation * Math.PI) / 180);
    context.drawImage(photo.source, -w / 2, -h / 2, w, h);
    context.setTransform(1, 0, 0, 1, 0, 0);
    if (gray) {
      context.globalCompositeOperation = 'saturation'; // keeps brightness, drops colour
      context.fillStyle = '#000';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.globalCompositeOperation = 'source-over';
    }
    return canvas;
  }

  const toBlob = (canvas, type, quality) => new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Problem(NO_MEMORY))), type, quality);
  });

  // Draws, encodes and releases in one step.
  async function encode(photo, { type = 'image/jpeg', quality = 0.9, ...options } = {}) {
    const canvas = draw(photo, options);
    try {
      const { width, height } = canvas;
      return { blob: await toBlob(canvas, type, quality), width, height };
    } finally {
      release(canvas);
    }
  }

  // A small JPEG for lists, so no full-size picture is ever kept on screen.
  const thumbnail = async (photo) => (await encode(photo, { maxSide: 240, background: '#fff', quality: 0.8 })).blob;

  return { Problem, reason, queue, typeOf, open, draw, release, toBlob, encode, thumbnail };
})();
