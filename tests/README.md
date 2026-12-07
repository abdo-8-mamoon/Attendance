# PIXEL LAB tests

Two independent test layers. Neither is needed to run the app.

## 1. Algorithm tests (no dependencies)

Serve the project and open `tests/algorithm-tests.html`:

```bash
python3 -m http.server 8000
# http://localhost:8000/tests/algorithm-tests.html
```

The page compares every filter against a brute-force reference implementation on deterministic random images:

| Check | Reference |
| --- | --- |
| grayscale | the BT.601 formula, pixel by pixel |
| brightness / scale / complement / solarize | the mathematical definition, including clamping and the divide-by-zero guard |
| blend / subtract | weighted average and absolute difference, plus second-image resizing |
| stretch | output range really becomes 0…255, before/after charts present |
| average filter | explicit box sum over the neighbourhood |
| median filter | explicit sort of the window, 3×3 and 5×5 |
| dilation / erosion | explicit local max / min, square **and** cross elements |
| opening / closing | equality with a manual erode+dilate / dilate+erode pass |
| otsu | threshold lands in the valley of a synthetic bimodal image, output strictly binary |
| dither | output is 1-bit and the mean brightness is preserved |
| registry | 19 operations, 5 categories, 19 filter functions, 19 Python generators, complete theory text |
| immutability | no filter mutates its input `ImageData` |

The page prints `N passed · M failed` and exposes `window.__TEST_RESULTS` for automation.

## 2. End-to-end browser test (optional)

```bash
npm i puppeteer-core
CHROME_PATH=/usr/bin/google-chrome \
BASE_URL=http://127.0.0.1:8000 \
IMAGE_1=./sample1.jpg IMAGE_2=./sample2.jpg \
OUT_DIR=./e2e-out \
node e2e-puppeteer.mjs
```

It drives real Chromium: landing page, upload, all 19 operations through the real controls, all 19 SHOW CODE panels,
undo, reset, zoom, the before/after slider, PNG/JPG download, the camera path, the manifest and service worker, and a
390 px phone viewport. Screenshots and `report.json` are written to `OUT_DIR`.

Bring your own test photos; they are deliberately not shipped in the project archive.
