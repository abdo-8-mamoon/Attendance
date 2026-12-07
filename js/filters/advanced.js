/* ============================================================
   PIXEL LAB — advanced.js
   Category E: Otsu thresholding and Floyd–Steinberg dithering.
   ============================================================ */
(function () {
  'use strict';
  const U = PL.util;
  PL.filters = PL.filters || {};

  /* 18. Otsu thresholding */
  PL.filters.otsu = function (src, p) {
    const w = src.width, h = src.height;
    const g = U.luma(src);
    const hist = new Float64Array(256);
    for (let i = 0; i < g.length; i++) hist[g[i]]++;

    const total = g.length;
    let sumAll = 0;
    for (let t = 0; t < 256; t++) sumAll += t * hist[t];

    let sumB = 0, wB = 0, best = -1, threshold = 0;
    for (let t = 0; t < 256; t++) {
      wB += hist[t];
      if (wB === 0) continue;
      const wF = total - wB;
      if (wF === 0) break;
      sumB += t * hist[t];
      const mB = sumB / wB;
      const mF = (sumAll - sumB) / wF;
      const between = wB * wF * (mB - mF) * (mB - mF);
      if (between > best) { best = between; threshold = t; }
    }

    const invert = !!p.invert;
    const out = new ImageData(w, h);
    const d = out.data;
    let fg = 0;
    for (let i = 0, px = 0; px < g.length; px++, i += 4) {
      let v = g[px] > threshold ? 255 : 0;
      if (v) fg++;
      if (invert) v = 255 - v;
      d[i] = v; d[i + 1] = v; d[i + 2] = v; d[i + 3] = 255;
    }
    const pct = ((fg / g.length) * 100).toFixed(1);
    return {
      out: out,
      note: 'Otsu threshold = <b>' + threshold + '</b> (chosen automatically: it maximises the variance between the two classes). ' +
        pct + '% of pixels are brighter than the threshold' + (invert ? ' and are shown black.' : ' and are shown white.')
    };
  };

  /* 19. Floyd–Steinberg error-diffusion dithering */
  PL.filters.dither = function (src, p) {
    const w = src.width, h = src.height;
    const g = U.luma(src);
    const buf = new Float32Array(g.length);
    for (let i = 0; i < g.length; i++) buf[i] = g[i];

    const serpentine = !!p.serpentine;
    for (let y = 0; y < h; y++) {
      const reverse = serpentine && (y & 1) === 1;
      const start = reverse ? w - 1 : 0;
      const end = reverse ? -1 : w;
      const step = reverse ? -1 : 1;
      for (let x = start; x !== end; x += step) {
        const idx = y * w + x;
        const oldValue = buf[idx];
        const newValue = oldValue < 128 ? 0 : 255;
        buf[idx] = newValue;
        const err = oldValue - newValue;
        const xNext = x + step;
        if (xNext >= 0 && xNext < w) buf[idx + step] += (err * 7) / 16;
        if (y + 1 < h) {
          if (x - step >= 0 && x - step < w) buf[idx + w - step] += (err * 3) / 16;
          buf[idx + w] += (err * 5) / 16;
          if (x + step >= 0 && x + step < w) buf[idx + w + step] += (err * 1) / 16;
        }
      }
    }

    const out = new ImageData(w, h);
    const d = out.data;
    for (let px = 0, i = 0; px < buf.length; px++, i += 4) {
      const v = buf[px] >= 128 ? 255 : 0;
      d[i] = v; d[i + 1] = v; d[i + 2] = v; d[i + 3] = 255;
    }
    return {
      out: out,
      note: 'Each pixel keeps only 1 bit (black or white). The rounding error is pushed to the not-yet-visited neighbours ' +
        'with weights <b>7/16, 3/16, 5/16, 1/16</b>, so the eye still perceives the original tones. ' +
        (serpentine ? 'Serpentine scan: every other row is processed right-to-left to break up directional artefacts.' : 'Classic left-to-right scan.')
    };
  };
})();
