/* ============================================================
   PIXEL LAB — point.js
   Category A: point (pixel-by-pixel) operations.
   ============================================================ */
(function () {
  'use strict';
  const U = PL.util;
  PL.filters = PL.filters || {};

  /* 1. RGB -> Grayscale (luminance / average / lightness) */
  PL.filters.grayscale = function (src, p) {
    const method = p.method || 'luminance';
    const out = U.clone(src);
    const d = out.data;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      let v;
      if (method === 'average') v = (r + g + b) / 3;
      else if (method === 'lightness') v = (Math.max(r, g, b) + Math.min(r, g, b)) / 2;
      else v = 0.299 * r + 0.587 * g + 0.114 * b;
      d[i] = d[i + 1] = d[i + 2] = v;
    }
    return { out: out, note: 'Method: <b>' + method + '</b>. One output value per pixel, so the result is fully desaturated.' };
  };

  /* 2. Brightness: addition / subtraction of a constant */
  PL.filters.brightness = function (src, p) {
    const delta = Math.round(p.amount);
    const out = U.clone(src);
    const d = out.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = U.clamp255(d[i] + delta);
      d[i + 1] = U.clamp255(d[i + 1] + delta);
      d[i + 2] = U.clamp255(d[i + 2] + delta);
    }
    return {
      out: out,
      note: 'Added <b>' + (delta >= 0 ? '+' : '') + delta + '</b> to every channel' +
        (delta > 0 ? ' (values above 255 are clipped, so bright areas can blow out).' : delta < 0 ? ' (values below 0 are clipped to black).' : '.')
    };
  };

  /* 3. Multiplication / division of intensity */
  PL.filters.scale = function (src, p) {
    const mode = p.mode || 'multiply';
    let f = Number(p.factor);
    let warning = '';
    if (!isFinite(f) || f <= 0) { warning = ' Factor must be > 0, so 0.05 was used instead of ' + p.factor + '.'; f = 0.05; }
    const out = U.clone(src);
    const d = out.data;
    if (mode === 'divide') {
      for (let i = 0; i < d.length; i += 4) {
        d[i] = U.clamp255(d[i] / f);
        d[i + 1] = U.clamp255(d[i + 1] / f);
        d[i + 2] = U.clamp255(d[i + 2] / f);
      }
    } else {
      for (let i = 0; i < d.length; i += 4) {
        d[i] = U.clamp255(d[i] * f);
        d[i + 1] = U.clamp255(d[i + 1] * f);
        d[i + 2] = U.clamp255(d[i + 2] * f);
      }
    }
    return {
      out: out,
      note: (mode === 'divide' ? 'Divided' : 'Multiplied') + ' every channel by <b>' + f.toFixed(2) + '</b>' +
        (mode === 'divide' ? ' (division is guarded: a factor of 0 is replaced by 0.05).' : '.') + warning
    };
  };

  /* 4. Complement (negative) */
  PL.filters.complement = function (src) {
    const out = U.clone(src);
    const d = out.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = 255 - d[i]; d[i + 1] = 255 - d[i + 1]; d[i + 2] = 255 - d[i + 2];
    }
    return { out: out, note: 's = 255 - r for every channel. The result is the photographic negative.' };
  };

  /* 5. Solarization (threshold based) */
  PL.filters.solarize = function (src, p) {
    const t = Math.round(p.threshold);
    const out = U.clone(src);
    const d = out.data;
    for (let i = 0; i < d.length; i += 4) {
      for (let c = 0; c < 3; c++) {
        const v = d[i + c];
        d[i + c] = v > t ? 255 - v : v;
      }
    }
    return {
      out: out,
      note: 'Threshold <b>' + t + '</b>: channels brighter than the threshold are inverted, darker ones are untouched.'
    };
  };
})();
