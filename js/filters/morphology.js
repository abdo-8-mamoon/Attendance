/* ============================================================
   PIXEL LAB — morphology.js
   Category D: morphological operations on the intensity channel.
   ============================================================ */
(function () {
  'use strict';
  const U = PL.util;
  PL.filters = PL.filters || {};

  const MORPH_NOTE = 'Morphology is defined on sets of pixels, so it is normally applied to a binary or a grayscale image. ' +
    'PIXEL LAB converts the picture to grayscale intensity and works on that single channel.';

  function apply(src, p, isMax, label) {
    const size = Number(p.size) | 0;
    const shape = p.shape || 'square';
    const g = U.morphology(src, size, shape, isMax);
    const out = U.grayToImage(g, src.width, src.height);
    return {
      out: out,
      note: '<b>' + label + '</b> with a ' + size + '×' + size + ' ' + shape + ' structuring element. ' + MORPH_NOTE
    };
  }

  /* 14. Dilation */
  PL.filters.dilation = function (src, p) { return apply(src, p, true, 'Dilation (local maximum)'); };

  /* 15. Erosion */
  PL.filters.erosion = function (src, p) { return apply(src, p, false, 'Erosion (local minimum)'); };

  /* 16. Opening = erosion then dilation */
  PL.filters.opening = function (src, p) {
    const size = Number(p.size) | 0;
    const shape = p.shape || 'square';
    const eroded = U.morphology(src, size, shape, false);
    const tmp = U.grayToImage(eroded, src.width, src.height);
    const out = U.grayToImage(U.morphology(tmp, size, shape, true), src.width, src.height);
    return {
      out: out,
      note: '<b>Opening</b> = erosion then dilation with a ' + size + '×' + size + ' ' + shape +
        ' element. Removes small bright specks and thin bridges while keeping the overall size of large objects. ' + MORPH_NOTE
    };
  };

  /* 17. Closing = dilation then erosion */
  PL.filters.closing = function (src, p) {
    const size = Number(p.size) | 0;
    const shape = p.shape || 'square';
    const dilated = U.morphology(src, size, shape, true);
    const tmp = U.grayToImage(dilated, src.width, src.height);
    const out = U.grayToImage(U.morphology(tmp, size, shape, false), src.width, src.height);
    return {
      out: out,
      note: '<b>Closing</b> = dilation then erosion with a ' + size + '×' + size + ' ' + shape +
        ' element. Fills small dark holes and gaps and joins nearby bright regions. ' + MORPH_NOTE
    };
  };
})();
