/* ============================================================
   PIXEL LAB — spatial.js
   Category C: neighbourhood filtering (average, gaussian,
   salt & pepper noise, median).
   ============================================================ */
(function () {
  'use strict';
  const U = PL.util;
  PL.filters = PL.filters || {};

  /* 10. Average (box) filter */
  PL.filters.average = function (src, p) {
    const k = Number(p.kernel) | 0;
    const kernel = new Float32Array(k);
    for (let i = 0; i < k; i++) kernel[i] = 1 / k;
    const out = U.convolve1D(src, kernel);
    return {
      out: out,
      note: '<b>' + k + '×' + k + '</b> box kernel (' + (k * k) + ' neighbours, all weighted 1/' + (k * k) + '). ' +
        'The kernel is separable, so it is applied as two 1D passes. Larger kernels blur more.'
    };
  };

  /* 11. Gaussian filter */
  PL.filters.gaussian = function (src, p) {
    let k = Number(p.kernel) | 0;
    if (k % 2 === 0) k += 1;
    const sigma = Math.max(0.1, Number(p.sigma));
    const r = (k - 1) >> 1;
    const kernel = new Float32Array(k);
    let sum = 0;
    for (let i = -r; i <= r; i++) {
      const v = Math.exp(-(i * i) / (2 * sigma * sigma));
      kernel[i + r] = v; sum += v;
    }
    for (let i = 0; i < k; i++) kernel[i] /= sum;
    const out = U.convolve1D(src, kernel);
    return {
      out: out,
      note: 'Kernel <b>' + k + '×' + k + '</b>, σ = <b>' + sigma.toFixed(2) + '</b>. ' +
        'Weights follow the Gaussian curve, so the centre pixel dominates and neighbours fade smoothly.'
    };
  };

  /* 12. Salt & pepper noise */
  PL.filters.saltpepper = function (src, p) {
    const density = Math.min(0.9, Math.max(0, Number(p.density) / 100));
    const seed = (Number(p.seed) || 1) >>> 0;
    const rand = U.rng(seed);
    const out = U.clone(src);
    const d = out.data;
    const pixels = src.width * src.height;
    const count = Math.round(pixels * density);
    for (let n = 0; n < count; n++) {
      const idx = Math.floor(rand() * pixels) * 4;
      const v = rand() < 0.5 ? 0 : 255;
      d[idx] = v; d[idx + 1] = v; d[idx + 2] = v;
    }
    return {
      out: out,
      note: '<b>' + (density * 100).toFixed(1) + '%</b> of pixels (' + count + ') replaced by pure black or white. ' +
        'Sample seed <b>' + seed + '</b> — press “New sample” for a different random draw.'
    };
  };

  /* 13. Median filter — sliding-histogram (Huang) implementation, O(k) per pixel.
     Border pixels are replicated (like cv2.BORDER_REPLICATE) so the window is
     always exactly k x k samples. */
  function medianChannel(src, k, ch) {
    const w = src.width, h = src.height, d = src.data;
    const r = (k - 1) >> 1;
    const target = ((k * k) >> 1) + 1;
    const out = new Uint8ClampedArray(w * h);
    const hist = new Uint32Array(256);
    const rows = new Int32Array(k);
    const clamp = (v, max) => (v < 0 ? 0 : v > max ? max : v);

    for (let y = 0; y < h; y++) {
      for (let i = 0; i < k; i++) rows[i] = clamp(y - r + i, h - 1) * w;

      // build the histogram of the first window (x = 0), replicating the border
      hist.fill(0);
      for (let i = 0; i < k; i++) {
        const row = rows[i];
        for (let dx = -r; dx <= r; dx++) hist[d[(row + clamp(dx, w - 1)) * 4 + ch]]++;
      }
      let below = 0, m = 0;
      while (below + hist[m] < target) { below += hist[m]; m++; }
      out[y * w] = m;

      for (let x = 1; x < w; x++) {
        const xl = clamp(x - r - 1, w - 1);
        const xr = clamp(x + r, w - 1);
        for (let i = 0; i < k; i++) {
          const row = rows[i];
          const vOut = d[(row + xl) * 4 + ch];
          const vIn = d[(row + xr) * 4 + ch];
          hist[vOut]--; hist[vIn]++;
          if (vOut < m) below--;
          if (vIn < m) below++;
        }
        while (below >= target) { m--; below -= hist[m]; }
        while (below + hist[m] < target) { below += hist[m]; m++; }
        out[y * w + x] = m;
      }
    }
    return out;
  }

  PL.filters.median = function (src, p) {
    const k = Number(p.kernel) | 0;
    const w = src.width, h = src.height;
    const out = new ImageData(w, h);
    const d = out.data;
    const chans = [medianChannel(src, k, 0), medianChannel(src, k, 1), medianChannel(src, k, 2)];
    for (let px = 0; px < w * h; px++) {
      const i = px * 4;
      d[i] = chans[0][px]; d[i + 1] = chans[1][px]; d[i + 2] = chans[2][px]; d[i + 3] = 255;
    }
    return {
      out: out,
      note: '<b>' + k + '×' + k + '</b> median (' + (k * k) + ' neighbours per channel). ' +
        'The median rejects isolated extremes, so salt & pepper noise disappears while edges stay sharp.'
    };
  };
})();
