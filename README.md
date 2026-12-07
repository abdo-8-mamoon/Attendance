# PIXEL LAB — Image Processing Studio

An interactive, installable web studio for the classical digital image processing operations taught in an
undergraduate image processing course. Upload or capture a photo, apply any of **19 operations**, compare the
original and the processed result with a draggable before/after slider, read the algorithm explanation, and open
the matching **Python (OpenCV + NumPy)** implementation with the exact parameters you are using.

Everything runs in the browser. No backend, no upload, no account.

---

## Contents

- [Overview](#overview)
- [Features](#features)
- [The 19 operations](#the-19-operations)
- [Technologies](#technologies)
- [Project structure](#project-structure)
- [Run it locally](#run-it-locally)
- [Deploy on GitHub Pages](#deploy-on-github-pages)
- [Install it as a PWA](#install-it-as-a-pwa)
- [Tests](#tests)
- [Screenshots](#screenshots)
- [Team members](#team-members)
- [Notes and limitations](#notes-and-limitations)

---

## Overview

PIXEL LAB is a university project built as a real product rather than a mockup:

- the image processing is implemented **for real** in JavaScript, operating on `ImageData` pixel buffers with typed arrays;
- every operation has its own controls, its own explanation and its own Python reference implementation;
- the interface is a single-page app with an animated landing page and a three-panel studio (operations, workspace, details);
- the whole thing is a **PWA**: it installs, it opens offline, and it never needs a server.

## Features

**Landing page** — dark premium layout, animated particle field, drifting RGB channels, glassmorphism cards and an
animated reveal of the three team members. The **START** button transitions into the studio.

**Studio**

| Area | What it does |
| --- | --- |
| Left sidebar | All 19 operations grouped into the five course categories, scrollable, fixed |
| Centre workspace | Original / processed canvases, draggable before/after slider, zoom in / fit / reset, dimensions and file info, undo, reset to original |
| Right panel | The operation's controls, a live parameter readout, the result note, histogram charts, the educational tabs and the **SHOW PYTHON CODE** button |

**Input** — file picker, drag and drop onto the workspace, paste from the clipboard, or camera capture through
`getUserMedia`. JPG / PNG / WEBP are accepted. A clear message appears when the camera is unavailable (no device,
permission denied, or the page is not served over HTTPS).

**Output** — download the current result as PNG (lossless) or JPG, or download the Python file straight from the code
viewer. Operations always apply to the *current* result so they chain, and a "Start from original" switch applies the
next operation to the untouched original instead. The original is never overwritten.

**Educational** — for every operation: definition, how it works, the mathematical formula, practical use, and the
Python code.

**PWA** — `manifest.json`, a service worker that caches the application shell, real icons (including a maskable one),
an Install App button wired to `beforeinstallprompt`, and a standalone display mode.

## The 19 operations

| # | Category | Operation | Controls |
| --- | --- | --- | --- |
| 1 | A — Point operations | RGB → Grayscale | luminance / average / lightness |
| 2 | A | Brightness (add / subtract) | offset −150…+150 |
| 3 | A | Multiplication / Division | mode + factor 0.1…3 (division by zero guarded) |
| 4 | A | Complement (negative) | — |
| 5 | A | Solarization | threshold 0…255 |
| 6 | B — Histogram operations | Histogram | RGB + grayscale charts |
| 7 | B | Image blending | second image + alpha 0…1 |
| 8 | B | Image subtraction | second image + absolute / clipped |
| 9 | B | Histogram stretching | min–max / percentile + clip % |
| 10 | C — Filtering | Average filter | 3×3 … 11×11 |
| 11 | C | Gaussian filter | kernel 3×3 … 15×15 + sigma |
| 12 | C | Salt & pepper noise | density % + new sample |
| 13 | C | Median filter | 3×3 … 9×9 |
| 14 | D — Morphology | Dilation | element size + square / cross |
| 15 | D | Erosion | element size + square / cross |
| 16 | D | Opening (erode → dilate) | element size + square / cross |
| 17 | D | Closing (dilate → erode) | element size + square / cross |
| 18 | E — Advanced | Otsu thresholding | computed threshold shown, optional invert |
| 19 | E | Floyd–Steinberg dithering | classic / serpentine scan |

Morphological operations are defined on sets of pixels, so the app converts the picture to grayscale intensity and
operates on that single channel; the panel says so.

## Technologies

- **HTML5** semantic markup, **CSS3** custom properties, grid, glassmorphism, keyframe animation
- **JavaScript (ES6+)** — classic scripts, no build step, no framework, no dependencies
- **Canvas 2D API** + **`ImageData`** / `Uint8ClampedArray` / `Float32Array` for the pixel work
- **Service Worker** + **Web App Manifest** for the PWA
- **`getUserMedia`** for camera capture
- **Python 3** with **OpenCV** and **NumPy** for the reference implementations in `python/`

No npm packages are required to run the app. The browser does all the work.

## Project structure

```
pixel-lab/
├── index.html                  # landing page + studio markup
├── manifest.json               # PWA manifest
├── service-worker.js           # app-shell cache
├── README.md
├── assets/
│   └── icons/                  # 192, 512, maskable 512, favicon
├── css/
│   ├── base.css                # design tokens, buttons, switches, modals, toast
│   ├── landing.css             # animated landing page
│   └── app.css                 # studio layout and responsive rules
├── js/
│   ├── filters/
│   │   ├── core.js             # shared pixel helpers (luma, convolution, morphology)
│   │   ├── point.js            # 1–5   point operations
│   │   ├── histogram.js        # 6–9   histogram operations
│   │   ├── spatial.js          # 10–13 filtering
│   │   ├── morphology.js       # 14–17 morphological operations
│   │   └── advanced.js         # 18–19 Otsu and dithering
│   ├── ops.js                  # operation registry: controls, Python code, theory
│   └── app.js                  # UI controller: state, history, zoom, code viewer, PWA
├── python/
│   ├── main_demo.py            # runs every operation from the command line
│   ├── requirements.txt
│   └── filters/                # the same 19 operations in OpenCV + NumPy
├── tests/
│   ├── algorithm-tests.html    # in-browser tests against brute-force references
│   ├── e2e-puppeteer.mjs       # optional end-to-end browser test
│   └── README.md
└── docs/screenshots/           # screenshots used in this README
```

Every path in the project is **relative**, so the app works from a subdirectory such as
`https://username.github.io/pixel-lab/`.

## Run it locally

The app is static, but a service worker and the camera need a real origin, so serve the folder instead of opening the
file directly.

```bash
# any static server works
python3 -m http.server 8000
# then open http://localhost:8000
```

or

```bash
npx serve .
```

`http://localhost` counts as a secure context, so the camera and the service worker work there without HTTPS.

Running the Python reference code:

```bash
cd python
pip install -r requirements.txt
python main_demo.py path/to/photo.jpg     # writes ./output/*.png
python main_demo.py --self-test           # synthesises a test image
```

## Deploy on GitHub Pages

1. Create a repository and push the **contents of this folder** (so that `index.html` is at the repository root).
2. In the repository go to **Settings → Pages**.
3. Under *Build and deployment*, choose **Deploy from a branch**, branch `main`, folder `/ (root)`, then **Save**.
4. Wait for the deployment, then open `https://<username>.github.io/<repository>/`.

Because every link is relative (`css/app.css`, `js/app.js`, `./service-worker.js`), the app also works when it is
served from a subdirectory. If you later rename the repository, no code changes are needed.

If you prefer GitHub Actions, the standard *Static HTML* workflow works unchanged: the project has no build step.

## Install it as a PWA

1. Serve the app over **HTTPS** (GitHub Pages does this for you) or from `http://localhost`.
2. Open it in Chrome, Edge or Samsung Internet on Android, or Chrome / Edge on desktop.
3. Click the **Install App** button in the top bar, or use the browser menu → *Install app* / *Add to Home Screen*.
4. The app opens in its own window, without browser chrome, and the shell is cached for offline use.

Notes:

- Service workers, the install prompt and `getUserMedia` **require a secure context**. On plain `http://` (other than
  localhost) the browser disables all three, and the app shows a message explaining it.
- On iOS the install path is Safari → Share → *Add to Home Screen*; the `beforeinstallprompt` button does not exist
  there, and the app tells you to use that menu instead.
- Camera capture also needs permission; if it is denied the app explains what to change instead of failing silently.

## Tests

- `tests/algorithm-tests.html` — opens in a browser and checks every filter against a brute-force reference
  implementation on deterministic random images (median vs sorted window, morphology vs explicit local max/min,
  average vs explicit box sum, Otsu on a bimodal image, dithering mean preservation, and more). It also verifies that
  no filter mutates its input and that all 19 Python generators produce real code.
- `tests/e2e-puppeteer.mjs` — optional end-to-end run in headless Chromium: uploads a photo, applies all 19 operations
  through the real controls, opens all 19 code panels, and exercises undo, reset, zoom, the before/after slider,
  PNG/JPG download, the camera path, the manifest and service worker, plus a phone-sized viewport.

See `tests/README.md` for the exact commands.

## Screenshots

**Landing page**

![Landing page](docs/screenshots/landing.jpg)

**Studio with a filter applied**

![Studio](docs/screenshots/dashboard.jpg)

**Python code viewer**

![Python code viewer](docs/screenshots/code.jpg)

**Phone layout**

<img src="docs/screenshots/mobile.jpg" alt="Mobile layout" width="280" />

## Team members

- **Abdelrahman Mamoon**
- **Abdelrahman Elhoshy**
- **Yousef Hamed**

## Notes and limitations

- **No backend.** All processing happens in the browser, which is also why the app deploys to GitHub Pages without any
  server configuration.
- **Large images are downscaled.** Anything above 2600 px on its longest side is resized on import to keep the typed
  arrays inside a safe memory budget; the workspace shows the original dimensions when this happens.
- **Morphology outputs grayscale.** Dilation, erosion, opening and closing are single-channel operations, so the result
  is grayscale even if the input was colour.
- **Blend and subtract resize the second image.** Pixel-wise arithmetic needs matching grids, so a second image with a
  different size is scaled and centre-cropped to the first one, and the panel reports it.
- **Histogram is a measurement.** Operation 6 draws charts and does not change the image, so it does not add a step to
  the undo history.
- **Division by zero** in operation 3 is guarded by substituting a small positive factor (0.05) instead of producing
  undefined values; the panel reports it.
- **Performance.** Every filter runs on the main thread with a loading indicator. The median filter uses a sliding
  histogram, which keeps it fast even at 9×9, but very large images plus a large kernel will still take a moment.

## License

MIT — free to use for coursework, teaching and demos.
