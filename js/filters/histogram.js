/* ============================================================
   PIXEL LAB — histogram.js
   Category B: histogram based operations.
   ============================================================ */
(function () {
  'use strict';
  const U = PL.util;
  PL.filters = PL.filters || {};

  /* 6. Histogram (analysis only — the image is not modified) */
  PL.filters.histogram = function (src) {
    const charts = [
      { title: 'Red channel', color: '#f87171', bins: U.histogram(src, 'r') },
      { title: 'Green channel', color: '#4ade80', bins: U.histogram(src, 'g') },
      { title: 'Blue channel', color: '#60a5fa', bins: U.histogram(src, 'b') },
      { title: 'Grayscale (luminance)', color: '#cbd5e1', bins: U.histogram(src, 'gray') }
    ];
    const gray = charts[3].bins;
    let lo = 0, hi = 255;
    for (let i = 0; i < 256; i++) { if (gray[i]) { lo = i; break; } }
    for (let i = 255; i >= 0; i--) { if (gray[i]) { hi = i; break; } }
    return {
      out: null,
      charts: charts,
      note: 'Grayscale range in use: <b>' + lo + ' – ' + hi + '</b>. ' +
        'The histogram is a pure measurement: the image itself is left unchanged.'
    };
  };

  /* 7. Image blending with a second image */
  PL.filters.blend = function (src, p, ctx) {
    if (!ctx || !ctx.second) return { error: 'Upload a second image to blend with.' };
    const a = Math.min(1, Math.max(0, Number(p.alpha)));
    const second = U.fitTo(ctx.second, src.width, src.height);
    const out = new ImageData(src.width, src.height);
    const s = src.data, t = second.data, d = out.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = a * s[i] + (1 - a) * t[i];
      d[i + 1] = a * s[i + 1] + (1 - a) * t[i + 1];
      d[i + 2] = a * s[i + 2] + (1 - a) * t[i + 2];
      d[i + 3] = 255;
    }
    return {
      out: out,
      note: '<b>g = ' + a.toFixed(2) + '·f + ' + (1 - a).toFixed(2) + '·h</b>. ' +
        'The second image (' + ctx.second.width + '×' + ctx.second.height + ') was scaled and centre-cropped to ' +
        src.width + '×' + src.height + ' before blending.'
    };
  };

  /* 8. Image subtraction with a second image */
  PL.filters.subtract = function (src, p, ctx) {
    if (!ctx || !ctx.second) return { error: 'Upload a second image to subtract.' };
    const mode = p.mode || 'absolute';
    const second = U.fitTo(ctx.second, src.width, src.height);
    const out = new ImageData(src.width, src.height);
    const s = src.data, t = second.data, d = out.data;
    for (let i = 0; i < d.length; i += 4) {
      for (let c = 0; c < 3; c++) {
        const diff = s[i + c] - t[i + c];
        d[i + c] = mode === 'absolute' ? Math.abs(diff) : U.clamp255(diff);
      }
      d[i + 3] = 255;
    }
    const sizeNote = (ctx.second.width !== src.width || ctx.second.height !== src.height)
      ? ' The second image was ' + ctx.second.width + '×' + ctx.second.height + ' and has been scaled + centre-cropped to match.'
      : '';
    return {
      out: out,
      note: (mode === 'absolute'
        ? '<b>|f - h|</b> per channel: differences in either direction become bright, which is what change detection needs.'
        : '<b>f - h</b> clipped at 0: only pixels where the first image is brighter than the second survive.') + sizeNote
    };
  };

  /* 9. Histogram stretching (contrast stretching) */
  PL.filters.stretch = function (src, p) {
    const mode = p.mode || 'minmax';
    const clipPct = Number(p.clip) / 100;
    const d = src.data;
    const before = {
      title: 'Grayscale histogram — before', color: '#94a3b8', bins: U.histogram(src, 'gray')
    };
    const out = U.clone(src);
    const o = out.data;
    const ranges = [];

    for (let c = 0; c < 3; c++) {
      const bins = U.histogram(src, c === 0 ? 'r' : c === 1 ? 'g' : 'b');
      let total = 0;
      for (let i = 0; i < 256; i++) total += bins[i];
      let lo = 0, hi = 255;
      if (mode === 'percentile') {
        const limit = total * clipPct;
        let acc = 0;
        for (let i = 0; i < 256; i++) { acc += bins[i]; if (acc > limit) { lo = i; break; } }
        acc = 0;
        for (let i = 255; i >= 0; i--) { acc += bins[i]; if (acc > limit) { hi = i; break; } }
      } else {
        for (let i = 0; i < 256; i++) { if (bins[i]) { lo = i; break; } }
        for (let i = 255; i >= 0; i--) { if (bins[i]) { hi = i; break; } }
      }
      if (hi <= lo) hi = Math.min(255, lo + 1);
      ranges.push([lo, hi]);
      const span = hi - lo;
      for (let i = c; i < o.length; i += 4) {
        o[i] = U.clamp255(((d[i] - lo) * 255) / span);
      }
    }

    return {
      out: out,
      charts: [before, { title: 'Grayscale histogram — after', color: '#60a5fa', bins: U.histogram(out, 'gray') }],
      note: 'Stretched R[' + ranges[0][0] + '–' + ranges[0][1] + '], G[' + ranges[1][0] + '–' + ranges[1][1] +
        '], B[' + ranges[2][0] + '–' + ranges[2][1] + '] to the full 0–255 range' +
        (mode === 'percentile' ? ' (ignoring the outer ' + p.clip + '% of pixels per channel).' : ' (min–max).')
    };
  };
})();
