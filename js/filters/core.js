/* ============================================================
   PIXEL LAB — core.js
   Shared helpers for every filter: pixel buffers, luminance,
   separable convolution and grayscale morphology primitives.
   ============================================================ */
window.PL = window.PL || {};

(function () {
  'use strict';

  const U = {};

  /** Clamp a number to the 0..255 byte range. */
  U.clamp255 = function (v) { return v < 0 ? 0 : v > 255 ? 255 : v; };

  /** Copy an ImageData so the source is never mutated. */
  U.clone = function (src) {
    return new ImageData(new Uint8ClampedArray(src.data), src.width, src.height);
  };

  /** Luminance (BT.601) of every pixel as a Uint8Array of length w*h. */
  U.luma = function (src) {
    const d = src.data, n = src.width * src.height;
    const g = new Uint8Array(n);
    for (let p = 0, i = 0; p < n; p++, i += 4) {
      g[p] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    }
    return g;
  };

  /** Build a grayscale ImageData from a single-channel byte array. */
  U.grayToImage = function (g, w, h) {
    const out = new ImageData(w, h);
    const d = out.data;
    for (let p = 0, i = 0; p < w * h; p++, i += 4) {
      const v = g[p];
      d[i] = v; d[i + 1] = v; d[i + 2] = v; d[i + 3] = 255;
    }
    return out;
  };

  /** Scale + centre-crop an ImageData to exactly w x h (used by blend/subtract). */
  U.fitTo = function (src, w, h) {
    const s = Math.max(w / src.width, h / src.height);
    const dw = src.width * s, dh = src.height * s;
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    const from = document.createElement('canvas');
    from.width = src.width; from.height = src.height;
    from.getContext('2d').putImageData(src, 0, 0);
    ctx.drawImage(from, (w - dw) / 2, (h - dh) / 2, dw, dh);
    return ctx.getImageData(0, 0, w, h);
  };

  /** Normalised 1D kernel -> Float32Array. */
  U.normalize = function (k) {
    let sum = 0;
    for (let i = 0; i < k.length; i++) sum += k[i];
    const out = new Float32Array(k.length);
    for (let i = 0; i < k.length; i++) out[i] = k[i] / (sum || 1);
    return out;
  };

  /** Separable convolution of the RGB channels with a 1D kernel (edges clamped). */
  U.convolve1D = function (src, kernel) {
    const w = src.width, h = src.height, d = src.data;
    const r = (kernel.length - 1) >> 1;
    const tmp = new Float32Array(w * h * 3);
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        let sr = 0, sg = 0, sb = 0;
        for (let k = -r; k <= r; k++) {
          let xx = x + k;
          if (xx < 0) xx = 0; else if (xx >= w) xx = w - 1;
          const i = (row + xx) * 4, kv = kernel[k + r];
          sr += d[i] * kv; sg += d[i + 1] * kv; sb += d[i + 2] * kv;
        }
        const t = (row + x) * 3;
        tmp[t] = sr; tmp[t + 1] = sg; tmp[t + 2] = sb;
      }
    }
    const out = new ImageData(w, h);
    const o = out.data;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let sr = 0, sg = 0, sb = 0;
        for (let k = -r; k <= r; k++) {
          let yy = y + k;
          if (yy < 0) yy = 0; else if (yy >= h) yy = h - 1;
          const t = (yy * w + x) * 3, kv = kernel[k + r];
          sr += tmp[t] * kv; sg += tmp[t + 1] * kv; sb += tmp[t + 2] * kv;
        }
        const i = (y * w + x) * 4;
        o[i] = sr; o[i + 1] = sg; o[i + 2] = sb; o[i + 3] = 255;
      }
    }
    return out;
  };

  /** Horizontal or vertical rank filter (max/min) over a single channel. */
  function rankPass(g, w, h, r, isMax, horizontal) {
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let v = isMax ? 0 : 255;
        for (let k = -r; k <= r; k++) {
          let xx = x, yy = y;
          if (horizontal) { xx = x + k; if (xx < 0) xx = 0; else if (xx >= w) xx = w - 1; }
          else { yy = y + k; if (yy < 0) yy = 0; else if (yy >= h) yy = h - 1; }
          const s = g[yy * w + xx];
          if (isMax ? s > v : s < v) v = s;
        }
        out[y * w + x] = v;
      }
    }
    return out;
  }

  /**
   * Grayscale morphology.
   * square: separable max/min (horizontal then vertical).
   * cross : union of the horizontal and vertical line elements.
   */
  U.morphology = function (src, size, shape, isMax) {
    const w = src.width, h = src.height;
    const g = U.luma(src);
    const r = (size - 1) >> 1;
    const hPass = rankPass(g, w, h, r, isMax, true);
    if (shape === 'cross') {
      const vPass = rankPass(g, w, h, r, isMax, false);
      const out = new Uint8Array(w * h);
      for (let p = 0; p < out.length; p++) {
        out[p] = isMax ? Math.max(hPass[p], vPass[p]) : Math.min(hPass[p], vPass[p]);
      }
      return out;
    }
    return rankPass(hPass, w, h, r, isMax, false);
  };

  /** 256-bin histogram of one channel of an ImageData. */
  U.histogram = function (src, channel) {
    const d = src.data, bins = new Uint32Array(256);
    if (channel === 'gray') {
      const g = U.luma(src);
      for (let p = 0; p < g.length; p++) bins[g[p]]++;
      return bins;
    }
    const off = channel === 'r' ? 0 : channel === 'g' ? 1 : 2;
    for (let i = off; i < d.length; i += 4) bins[d[i]]++;
    return bins;
  };

  /** Deterministic PRNG so a noise sample can be reproduced from its seed. */
  U.rng = function (seed) {
    let a = seed >>> 0;
    return function () {
      a += 0x6D2B79F5;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  /** Draw an ImageData into a fresh canvas (for download / display). */
  U.toCanvas = function (img) {
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    c.getContext('2d').putImageData(img, 0, 0);
    return c;
  };

  PL.util = U;
})();
