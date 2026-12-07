/* ============================================================
   PIXEL LAB — ops.js
   The operation registry: controls, Python reference code and
   the educational text for all 19 operations.
   ============================================================ */
window.PL = window.PL || {};

(function () {
  'use strict';

  const OPS = [];
  const add = (o) => OPS.push(o);

  PL.CATEGORIES = [
    { id: 'A', title: 'Point Operations' },
    { id: 'B', title: 'Histogram Operations' },
    { id: 'C', title: 'Filtering' },
    { id: 'D', title: 'Morphological Operations' },
    { id: 'E', title: 'Advanced Operations' }
  ];

  const HEAD = 'import cv2\nimport numpy as np\n\n';

  /* ------------------------------------------------ A. point ops */
  add({
    id: 'grayscale', num: 1, cat: 'A', name: 'RGB → Grayscale',
    desc: 'Collapse the three colour channels into a single intensity value.',
    filter: 'grayscale',
    controls: [{
      type: 'select', key: 'method', label: 'Conversion method', value: 'luminance',
      options: [
        { v: 'luminance', t: 'Luminance (0.299R + 0.587G + 0.114B)' },
        { v: 'average', t: 'Average ((R+G+B)/3)' },
        { v: 'lightness', t: 'Lightness ((max+min)/2)' }
      ]
    }],
    py: (p) => {
      if (p.method === 'average') {
        return HEAD +
`# 1. RGB -> Grayscale (average method)
img = cv2.imread("input.jpg")                       # OpenCV loads BGR
b, g, r = cv2.split(img.astype(np.float32))         # split the three channels

gray = (r + g + b) / 3.0                            # simple mean of the channels
gray = np.clip(gray, 0, 255).astype(np.uint8)

result = cv2.cvtColor(gray, cv2.COLOR_GRAY2BGR)     # keep 3 channels for saving
cv2.imwrite("output_grayscale.png", result)`;
      }
      if (p.method === 'lightness') {
        return HEAD +
`# 1. RGB -> Grayscale (lightness method)
img = cv2.imread("input.jpg")
b, g, r = cv2.split(img.astype(np.float32))

gray = (np.maximum(np.maximum(r, g), b) + np.minimum(np.minimum(r, g), b)) / 2.0
gray = np.clip(gray, 0, 255).astype(np.uint8)

result = cv2.cvtColor(gray, cv2.COLOR_GRAY2BGR)
cv2.imwrite("output_grayscale.png", result)`;
      }
      return HEAD +
`# 1. RGB -> Grayscale (luminance / BT.601 method)
img = cv2.imread("input.jpg")                       # OpenCV loads BGR
rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB).astype(np.float32)

# The eye is most sensitive to green, least to blue, so the weights are unequal.
weights = np.array([0.299, 0.587, 0.114], dtype=np.float32)
gray = rgb @ weights                                # dot product over the colour axis
gray = np.clip(gray, 0, 255).astype(np.uint8)

result = cv2.cvtColor(gray, cv2.COLOR_GRAY2BGR)
cv2.imwrite("output_grayscale.png", result)`;
    },
    edu: {
      definition: 'A grayscale image stores one intensity value per pixel instead of three. Converting to grayscale keeps the perceived brightness of the colour image and throws away the colour information.',
      how: 'Each pixel is replaced by a weighted sum of its red, green and blue values. The BT.601 weights (0.299, 0.587, 0.114) match how sensitive the human eye is to each primary colour: green carries most of the perceived brightness, blue very little. Averaging the three channels is simpler but makes yellow and blue look equally bright, which is not what the eye sees.',
      formula: 'g(x, y) = 0.299·R(x, y) + 0.587·G(x, y) + 0.114·B(x, y)\n\nweights sum to 1, so the result stays inside 0–255',
      use: 'Almost every classical pipeline starts here: edge detection, thresholding, morphology and template matching all work on intensity. It also cuts memory and computation to one third.'
    }
  });

  add({
    id: 'brightness', num: 2, cat: 'A', name: 'Brightness (Add / Subtract)',
    desc: 'Shift every pixel up or down by a constant offset.',
    filter: 'brightness',
    controls: [{
      type: 'slider', key: 'amount', label: 'Brightness offset', min: -150, max: 150, step: 1, value: 40,
      fmt: (v) => (v > 0 ? '+' : '') + v
    }],
    py: (p) => HEAD +
`# 2. Brightness: addition / subtraction of a constant
img = cv2.imread("input.jpg").astype(np.int16)
offset = ${Math.round(p.amount)}                                   # positive = brighter, negative = darker

# Adding a constant shifts the whole histogram to the right.
# cv2.clip keeps the values inside 0..255 instead of wrapping around.
result = np.clip(img + offset, 0, 255).astype(np.uint8)
cv2.imwrite("output_brightness.png", result)`,
    edu: {
      definition: 'Brightness (addition and subtraction) is a point operation that adds a constant value to every pixel, making the whole image lighter or darker.',
      how: 'The constant is added to each channel independently. Values that leave the 0–255 range are clipped, not wrapped: pixels that were already near white stay white (clipping), which is why a large positive offset can destroy detail in the highlights.',
      formula: 'g(x, y) = clamp( f(x, y) + c , 0 , 255 )\n\nc > 0 brightens, c < 0 darkens',
      use: 'Fixing under- or over-exposed captures before thresholding, and normalising frames in a video feed so later stages see a stable brightness.'
    }
  });

  add({
    id: 'scale', num: 3, cat: 'A', name: 'Multiplication / Division',
    desc: 'Scale the intensity by a factor to change contrast around zero.',
    filter: 'scale',
    controls: [
      { type: 'select', key: 'mode', label: 'Operation', value: 'multiply', options: [{ v: 'multiply', t: 'Multiplication (×)' }, { v: 'divide', t: 'Division (÷)' }] },
      { type: 'slider', key: 'factor', label: 'Factor', min: 0.1, max: 3, step: 0.05, value: 1.5, fmt: (v) => Number(v).toFixed(2) }
    ],
    py: (p) => HEAD +
`# 3. Multiplication / Division of intensity
img = cv2.imread("input.jpg").astype(np.float32)
factor = ${Number(p.factor).toFixed(2)}                              # ${p.mode === 'divide' ? 'division' : 'multiplication'} factor

# Guard against division by zero: a factor of 0 would be undefined.
if factor == 0:
    factor = 0.05

${p.mode === 'divide' ? 'result = img / factor                     # division stretches dark values' : 'result = img * factor                     # multiplication brightens everything'}
result = np.clip(result, 0, 255).astype(np.uint8)
cv2.imwrite("output_scaled.png", result)`,
    edu: {
      definition: 'Multiplication and division multiply the intensity of every pixel by a constant factor. Unlike addition, the effect is proportional: bright pixels change more than dark ones.',
      how: 'Because the scaling is relative, multiplication darkens shadows less than addition would and stretches the bright end. Factors above 1 brighten, factors below 1 darken. Division by zero is undefined, so the implementation substitutes a small positive factor (0.05).',
      formula: 'g(x, y) = clamp( f(x, y) × c , 0 , 255 )\n\ng(x, y) = clamp( f(x, y) ÷ c , 0 , 255 ),  c ≠ 0',
      use: 'Normalising images taken under different lighting, matching two frames before subtraction, and gamma-like contrast control.'
    }
  });

  add({
    id: 'complement', num: 4, cat: 'A', name: 'Complement (Negative)',
    desc: 'Invert the intensity of every pixel.',
    filter: 'complement',
    controls: [],
    py: () => HEAD +
`# 4. Complement (photographic negative)
img = cv2.imread("input.jpg")

# Every channel is mirrored around the middle of the range.
result = 255 - img

cv2.imwrite("output_negative.png", result)

# OpenCV also has it built in, with exactly the same result:
# result = cv2.bitwise_not(img)`,
    edu: {
      definition: 'The complement, or negative, maps every intensity to its opposite: black becomes white, white becomes black.',
      how: 'Each channel value is subtracted from the maximum value 255. Because the mapping is a straight line with slope -1, the histogram is mirrored around 128.',
      formula: 'g(x, y) = 255 − f(x, y)',
      use: 'Revealing light detail on a dark background, preparing images for printing on film, and making white-background scans readable before morphology.'
    }
  });

  add({
    id: 'solarize', num: 5, cat: 'A', name: 'Solarization',
    desc: 'Invert only the channels brighter than a threshold.',
    filter: 'solarize',
    controls: [{ type: 'slider', key: 'threshold', label: 'Threshold', min: 0, max: 255, step: 1, value: 128 }],
    py: (p) => HEAD +
`# 5. Solarization (Sabattier effect)
img = cv2.imread("input.jpg")
threshold = ${Math.round(p.threshold)}

# Above the threshold the values are inverted, below it they stay as they are.
result = img.copy()
mask = img > threshold
result[mask] = 255 - img[mask]

cv2.imwrite("output_solarized.png", result)`,
    edu: {
      definition: 'Solarization inverts the part of the tone range above a chosen threshold, producing a partial negative with a hard tonal break.',
      how: 'The operation is a point transformation with two branches: values below the threshold pass through unchanged, values above it are mirrored. The threshold controls where the break in the tone curve happens; a low threshold inverts most of the image, a high one only the highlights.',
      formula: 'g(x, y) = 255 − f(x, y)   if f(x, y) > T\ng(x, y) = f(x, y)           otherwise',
      use: 'Stylised graphic effects, poster-like artwork, and demonstrating non-linear point transformations in a course.'
    }
  });

  /* ------------------------------------------- B. histogram ops */
  add({
    id: 'histogram', num: 6, cat: 'B', name: 'Histogram',
    desc: 'Measure how many pixels sit at each intensity, per channel.',
    filter: 'histogram',
    controls: [],
    py: () => HEAD +
`# 6. Histogram of an image
img = cv2.imread("input.jpg")

# calcHist expects a list of images, the channel index, no mask, 256 bins, range 0..255
for i, name in enumerate(("blue", "green", "red")):
    hist = cv2.calcHist([img], [i], None, [256], [0, 256])
    print(f"{name}: peak bin = {int(np.argmax(hist))}, pixels = {int(hist.sum())}")

gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
gray_hist = cv2.calcHist([gray], [0], None, [256], [0, 256])

# Quick statistics that the plot makes obvious at a glance
print("grayscale min / max:", int(gray.min()), int(gray.max()))
print("grayscale mean     :", float(gray.mean()))`,
    edu: {
      definition: 'A histogram counts how many pixels have each intensity value. For a colour image you normally plot one histogram per channel plus one for the grayscale luminance.',
      how: 'The operation is a pure measurement, not a transformation: it walks over every pixel, increments a 256-bin counter, and plots the counts. A histogram that is squeezed into a narrow band means low contrast; a histogram with two separate peaks means the image is naturally split into two classes, which is exactly what thresholding exploits.',
      formula: 'h(k) = number of pixels with intensity k,  k = 0 … 255\n\nΣ h(k) = total number of pixels',
      use: 'Diagnosing exposure and contrast, choosing threshold values, and judging whether an enhancement step actually helped.'
    }
  });

  add({
    id: 'blend', num: 7, cat: 'B', name: 'Image Blending',
    desc: 'Weighted average of two images controlled by an alpha slider.',
    filter: 'blend',
    controls: [
      { type: 'file', key: 'second', label: 'Second image' },
      { type: 'slider', key: 'alpha', label: 'Alpha (weight of the current image)', min: 0, max: 1, step: 0.01, value: 0.5, fmt: (v) => Number(v).toFixed(2) }
    ],
    py: (p) => HEAD +
`# 7. Image blending
img1 = cv2.imread("input.jpg")
img2 = cv2.imread("second.jpg")

# The two images must have the same size for pixel-wise arithmetic.
if img1.shape != img2.shape:
    img2 = cv2.resize(img2, (img1.shape[1], img1.shape[0]))

alpha = ${Number(p.alpha).toFixed(2)}                                # weight of the first image
result = cv2.addWeighted(img1, alpha, img2, 1 - alpha, 0)

cv2.imwrite("output_blended.png", result)`,
    edu: {
      definition: 'Blending combines two images of the same size with a weighted average, producing a smooth cross-fade.',
      how: 'Alpha sets the share of the first image, and 1 − alpha the share of the second, so alpha = 0.5 gives an even mix. The second image is resized and centre-cropped to the first one first, because pixel-wise arithmetic only makes sense when the two grids line up.',
      formula: 'g(x, y) = α·f(x, y) + (1 − α)·h(x, y),  0 ≤ α ≤ 1',
      use: 'Cross-fading between frames, watermarking with a low alpha, double exposure, and creating overlays for comparison.'
    }
  });

  add({
    id: 'subtract', num: 8, cat: 'B', name: 'Image Subtraction',
    desc: 'Pixel-wise difference between two images, for change detection.',
    filter: 'subtract',
    controls: [
      { type: 'file', key: 'second', label: 'Second image' },
      { type: 'select', key: 'mode', label: 'Difference mode', value: 'absolute', options: [{ v: 'absolute', t: 'Absolute difference |f − h|' }, { v: 'clipped', t: 'Clipped difference f − h' }] }
    ],
    py: (p) => HEAD +
`# 8. Image subtraction
img1 = cv2.imread("input.jpg")
img2 = cv2.imread("second.jpg")

# Different dimensions are the classic failure here: resize before subtracting.
if img1.shape != img2.shape:
    img2 = cv2.resize(img2, (img1.shape[1], img1.shape[0]))

a = img1.astype(np.int16)
b = img2.astype(np.int16)

${p.mode === 'absolute'
  ? `# Absolute difference: a change in either direction shows up as bright.
result = np.abs(a - b).astype(np.uint8)`
  : `# Clipped difference: only places where image 1 is brighter survive.
result = np.clip(a - b, 0, 255).astype(np.uint8)`}

cv2.imwrite("output_difference.png", result)`,
    edu: {
      definition: 'Subtraction takes the pixel-wise difference of two images of the same size, leaving only what changed.',
      how: 'Identical pixels cancel to zero (black), changed pixels keep a non-zero value. Signed subtraction clips at zero, so it only reports one direction of change; the absolute difference reports both. The two images must share the same grid, so a mismatched second image is resized and centre-cropped first.',
      formula: 'g(x, y) = | f(x, y) − h(x, y) |   (absolute)\ng(x, y) = max( 0, f(x, y) − h(x, y) )   (clipped)',
      use: 'Motion and change detection between frames, background removal with a reference plate, and defect inspection on a production line.'
    }
  });

  add({
    id: 'stretch', num: 9, cat: 'B', name: 'Histogram Stretching',
    desc: 'Stretch a narrow intensity range across the full 0–255 scale.',
    filter: 'stretch',
    controls: [
      { type: 'select', key: 'mode', label: 'Range selection', value: 'minmax', options: [{ v: 'minmax', t: 'Min–max' }, { v: 'percentile', t: 'Ignore outliers (percentile clip)' }] },
      { type: 'slider', key: 'clip', label: 'Clip at each end (%)', min: 0, max: 10, step: 0.5, value: 2, fmt: (v) => Number(v).toFixed(1) + '%',
        visibleIf: (p) => p.mode === 'percentile' }
    ],
    py: (p) => HEAD +
`# 9. Histogram stretching (contrast stretching)
img = cv2.imread("input.jpg")
result = np.zeros_like(img)

for c in range(3):                                   # stretch each channel separately
    channel = img[:, :, c]

${p.mode === 'percentile'
  ? `    # Ignore the extreme ${Number(p.clip).toFixed(1)}% of pixels so a few outliers cannot ruin the mapping.
    lo = int(np.percentile(channel, ${Number(p.clip).toFixed(1)}))
    hi = int(np.percentile(channel, ${(100 - Number(p.clip)).toFixed(1)}))`
  : `    # Use the actual minimum and maximum of this channel.
    lo, hi = int(channel.min()), int(channel.max())`}

    if hi <= lo:                                     # flat channel: nothing to stretch
        hi = min(255, lo + 1)

    # Linear map: [lo, hi] -> [0, 255]
    stretched = (channel.astype(np.float32) - lo) * 255.0 / (hi - lo)
    result[:, :, c] = np.clip(stretched, 0, 255).astype(np.uint8)

cv2.imwrite("output_stretched.png", result)`,
    edu: {
      definition: 'Histogram stretching (contrast stretching) rescales a narrow band of intensities to cover the whole 0–255 range.',
      how: 'Find the lowest and highest intensity actually present (or the percentiles that ignore outliers), then map that interval linearly onto 0–255. The shape of the histogram is preserved, it is simply pulled wider, so the image gains contrast without changing its structure.',
      formula: 'g(x, y) = ( f(x, y) − min ) × 255 / ( max − min )',
      use: 'Rescuing washed-out or hazy photos, and normalising images before thresholding so a fixed threshold behaves the same on every frame.'
    }
  });

  /* ----------------------------------------------- C. filtering */
  add({
    id: 'average', num: 10, cat: 'C', name: 'Average Filter',
    desc: 'Smooth the image by replacing each pixel with the mean of its neighbourhood.',
    filter: 'average',
    controls: [{ type: 'select', key: 'kernel', label: 'Kernel size', value: '3', options: [{ v: '3', t: '3 × 3' }, { v: '5', t: '5 × 5' }, { v: '7', t: '7 × 7' }, { v: '9', t: '9 × 9' }, { v: '11', t: '11 × 11' }] }],
    py: (p) => HEAD +
`# 10. Average (box) filter
img = cv2.imread("input.jpg")
k = ${Number(p.kernel)}                                        # kernel size

# A box kernel gives every neighbour the same weight 1/(k*k).
kernel = np.ones((k, k), dtype=np.float32) / (k * k)
result = cv2.filter2D(img, -1, kernel)

# cv2.blur(img, (k, k)) does exactly the same thing in one call.
cv2.imwrite("output_average.png", result)`,
    edu: {
      definition: 'The average filter replaces each pixel with the mean of the pixels in a square window around it, smoothing the image.',
      how: 'A kernel of size k×k where every weight equals 1/k² slides over the image; each output pixel is the weighted sum of its neighbourhood. Because all weights are equal it is a true average, and because the box kernel is separable it can be applied as one horizontal and one vertical pass. It removes noise but also blurs edges, and the blur grows with k.',
      formula: 'g(x, y) = ( 1 / k² ) · Σ Σ f(x + i, y + j)\n\nfor i, j in −(k−1)/2 … (k−1)/2',
      use: 'Removing sensor noise before detection, softening an image before downsampling, and as the baseline that better filters are compared against.'
    }
  });

  add({
    id: 'gaussian', num: 11, cat: 'C', name: 'Gaussian Filter',
    desc: 'Blur with a weighted kernel whose centre pixel counts most.',
    filter: 'gaussian',
    controls: [
      { type: 'select', key: 'kernel', label: 'Kernel size', value: '5', options: [{ v: '3', t: '3 × 3' }, { v: '5', t: '5 × 5' }, { v: '7', t: '7 × 7' }, { v: '9', t: '9 × 9' }, { v: '11', t: '11 × 11' }, { v: '15', t: '15 × 15' }] },
      { type: 'slider', key: 'sigma', label: 'Sigma (σ)', min: 0.3, max: 8, step: 0.1, value: 2, fmt: (v) => Number(v).toFixed(1) }
    ],
    py: (p) => HEAD +
`# 11. Gaussian filter
img = cv2.imread("input.jpg")
k = ${Number(p.kernel)}                                        # kernel size (must be odd)
sigma = ${Number(p.sigma).toFixed(1)}                                # standard deviation

# sigmaX = 0 would make OpenCV derive sigma from the kernel size, so we pass it.
result = cv2.GaussianBlur(img, (k, k), sigma)

cv2.imwrite("output_gaussian.png", result)`,
    edu: {
      definition: 'The Gaussian filter smooths an image with a kernel whose weights follow a bell curve, so nearby pixels count more than distant ones.',
      how: 'Each weight is the value of a 2D Gaussian at that offset, then the kernel is normalised so the weights sum to 1. Sigma sets the width of the bell: a large sigma means a softer, wider blur. The Gaussian is separable and rotationally symmetric, so it blurs equally in every direction and produces no ringing, which is why it is the standard pre-blur before edge detection.',
      formula: 'G(x, y) = ( 1 / 2πσ² ) · e^( −(x² + y²) / 2σ² )\n\ng = f * G',
      use: 'Suppressing noise before gradient-based edge detection (Canny uses it internally), soft focus effects, and anti-aliasing before resizing.'
    }
  });

  add({
    id: 'saltpepper', num: 12, cat: 'C', name: 'Salt & Pepper Noise',
    desc: 'Sprinkle random black and white pixels over the image.',
    filter: 'saltpepper',
    controls: [
      { type: 'slider', key: 'density', label: 'Noise density', min: 0.5, max: 30, step: 0.5, value: 5, fmt: (v) => Number(v).toFixed(1) + '%' },
      { type: 'button', key: 'reseed', label: 'New sample' }
    ],
    py: (p) => HEAD +
`# 12. Salt & pepper noise
img = cv2.imread("input.jpg")
density = ${(Number(p.density) / 100).toFixed(3)}                              # fraction of corrupted pixels
rng = np.random.default_rng(${(Number(p.seed) || 1) >>> 0})          # seed -> reproducible sample

result = img.copy()
h, w = result.shape[:2]
count = int(h * w * density)
coords = (rng.integers(0, h, count), rng.integers(0, w, count))
half = count // 2

result[coords[0][:half], coords[1][:half]] = 255     # salt: pure white
result[coords[0][half:], coords[1][half:]] = 0       # pepper: pure black

cv2.imwrite("output_noisy.png", result)`,
    edu: {
      definition: 'Salt & pepper noise replaces a random fraction of pixels with pure black (pepper) or pure white (salt).',
      how: 'The noise model is impulsive: most pixels keep their value exactly, while a small percentage are destroyed. Real causes are dead sensor pixels, dust, and transmission errors. Because the corrupted values are extreme but isolated, the median filter removes them almost perfectly while a linear average filter would only smear them around.',
      formula: 'p_out = p_in                       with probability 1 − d\np_out = 0 or 255                   with probability d',
      use: 'Testing how robust a filter is, simulating a faulty sensor, and demonstrating why non-linear filters beat linear ones on impulse noise.'
    }
  });

  add({
    id: 'median', num: 13, cat: 'C', name: 'Median Filter',
    desc: 'Replace each pixel with the median of its neighbourhood.',
    filter: 'median',
    controls: [{ type: 'select', key: 'kernel', label: 'Kernel size', value: '3', options: [{ v: '3', t: '3 × 3' }, { v: '5', t: '5 × 5' }, { v: '7', t: '7 × 7' }, { v: '9', t: '9 × 9' }] }],
    py: (p) => HEAD +
`# 13. Median filter
img = cv2.imread("input.jpg")
k = ${Number(p.kernel)}                                        # kernel size, must be odd

# cv2.medianBlur takes the median of the k x k window for every channel.
# Unlike the average filter it is non-linear, so a single extreme value cannot drag it.
result = cv2.medianBlur(img, k)

cv2.imwrite("output_median.png", result)`,
    edu: {
      definition: 'The median filter replaces each pixel with the median value of the window around it, instead of the mean.',
      how: 'The k×k neighbourhood is sorted and the middle value is kept. A single extreme pixel cannot move the median, so impulses vanish while edges stay almost as sharp as they were. That is the key difference from a linear average filter, which spreads every outlier over the whole window. The cost is that sorting is slower than a weighted sum.',
      formula: 'g(x, y) = median{ f(x + i, y + j) }\n\nfor i, j in −(k−1)/2 … (k−1)/2',
      use: 'Removing salt & pepper noise, cleaning up binary masks before measuring objects, and pre-processing scanned documents.'
    }
  });

  /* --------------------------------------------- D. morphology */
  const morphControls = (shape) => [
    { type: 'select', key: 'size', label: 'Structuring element', value: '3', options: [{ v: '3', t: '3 × 3' }, { v: '5', t: '5 × 5' }, { v: '7', t: '7 × 7' }, { v: '9', t: '9 × 9' }] },
    { type: 'select', key: 'shape', label: 'Element shape', value: shape, options: [{ v: 'square', t: 'Square' }, { v: 'cross', t: 'Cross' }] }
  ];

  add({
    id: 'dilation', num: 14, cat: 'D', name: 'Dilation',
    desc: 'Expand bright regions; each pixel becomes the maximum of its neighbourhood.',
    filter: 'dilation',
    controls: morphControls('square'),
    py: (p) => HEAD +
`# 14. Dilation
img = cv2.imread("input.jpg")
gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)         # morphology works on one channel

size = ${Number(p.size)}
kernel = cv2.getStructuringElement(cv2.MORPH_${p.shape === 'cross' ? 'CROSS' : 'RECT'}, (size, size))

# On a grayscale image dilation is the local maximum: bright areas grow, dark holes shrink.
result = cv2.dilate(gray, kernel, iterations=1)

cv2.imwrite("output_dilation.png", result)`,
    edu: {
      definition: 'Dilation grows the bright regions of an image. Each output pixel becomes the brightest value found inside the structuring element.',
      how: 'The structuring element (a small shape, here a square or a cross) is centred on every pixel and the maximum inside it is written to the output. Bright objects therefore expand by the radius of the element and small dark gaps between them close up. On a binary image it is the set-union of the shape shifted to every foreground pixel; on a grayscale image it is the local maximum.',
      formula: 'g(x, y) = max{ f(x + i, y + j) : (i, j) ∈ B }\n\nB = structuring element',
      use: 'Joining broken edges and dashed lines, filling small holes in a mask, and thickening detected features before measurement.'
    }
  });

  add({
    id: 'erosion', num: 15, cat: 'D', name: 'Erosion',
    desc: 'Shrink bright regions; each pixel becomes the minimum of its neighbourhood.',
    filter: 'erosion',
    controls: morphControls('square'),
    py: (p) => HEAD +
`# 15. Erosion
img = cv2.imread("input.jpg")
gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)

size = ${Number(p.size)}
kernel = cv2.getStructuringElement(cv2.MORPH_${p.shape === 'cross' ? 'CROSS' : 'RECT'}, (size, size))

# The local minimum: bright areas shrink and thin bright structures disappear.
result = cv2.erode(gray, kernel, iterations=1)

cv2.imwrite("output_erosion.png", result)`,
    edu: {
      definition: 'Erosion shrinks the bright regions. Each output pixel becomes the darkest value found inside the structuring element.',
      how: 'It is the dual of dilation: instead of the maximum, the minimum inside the structuring element is taken. Bright objects lose a layer of the element\'s radius, thin structures vanish completely, and dark regions grow. On a binary image it keeps a foreground pixel only if the whole element fits inside the object.',
      formula: 'g(x, y) = min{ f(x + i, y + j) : (i, j) ∈ B }',
      use: 'Removing small noise specks, separating objects that touch, and measuring how thick a structure is (the size at which it disappears).'
    }
  });

  add({
    id: 'opening', num: 16, cat: 'D', name: 'Opening',
    desc: 'Erosion followed by dilation: removes small bright specks.',
    filter: 'opening',
    controls: morphControls('square'),
    py: (p) => HEAD +
`# 16. Opening = erosion then dilation
img = cv2.imread("input.jpg")
gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)

size = ${Number(p.size)}
kernel = cv2.getStructuringElement(cv2.MORPH_${p.shape === 'cross' ? 'CROSS' : 'RECT'}, (size, size))

# Opening removes bright details smaller than the element and keeps the rest.
result = cv2.morphologyEx(gray, cv2.MORPH_OPEN, kernel)

# It is exactly the same as: result = cv2.dilate(cv2.erode(gray, kernel), kernel)
cv2.imwrite("output_opening.png", result)`,
    edu: {
      definition: 'Opening is erosion followed by dilation. It removes small bright objects and thin bridges without shrinking the large ones.',
      how: 'Erosion deletes everything thinner than the structuring element, then dilation regrows the surviving shapes back to their original size. Anything that survived the erosion comes back unchanged; anything that vanished stays gone. That combination is what makes opening a cleaner than plain erosion: large objects keep their size.',
      formula: 'A ∘ B = ( A ⊖ B ) ⊕ B\n\nerode first, then dilate',
      use: 'Cleaning a mask of isolated bright specks, breaking thin connections between objects before counting them, and removing noise from a thresholded scan.'
    }
  });

  add({
    id: 'closing', num: 17, cat: 'D', name: 'Closing',
    desc: 'Dilation followed by erosion: fills small dark holes.',
    filter: 'closing',
    controls: morphControls('square'),
    py: (p) => HEAD +
`# 17. Closing = dilation then erosion
img = cv2.imread("input.jpg")
gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)

size = ${Number(p.size)}
kernel = cv2.getStructuringElement(cv2.MORPH_${p.shape === 'cross' ? 'CROSS' : 'RECT'}, (size, size))

# Closing fills small dark gaps and holes and joins nearby bright regions.
result = cv2.morphologyEx(gray, cv2.MORPH_CLOSE, kernel)

# It is exactly the same as: result = cv2.erode(cv2.dilate(gray, kernel), kernel)
cv2.imwrite("output_closing.png", result)`,
    edu: {
      definition: 'Closing is dilation followed by erosion. It fills small dark holes and gaps while keeping the size of the objects.',
      how: 'Dilation fills in dark details smaller than the structuring element and joins nearby bright regions; erosion then restores the outer boundary to where it was. The result is an image with the same large shapes but with small holes sealed. Closing is the dual of opening: opening removes small bright details, closing removes small dark ones.',
      formula: 'A • B = ( A ⊕ B ) ⊖ B\n\ndilate first, then erode',
      use: 'Repairing broken characters before OCR, filling holes inside detected objects, and connecting dashed contours into one region.'
    }
  });

  /* ----------------------------------------------- E. advanced */
  add({
    id: 'otsu', num: 18, cat: 'E', name: 'Otsu Thresholding',
    desc: 'Find the best threshold automatically and binarise the image.',
    filter: 'otsu',
    controls: [{ type: 'checkbox', key: 'invert', label: 'Invert output', value: false }],
    py: (p) => HEAD +
`# 18. Otsu thresholding
img = cv2.imread("input.jpg")
gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)

# Otsu picks the threshold that maximises the variance between the two classes.
# Passing 0 as the threshold and cv2.THRESH_OTSU as the flag tells OpenCV to compute it.
threshold, binary = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY${p.invert ? '_INV' : ''} + cv2.THRESH_OTSU)

print("Otsu threshold:", threshold)
cv2.imwrite("output_otsu.png", binary)`,
    edu: {
      definition: 'Otsu thresholding chooses a binarisation threshold automatically, by looking for the value that best separates the image into a foreground and a background class.',
      how: 'For every possible threshold the histogram is split into two groups, and the between-class variance is computed from their weights and means. The threshold with the highest between-class variance wins, which is equivalent to minimising the overlap of the two groups. Otsu needs a roughly bimodal histogram; on a flat, single-peak histogram the split is meaningless.',
      formula: 'σ²_b(T) = ω₀(T)·ω₁(T)·[ μ₀(T) − μ₁(T) ]²\n\nT* = argmax σ²_b(T)\ng = 255 if f > T*, else 0',
      use: 'Segmenting printed text from paper, separating objects from a background in inspection systems, and any pipeline where a fixed threshold would break when the lighting changes.'
    }
  });

  add({
    id: 'dither', num: 19, cat: 'E', name: 'Floyd–Steinberg Dithering',
    desc: 'Reduce to pure black and white while keeping the perceived tones.',
    filter: 'dither',
    controls: [{ type: 'checkbox', key: 'serpentine', label: 'Serpentine scan', value: false }],
    py: (p) => HEAD +
`# 19. Floyd-Steinberg error diffusion dithering
img = cv2.imread("input.jpg", cv2.IMREAD_GRAYSCALE).astype(np.float32)
h, w = img.shape

for y in range(h):
    reverse = ${p.serpentine ? 'True' : 'False'} and (y % 2 == 1)
    xs = range(w - 1, -1, -1) if reverse else range(w)
    step = -1 if reverse else 1
    for x in xs:
        old = img[y, x]
        new = 255.0 if old >= 128 else 0.0     # quantise to 1 bit
        img[y, x] = new
        err = old - new                        # push the error to unvisited neighbours
        if 0 <= x + step < w:
            img[y, x + step] += err * 7 / 16
        if y + 1 < h:
            if 0 <= x - step < w:
                img[y + 1, x - step] += err * 3 / 16
            img[y + 1, x] += err * 5 / 16
            if 0 <= x + step < w:
                img[y + 1, x + step] += err * 1 / 16

result = np.clip(img, 0, 255).astype(np.uint8)
cv2.imwrite("output_dither.png", result)`,
    edu: {
      definition: 'Dithering reduces an image to a very small number of levels (here pure black and white) while keeping the impression of the original tones.',
      how: 'Each pixel is rounded to the nearest available level, and the rounding error is added to the neighbours that have not been processed yet, using the Floyd–Steinberg weights 7/16 to the right, 3/16 down-left, 5/16 down and 1/16 down-right. Locally the average brightness is preserved, so a mid-grey area becomes a balanced checkerboard that the eye reads as grey. The serpentine option reverses every second row so the error pattern does not line up into visible streaks.',
      formula: 'err = f(x, y) − quantise( f(x, y) )\n\nf(x+1, y)   += 7/16 · err\nf(x−1, y+1) += 3/16 · err\nf(x,   y+1) += 5/16 · err\nf(x+1, y+1) += 1/16 · err',
      use: 'Printing on 1-bit devices, e-ink displays, retro graphics, and any place where a tiny palette has to stand in for a full-tone image.'
    }
  });

  PL.OPS = OPS;
  PL.getOp = (id) => OPS.find((o) => o.id === id) || null;
})();
