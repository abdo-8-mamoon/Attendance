/**
 * PIXEL LAB — end-to-end browser test.
 *
 * Drives a real Chromium over the served project: loads the landing page,
 * uploads a photo, runs all 19 operations through the real UI controls,
 * opens every Python code panel, checks undo / reset / zoom / compare /
 * download, then repeats the layout checks at a phone viewport.
 *
 *   npm i puppeteer-core
 *   CHROME_PATH=/usr/bin/google-chrome node e2e-puppeteer.mjs
 *
 * Environment:
 *   BASE_URL   default http://127.0.0.1:8123
 *   IMAGE_1    first test photo   IMAGE_2   second photo (blend / subtract)
 *   OUT_DIR    screenshots + report.json
 */
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8123';
const OUT = process.env.OUT_DIR || './e2e-out';
const IMG1 = process.env.IMAGE_1 || './sample1.jpg';
const IMG2 = process.env.IMAGE_2 || './sample2.jpg';
const DL = path.join(OUT, 'downloads');

fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(DL, { recursive: true });

const report = { startedAt: new Date().toISOString(), base: BASE, ops: [], checks: [], consoleErrors: [], pageErrors: [], failedRequests: [] };
const shot = (page, name) => page.screenshot({ path: path.join(OUT, name + '.png') });

const CASES = [
  { id: 'grayscale', values: { method: 'luminance' }, token: '0.299', param: null },
  { id: 'brightness', values: { amount: 60 }, token: 'offset', param: '60' },
  { id: 'scale', values: { mode: 'multiply', factor: 1.4 }, token: 'factor', param: '1.40' },
  { id: 'complement', values: {}, token: '255 - img', param: null },
  { id: 'solarize', values: { threshold: 110 }, token: 'threshold', param: '110' },
  { id: 'histogram', values: {}, token: 'calcHist', param: null, analysis: true },
  { id: 'blend', values: { alpha: 0.5 }, token: 'addWeighted', param: '0.50', needsSecond: true },
  { id: 'subtract', values: { mode: 'absolute' }, token: 'np.abs', param: null, needsSecond: true },
  { id: 'stretch', values: { mode: 'percentile', clip: 2 }, token: 'percentile', param: '2.0' },
  { id: 'average', values: { kernel: '5' }, token: 'filter2D', param: '5' },
  { id: 'gaussian', values: { kernel: '7', sigma: 2.5 }, token: 'GaussianBlur', param: '2.5' },
  { id: 'saltpepper', values: { density: 8 }, token: 'default_rng', param: '0.080' },
  { id: 'median', values: { kernel: '3' }, token: 'medianBlur', param: '3' },
  { id: 'dilation', values: { size: '5' }, token: 'cv2.dilate', param: '5' },
  { id: 'erosion', values: { size: '5' }, token: 'cv2.erode', param: '5' },
  { id: 'opening', values: { size: '5' }, token: 'MORPH_OPEN', param: '5' },
  { id: 'closing', values: { size: '5' }, token: 'MORPH_CLOSE', param: '5' },
  { id: 'otsu', values: {}, token: 'THRESH_OTSU', param: null },
  { id: 'dither', values: { serpentine: true }, token: '7 / 16', param: null, fromOriginal: true }
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitIdle(page) {
  await page.waitForFunction(() => {
    const l = document.getElementById('loader');
    return !l || l.hidden === true;
  }, { timeout: 30000 });
  await sleep(120);
}

async function pixelHash(page) {
  return page.evaluate(() => {
    const img = window.PL.app.state.current;
    if (!img) return null;
    let h = 0;
    const d = img.data;
    for (let i = 0; i < d.length; i += 11) h = (h * 31 + d[i]) | 0;
    return h + ':' + img.width + 'x' + img.height;
  });
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--font-render-hinting=none']
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  const cdp = await page.createCDPSession();
  await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: DL });

  page.on('console', (m) => { if (m.type() === 'error') report.consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => report.pageErrors.push(String(e)));
  page.on('requestfailed', (r) => report.failedRequests.push(r.url() + ' :: ' + (r.failure() && r.failure().errorText)));

  /* ---------------- landing ---------------- */
  await page.goto(BASE + '/index.html', { waitUntil: 'networkidle2' });
  await sleep(1400);
  const landing = await page.evaluate(() => ({
    title: document.querySelector('.hero-title').innerText.replace(/\s+/g, ' ').trim(),
    sub: document.querySelector('.hero-sub').innerText.trim(),
    team: Array.from(document.querySelectorAll('.team-list li')).map((li) => li.innerText.trim()),
    startVisible: !!document.getElementById('startBtn').offsetParent
  }));
  report.checks.push({ name: 'landing content', pass: landing.title === 'PIXEL LAB' && /Explore the World of Digital Image Processing/.test(landing.sub) && landing.team.length === 3 && landing.startVisible, detail: JSON.stringify(landing) });
  await shot(page, '01-landing-desktop');
  await page.screenshot({ path: path.join(OUT, '01b-landing-full.png'), fullPage: true });

  /* ---------------- start + upload ---------------- */
  await page.click('#startBtn');
  await page.waitForSelector('#app:not([hidden])', { timeout: 8000 });
  await shot(page, '02-dashboard-empty');

  const input = await page.$('#fileInput');
  await input.uploadFile(path.resolve(IMG1));
  await page.waitForFunction(() => window.PL.app.state.original !== null, { timeout: 15000 });
  await waitIdle(page);
  const loaded = await page.evaluate(() => ({
    w: PL.app.state.original.width, h: PL.app.state.original.height,
    boardVisible: !document.getElementById('board').hidden,
    meta: document.getElementById('stageMeta').textContent
  }));
  report.checks.push({ name: 'image upload + empty state swap', pass: loaded.boardVisible && loaded.w > 0, detail: JSON.stringify(loaded) });
  report.image = loaded;

  /* ---------------- all 19 operations ---------------- */
  for (const c of CASES) {
    const entry = { id: c.id, ok: false };
    const before = await pixelHash(page);

    await page.evaluate((id) => {
      document.querySelector('.op-btn[data-op="' + id + '"]').click();
    }, c.id);

    if (c.fromOriginal) {
      await page.evaluate(() => {
        const cb = document.getElementById('fromOriginal');
        cb.checked = true;
        cb.dispatchEvent(new Event('change', { bubbles: true }));
      });
    }

    if (c.needsSecond) {
      const second = await page.$('#ctl-second');
      if (!second) { entry.error = 'no second-image control'; report.ops.push(entry); continue; }
      await second.uploadFile(path.resolve(IMG2));
      await sleep(500);
    }

    await page.evaluate((values) => {
      Object.entries(values).forEach(([key, val]) => {
        const inp = document.getElementById('ctl-' + key);
        if (!inp) return;
        if (inp.type === 'range') { inp.value = String(val); inp.dispatchEvent(new Event('input', { bubbles: true })); }
        else if (inp.tagName === 'SELECT') { inp.value = String(val); inp.dispatchEvent(new Event('change', { bubbles: true })); }
        else if (inp.type === 'checkbox') { inp.checked = !!val; inp.dispatchEvent(new Event('change', { bubbles: true })); }
      });
    }, c.values);

    await page.click('#applyBtn');
    await waitIdle(page);
    const after = await pixelHash(page);
    if (c.fromOriginal) {
      await page.evaluate(() => {
        const cb = document.getElementById('fromOriginal');
        cb.checked = false;
        cb.dispatchEvent(new Event('change', { bubbles: true }));
      });
    }

    const ui = await page.evaluate(() => ({
      note: document.getElementById('note').hidden ? '' : document.getElementById('note').innerText.trim(),
      charts: document.getElementById('charts').hidden ? 0 : document.querySelectorAll('#charts canvas').length,
      opName: document.getElementById('opName').innerText.trim(),
      history: document.getElementById('historyChips').innerText.trim()
    }));

    entry.imageChanged = before !== after;
    entry.charts = ui.charts;
    entry.note = ui.note.slice(0, 140);

    if (c.analysis) {
      entry.ok = ui.charts >= 4 && ui.note.length > 10 && before === after;
    } else {
      entry.ok = entry.imageChanged && ui.note.length > 5;
    }

    // SHOW CODE panel
    await page.click('#showCodeBtn');
    await page.waitForSelector('#codeModal:not([hidden])', { timeout: 5000 });
    const code = await page.evaluate(() => ({
      text: document.getElementById('codeBody').innerText,
      title: document.getElementById('codeTitle').innerText,
      spans: document.querySelectorAll('#codeBody span').length
    }));
    entry.codeOk = /import cv2/.test(code.text) && code.text.includes(c.token) && code.spans > 5 && (!c.param || code.text.includes(c.param));
    entry.codeChars = code.text.length;
    if (!entry.codeOk) entry.codeMissing = { token: c.token, param: c.param, head: code.text.slice(0, 200) };
    if (c.id === 'gaussian') { await sleep(700); await shot(page, '04-code-modal'); }
    await page.click('#collapseCodeBtn');
    await page.waitForFunction(() => document.getElementById('codeModal').hidden, { timeout: 4000 });

    if (c.id === 'histogram') await shot(page, '05-histogram-charts');
    if (c.id === 'median') await shot(page, '03-dashboard-filtered');
    report.ops.push(entry);
  }

  /* ---------------- workspace controls ---------------- */
  await page.evaluate(() => document.querySelector('.op-btn[data-op="gaussian"]').click());
  await page.click('#applyBtn');
  await waitIdle(page);
  const hashBeforeUndo = await pixelHash(page);
  await page.click('#undoBtn');
  await sleep(250);
  const hashAfterUndo = await pixelHash(page);
  report.checks.push({ name: 'undo restores the previous image', pass: hashBeforeUndo !== hashAfterUndo, detail: hashBeforeUndo + ' -> ' + hashAfterUndo });

  await page.click('#resetOriginalBtn');
  await sleep(250);
  const resetOk = await page.evaluate(() => {
    const a = PL.app.state.original.data, b = PL.app.state.current.data;
    for (let i = 0; i < a.length; i += 97) if (a[i] !== b[i]) return false;
    return true;
  });
  report.checks.push({ name: 'reset to original', pass: resetOk, detail: 'current buffer equals the original buffer' });

  const zoom = await page.evaluate(async () => {
    const before = document.getElementById('zoomVal').innerText;
    document.getElementById('zoomIn').click();
    const afterIn = document.getElementById('zoomVal').innerText;
    document.getElementById('zoomIn').click();
    const afterTwo = document.getElementById('zoomVal').innerText;
    document.getElementById('zoomFit').click();
    const fitted = document.getElementById('zoomVal').innerText;
    document.getElementById('zoomReset').click();
    return { before, afterIn, afterTwo, fitted, frame: document.getElementById('canvasFrame').style.width };
  });
  report.checks.push({ name: 'zoom in / fit / reset', pass: zoom.afterIn !== zoom.before && zoom.afterTwo !== zoom.afterIn && zoom.fitted === zoom.before, detail: JSON.stringify(zoom) });

  const compare = await page.evaluate(() => {
    const slider = document.getElementById('baSlider');
    slider.value = '20';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    const clip = document.getElementById('cAfter').style.clipPath;
    const line = document.getElementById('baLine').style.left;
    document.getElementById('compareToggle').checked = false;
    document.getElementById('compareToggle').dispatchEvent(new Event('change', { bubbles: true }));
    const off = document.getElementById('canvasFrame').classList.contains('compare-off');
    document.getElementById('compareToggle').checked = true;
    document.getElementById('compareToggle').dispatchEvent(new Event('change', { bubbles: true }));
    return { clip, line, off };
  });
  report.checks.push({ name: 'before/after slider + compare toggle', pass: /20%/.test(compare.clip) && compare.line === '20%' && compare.off, detail: JSON.stringify(compare) });

  /* ---------------- downloads ---------------- */
  await page.click('#downloadBtn');
  await page.click('#downloadMenu button[data-fmt="png"]');
  await sleep(900);
  await page.click('#downloadBtn');
  await page.click('#downloadMenu button[data-fmt="jpg"]');
  await sleep(900);
  const files = fs.readdirSync(DL).filter((f) => !f.endsWith('.crdownload'));
  const png = files.find((f) => f.endsWith('.png'));
  const jpg = files.find((f) => f.endsWith('.jpg'));
  report.checks.push({
    name: 'download PNG + JPG',
    pass: !!(png && jpg) && fs.statSync(path.join(DL, png)).size > 5000 && fs.statSync(path.join(DL, jpg)).size > 5000,
    detail: files.map((f) => f + ' ' + fs.statSync(path.join(DL, f)).size + 'B').join(', ')
  });

  /* ---------------- camera ---------------- */
  const cam = await page.evaluate(async () => {
    document.getElementById('cameraBtn').click();
    await new Promise((r) => setTimeout(r, 1200));
    const modal = !document.getElementById('cameraModal').hidden;
    const err = document.getElementById('camError').hidden ? '' : document.getElementById('camError').innerText;
    const shootable = !document.getElementById('camShoot').disabled;
    if (shootable) {
      document.getElementById('camShoot').click();
      await new Promise((r) => setTimeout(r, 500));
    }
    const closed = document.getElementById('cameraModal').hidden;
    return { modal, err, shootable, closed };
  });
  report.checks.push({ name: 'camera modal opens and either captures or explains', pass: cam.modal && (cam.shootable || cam.err.length > 10), detail: JSON.stringify(cam) });

  /* ---------------- PWA ---------------- */
  const pwa = await page.evaluate(async () => {
    const link = document.querySelector('link[rel="manifest"]');
    let manifestOk = false, manifestName = '';
    try {
      const res = await fetch(link.href);
      const json = await res.json();
      manifestOk = !!json.icons && json.icons.length >= 3 && json.display === 'standalone';
      manifestName = json.name;
    } catch (e) { manifestName = 'fetch failed: ' + e.message; }
    let swState = 'unsupported';
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      swState = reg ? (reg.active ? 'active' : 'registered') : 'none';
    }
    return { manifestOk, manifestName, swState };
  });
  report.checks.push({ name: 'PWA manifest + service worker', pass: pwa.manifestOk && (pwa.swState === 'active' || pwa.swState === 'registered'), detail: JSON.stringify(pwa) });

  /* ---------------- theme toggle ---------------- */
  const theme = await page.evaluate(() => {
    const before = document.documentElement.getAttribute('data-theme');
    document.getElementById('themeBtn').click();
    const after = document.documentElement.getAttribute('data-theme');
    document.getElementById('themeBtn').click();
    return { before, after };
  });
  report.checks.push({ name: 'theme toggle', pass: theme.before !== theme.after, detail: JSON.stringify(theme) });

  /* ---------------- mobile ---------------- */
  const mobile = await browser.newPage();
  await mobile.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  mobile.on('pageerror', (e) => report.pageErrors.push('mobile: ' + String(e)));
  await mobile.goto(BASE + '/index.html', { waitUntil: 'networkidle2' });
  await sleep(1200);
  await shot(mobile, '06-landing-mobile');
  const overflowX = await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  await mobile.click('#startBtn');
  await mobile.waitForSelector('#app:not([hidden])');
  const mInput = await mobile.$('#fileInput');
  await mInput.uploadFile(path.resolve(IMG1));
  await mobile.waitForFunction(() => window.PL.app.state.original !== null, { timeout: 15000 });
  await mobile.evaluate(() => document.querySelector('.op-btn[data-op="otsu"]').click());
  await mobile.click('#applyBtn');
  await waitIdle(mobile);
  await sleep(3200);                       // let the toast clear before the screenshot
  await shot(mobile, '07-dashboard-mobile');
  const drawer = await mobile.evaluate(async () => {
    document.getElementById('menuBtn').click();
    await new Promise((r) => setTimeout(r, 400));
    const open = document.getElementById('sidebar').classList.contains('open');
    return { open, scrim: !document.getElementById('scrim').hidden };
  });
  await shot(mobile, '08-drawer-mobile');
  report.checks.push({ name: 'mobile layout, drawer and no horizontal overflow', pass: overflowX && drawer.open && drawer.scrim, detail: JSON.stringify({ overflowX, drawer }) });

  /* ---------------- algorithm tests page ---------------- */
  const algo = await browser.newPage();
  algo.on('pageerror', (e) => report.pageErrors.push('algorithm-tests: ' + String(e)));
  await algo.goto(BASE + '/tests/algorithm-tests.html', { waitUntil: 'networkidle2' });
  await algo.waitForFunction(() => window.__TESTS_DONE === true, { timeout: 60000 });
  report.algorithms = await algo.evaluate(() => window.__TEST_RESULTS);
  await algo.setViewport({ width: 1100, height: 1400 });
  await shot(algo, '09-algorithm-tests');

  /* ---------------- verdict ---------------- */
  const opsPassed = report.ops.filter((o) => o.ok && o.codeOk).length;
  report.summary = {
    operationsPassed: opsPassed + '/' + report.ops.length,
    checksPassed: report.checks.filter((c) => c.pass).length + '/' + report.checks.length,
    algorithmTests: report.algorithms.passed + '/' + report.algorithms.total,
    consoleErrors: report.consoleErrors.length,
    pageErrors: report.pageErrors.length,
    failedRequests: report.failedRequests.length
  };
  report.finishedAt = new Date().toISOString();
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.summary, null, 2));
  if (report.pageErrors.length) console.log('PAGE ERRORS:', report.pageErrors.slice(0, 5));
  if (report.consoleErrors.length) console.log('CONSOLE ERRORS:', report.consoleErrors.slice(0, 5));
  if (report.failedRequests.length) console.log('FAILED REQUESTS:', report.failedRequests.slice(0, 5));
  const failedOps = report.ops.filter((o) => !o.ok || !o.codeOk);
  if (failedOps.length) console.log('FAILED OPS:', JSON.stringify(failedOps, null, 2));
  const failedChecks = report.checks.filter((c) => !c.pass);
  if (failedChecks.length) console.log('FAILED CHECKS:', JSON.stringify(failedChecks, null, 2));
} finally {
  await browser.close();
}
