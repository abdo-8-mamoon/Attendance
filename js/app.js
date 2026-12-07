/* ============================================================
   PIXEL LAB — app.js
   UI controller: landing page, studio, image pipeline, history,
   code viewer, PWA hooks and camera capture.
   ============================================================ */
(function () {
  'use strict';

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const MAX_DIM = 2600;          // images are downscaled beyond this for memory safety
  const MAX_HISTORY = 8;

  const state = {
    original: null,
    current: null,
    history: [],
    opHistory: [],
    second: null,
    secondName: '',
    activeOp: null,
    params: {},
    zoom: 1,
    fitScale: 1,
    compare: true,
    baPos: 50,
    eduTab: 'definition',
    fileInfo: null,
    busy: false
  };

  const el = {};

  /* ------------------------------------------------ boot */
  function init() {
    [
      'landing', 'app', 'fxCanvas', 'startBtn', 'themeBtnLanding', 'themeBtn', 'installBtn', 'installBtnLanding',
      'opNav', 'opCount', 'panel', 'panelEmpty', 'panelBody', 'replaceBtn', 'opNum', 'opName', 'opCat', 'opDesc', 'controls',
      'applyBtn', 'fromOriginal', 'note', 'charts', 'eduTabs', 'eduBody', 'showCodeBtn',
      'dropzone', 'board', 'canvasFrame', 'cBefore', 'cAfter', 'baLine', 'baSlider', 'compareToggle',
      'fileInput', 'pickBtn', 'cameraBtn', 'loader', 'loaderText', 'stageMeta', 'fileChip',
      'zoomIn', 'zoomOut', 'zoomFit', 'zoomReset', 'zoomVal', 'undoBtn', 'resetOriginalBtn',
      'historyChips', 'homeBtn', 'resetBtn', 'downloadBtn', 'downloadMenu', 'menuBtn', 'sidebar', 'scrim',
      'codeModal', 'codeBody', 'codeTitle', 'codeSub', 'codeParams', 'copyCodeBtn', 'downloadCodeBtn', 'collapseCodeBtn',
      'cameraModal', 'camVideo', 'camShoot', 'camClose', 'camCancel', 'camError', 'toast', 'closePanel', 'viewer'
    ].forEach((id) => { el[id] = document.getElementById(id); });

    buildNav();
    wireEvents();
    applyTheme(localStorage.getItem('pl-theme') || 'dark');
    startParticles();
    registerServiceWorker();
    exposeApi();
  }

  /* ------------------------------------------------ navigation */
  function buildNav() {
    const nav = el.opNav;
    nav.innerHTML = '';
    PL.CATEGORIES.forEach((cat) => {
      const group = document.createElement('div');
      group.className = 'nav-group';
      group.dataset.cat = cat.id;
      const h = document.createElement('h4');
      h.innerHTML = '<span class="gdot"></span>' + cat.title;
      group.appendChild(h);
      PL.OPS.filter((o) => o.cat === cat.id).forEach((op) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'op-btn';
        b.dataset.op = op.id;
        b.title = op.name;
        b.innerHTML = '<span class="n">' + String(op.num).padStart(2, '0') + '</span><span class="label">' + op.name + '</span>';
        b.addEventListener('click', () => selectOp(op.id));
        group.appendChild(b);
      });
      nav.appendChild(group);
    });
    el.opCount.textContent = String(PL.OPS.length);
  }

  function selectOp(id) {
    const op = PL.getOp(id);
    if (!op) return;
    state.activeOp = op;
    state.eduTab = 'definition';
    $$('.op-btn', el.opNav).forEach((b) => b.classList.toggle('active', b.dataset.op === id));
    el.panelEmpty.hidden = true;
    el.panelBody.hidden = false;
    el.opNum.textContent = String(op.num).padStart(2, '0');
    el.opName.textContent = op.name;
    el.opCat.textContent = categoryTitle(op.cat);
    el.opDesc.textContent = op.desc;
    el.applyBtn.textContent = op.id === 'histogram' ? 'Compute' : 'Apply';
    el.note.hidden = true;
    el.note.className = 'note';
    el.charts.hidden = true;
    el.charts.innerHTML = '';
    renderControls(op);
    renderEdu();
    el.panel.scrollTop = 0;
    if (window.matchMedia('(max-width: 1180px)').matches) closeSidebar();
    if (window.matchMedia('(max-width: 1180px)').matches) {
      el.panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function categoryTitle(id) {
    const c = PL.CATEGORIES.find((x) => x.id === id);
    return c ? c.title : '';
  }

  /* ------------------------------------------------ controls */
  function paramStore(op) {
    if (!state.params[op.id]) {
      const p = {};
      op.controls.forEach((c) => {
        if (c.type === 'button') return;
        p[c.key] = c.value !== undefined ? c.value : (c.type === 'checkbox' ? false : '');
      });
      state.params[op.id] = p;
    }
    return state.params[op.id];
  }

  function renderControls(op) {
    const store = paramStore(op);
    if (op.id === 'saltpepper' && !store.seed) store.seed = 1337;
    const box = el.controls;
    box.innerHTML = '';

    op.controls.forEach((c) => {
      const wrap = document.createElement('div');
      wrap.className = 'control';
      wrap.dataset.key = c.key;

      if (c.type === 'slider') {
        const val = Number(store[c.key]);
        wrap.innerHTML =
          '<div class="control-top"><label for="ctl-' + c.key + '">' + c.label + '</label>' +
          '<span class="control-val" id="val-' + c.key + '">' + (c.fmt ? c.fmt(val) : val) + '</span></div>';
        const input = document.createElement('input');
        input.type = 'range';
        input.id = 'ctl-' + c.key;
        input.min = c.min; input.max = c.max; input.step = c.step; input.value = val;
        input.addEventListener('input', () => {
          store[c.key] = Number(input.value);
          $('#val-' + c.key, wrap).textContent = c.fmt ? c.fmt(Number(input.value)) : input.value;
          paintRange(input);
        });
        wrap.appendChild(input);
        paintRange(input);
      } else if (c.type === 'select') {
        wrap.innerHTML = '<div class="control-top"><label for="ctl-' + c.key + '">' + c.label + '</label></div>';
        const sel = document.createElement('select');
        sel.id = 'ctl-' + c.key;
        c.options.forEach((o) => {
          const opt = document.createElement('option');
          opt.value = o.v; opt.textContent = o.t;
          if (String(store[c.key]) === String(o.v)) opt.selected = true;
          sel.appendChild(opt);
        });
        sel.addEventListener('change', () => { store[c.key] = sel.value; });
        wrap.appendChild(sel);
      } else if (c.type === 'checkbox') {
        const label = document.createElement('label');
        label.className = 'switch';
        label.innerHTML = '<input type="checkbox" id="ctl-' + c.key + '"' + (store[c.key] ? ' checked' : '') + '><span></span>' + c.label;
        const cb = $('input', label);
        cb.addEventListener('change', () => { store[c.key] = cb.checked; });
        wrap.appendChild(label);
      } else if (c.type === 'file') {
        wrap.innerHTML =
          '<div class="control-top"><span class="control-label">' + c.label + '</span></div>' +
          '<div class="control-file"><img class="thumb" id="thumb-' + c.key + '" alt="" hidden>' +
          '<span class="file-name" id="name-' + c.key + '">No image selected</span></div>';
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/*';
        input.id = 'ctl-' + c.key;
        input.style.marginTop = '8px';
        input.addEventListener('change', () => {
          if (input.files && input.files[0]) loadSecondImage(input.files[0]);
        });
        wrap.appendChild(input);
      } else if (c.type === 'button') {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn btn-ghost btn-sm';
        b.textContent = c.label;
        b.id = 'btn-' + c.key;
        b.addEventListener('click', () => {
          if (c.key === 'reseed') {
            store.seed = Math.floor(Math.random() * 900000) + 1000;
            toast('New noise sample: seed ' + store.seed);
            applyActive();
          }
        });
        wrap.appendChild(b);
      }
      box.appendChild(wrap);
    });

    if (op.id === 'blend' || op.id === 'subtract') refreshSecondPreview();
    refreshVisibility(op, store);
  }

  /** Controls can declare visibleIf(params); hide the ones that do not apply. */
  function refreshVisibility(op, store) {
    op.controls.forEach((c) => {
      if (!c.visibleIf) return;
      const wrap = el.controls.querySelector('.control[data-key="' + c.key + '"]');
      if (wrap) wrap.hidden = !c.visibleIf(store);
    });
  }

  function paintRange(input) {
    const min = Number(input.min), max = Number(input.max), v = Number(input.value);
    const pct = ((v - min) / (max - min)) * 100;
    input.style.setProperty('--fill', pct + '%');
  }

  function refreshSecondPreview() {
    const thumb = document.getElementById('thumb-second');
    const name = document.getElementById('name-second');
    if (!thumb || !name) return;
    if (state.second) {
      thumb.hidden = false;
      thumb.src = PL.util.toCanvas(PL.util.fitTo(state.second, 90, 90)).toDataURL('image/jpeg', 0.8);
      name.textContent = state.secondName + ' · ' + state.second.width + '×' + state.second.height;
    } else {
      thumb.hidden = true;
      name.textContent = 'No image selected';
    }
  }

  /* ------------------------------------------------ education */
  function renderEdu() {
    const op = state.activeOp;
    if (!op) return;
    $$('#eduTabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === state.eduTab));
    const text = op.edu[state.eduTab] || '';
    let html;
    if (state.eduTab === 'formula') {
      html = '<div class="formula">' + escapeHtml(text) + '</div>';
    } else {
      html = text.split('\n\n').map((para) => '<p>' + escapeHtml(para) + '</p>').join('');
    }
    el.eduBody.innerHTML = html;
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  /* ------------------------------------------------ image loading */
  function loadImageFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type) && !/\.(png|jpe?g|webp|bmp|gif)$/i.test(file.name)) {
      toast('That file is not an image.', 'err');
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      let w = img.naturalWidth, h = img.naturalHeight;
      const scale = Math.min(1, MAX_DIM / Math.max(w, h));
      w = Math.max(1, Math.round(w * scale));
      h = Math.max(1, Math.round(h * scale));
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      setImage(ctx.getImageData(0, 0, w, h), {
        name: file.name,
        size: file.size,
        type: file.type || 'image/*',
        origW: img.naturalWidth,
        origH: img.naturalHeight,
        scaled: scale < 1
      });
    };
    img.onerror = () => { URL.revokeObjectURL(url); toast('Could not decode that image.', 'err'); };
    img.src = url;
  }

  function setImage(imageData, info) {
    state.original = PL.util.clone(imageData);
    state.current = PL.util.clone(imageData);
    state.history = [];
    state.opHistory = [];
    state.fileInfo = info;
    state.zoom = 1;
    el.dropzone.hidden = true;
    el.board.hidden = false;
    el.fileChip.hidden = false;
    el.fileChip.textContent = info.name + ' · ' + info.origW + '×' + info.origH +
      (info.size ? ' · ' + (info.size / 1024).toFixed(0) + ' KB' : '');
    el.undoBtn.disabled = true;
    el.resetOriginalBtn.disabled = false;
    render();
    toast('Image loaded: ' + info.name, 'ok');
  }

  function loadSecondImage(file) {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      let w = img.naturalWidth, h = img.naturalHeight;
      const scale = Math.min(1, MAX_DIM / Math.max(w, h));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * scale));
      c.height = Math.max(1, Math.round(h * scale));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      state.second = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      state.secondName = file.name;
      refreshSecondPreview();
      toast('Second image ready: ' + file.name, 'ok');
    };
    img.onerror = () => { URL.revokeObjectURL(url); toast('Could not decode the second image.', 'err'); };
    img.src = url;
  }

  /* ------------------------------------------------ apply */
  async function applyActive() {
    const op = state.activeOp;
    if (!op || state.busy) return;
    if (!state.original) {
      toast('Load an image first.', 'err');
      el.dropzone.classList.add('drag');
      setTimeout(() => el.dropzone.classList.remove('drag'), 700);
      return;
    }
    const store = paramStore(op);
    const params = Object.assign({}, store);
    const filter = PL.filters[op.filter];
    if (!filter) { toast('This operation is not available.', 'err'); return; }

    state.busy = true;
    showLoader(op.id === 'histogram' ? 'Measuring…' : 'Processing ' + op.name + '…');
    await nextFrame();
    await nextFrame();

    let result;
    try {
      const src = el.fromOriginal.checked ? PL.util.clone(state.original) : state.current;
      result = filter(src, params, { second: state.second });
    } catch (err) {
      hideLoader();
      state.busy = false;
      console.error(err);
      toast('Operation failed: ' + err.message, 'err');
      return;
    }

    if (result && result.error) {
      hideLoader();
      state.busy = false;
      el.note.hidden = false;
      el.note.className = 'note warn';
      el.note.innerHTML = '<b>' + escapeHtml(result.error) + '</b>';
      toast(result.error, 'err');
      return;
    }

    if (result && result.out) {
      pushHistory(op.name);
      state.current = result.out;
      state.opHistory.push({ name: op.name, at: Date.now() });
    } else if (op.id === 'histogram') {
      state.opHistory.push({ name: op.name, at: Date.now() });
    }

    if (result && result.note) {
      el.note.hidden = false;
      el.note.className = 'note';
      el.note.innerHTML = result.note;
    }
    if (result && result.charts) renderCharts(result.charts);
    else { el.charts.hidden = true; el.charts.innerHTML = ''; }

    render();
    hideLoader();
    state.busy = false;
  }

  function pushHistory(label) {
    if (!state.current) return;
    state.history.push({ label: label, img: PL.util.clone(state.current) });
    if (state.history.length > MAX_HISTORY) state.history.shift();
    el.undoBtn.disabled = false;
  }

  function undo() {
    if (!state.history.length) return;
    const last = state.history.pop();
    state.current = last.img;
    state.opHistory.pop();
    el.undoBtn.disabled = state.history.length === 0;
    render();
    toast('Undid: ' + last.label);
  }

  function resetToOriginal() {
    if (!state.original) return;
    pushHistory('Reset to original');
    state.current = PL.util.clone(state.original);
    state.opHistory = [];
    render();
    toast('Back to the original image.');
  }

  function nextFrame() {
    return new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
  }

  function showLoader(text) {
    el.loaderText.textContent = text || 'Processing…';
    el.loader.hidden = false;
  }
  function hideLoader() { el.loader.hidden = true; }

  /* ------------------------------------------------ rendering */
  function render() {
    if (!state.original || !state.current) return;
    const img = state.current;
    const before = state.original;

    if (el.cBefore.width !== before.width || el.cBefore.height !== before.height) {
      el.cBefore.width = before.width; el.cBefore.height = before.height;
    }
    if (el.cAfter.width !== img.width || el.cAfter.height !== img.height) {
      el.cAfter.width = img.width; el.cAfter.height = img.height;
    }
    el.cBefore.getContext('2d').putImageData(before, 0, 0);
    el.cAfter.getContext('2d').putImageData(img, 0, 0);

    layout();
    updateMeta();
    updateChips();
    updateCompare();
  }

  function layout() {
    if (!state.original) return;
    const board = el.board;
    const availW = Math.max(80, board.clientWidth - 44);
    const availH = Math.max(80, board.clientHeight - 44);
    const img = state.original;
    state.fitScale = Math.min(1, availW / img.width, availH / img.height);
    const w = Math.max(24, Math.round(img.width * state.fitScale * state.zoom));
    const h = Math.max(24, Math.round(img.height * state.fitScale * state.zoom));
    el.canvasFrame.style.width = w + 'px';
    el.canvasFrame.style.height = h + 'px';
    el.zoomVal.textContent = Math.round(state.fitScale * state.zoom * 100) + '%';
    el.cBefore.style.imageRendering = state.zoom > 1.5 ? 'pixelated' : 'auto';
    el.cAfter.style.imageRendering = state.zoom > 1.5 ? 'pixelated' : 'auto';
  }

  function updateMeta() {
    const img = state.current, info = state.fileInfo;
    const parts = [img.width + '×' + img.height + ' px'];
    if (info) {
      parts.push(info.type.replace('image/', '').toUpperCase());
      if (info.size) parts.push((info.size / 1024).toFixed(0) + ' KB');
      if (info.scaled) parts.push('from ' + info.origW + '×' + info.origH);
    }
    parts.push(state.opHistory.length + (state.opHistory.length === 1 ? ' operation' : ' operations'));
    el.stageMeta.textContent = parts.join(' · ');
  }

  function updateChips() {
    const chips = state.opHistory.slice(-6);
    if (!chips.length) { el.historyChips.innerHTML = '<span class="chip">history empty</span>'; return; }
    el.historyChips.innerHTML = chips
      .map((c, i) => '<span class="chip' + (i === chips.length - 1 ? ' latest' : '') + '">' + escapeHtml(c.name) + '</span>')
      .join('');
  }

  function updateCompare() {
    el.canvasFrame.classList.toggle('compare-off', !state.compare);
    el.cAfter.style.clipPath = state.compare ? 'inset(0 0 0 ' + state.baPos + '%)' : 'none';
    el.baLine.style.left = state.baPos + '%';
    el.baSlider.value = state.baPos;
    paintRange(el.baSlider);
  }

  /* ------------------------------------------------ charts */
  function renderCharts(charts) {
    const box = el.charts;
    box.innerHTML = '';
    box.hidden = false;
    charts.forEach((chart) => {
      const card = document.createElement('div');
      card.className = 'chart-card';
      const head = document.createElement('header');
      const total = chart.bins.reduce((a, b) => a + b, 0);
      head.innerHTML = '<span>' + escapeHtml(chart.title) + '</span><span>' + total.toLocaleString() + ' px</span>';
      const canvas = document.createElement('canvas');
      canvas.width = 620; canvas.height = 168;
      card.appendChild(head);
      card.appendChild(canvas);
      box.appendChild(card);
      drawHistogram(canvas, chart.bins, chart.color);
    });
  }

  function drawHistogram(canvas, bins, color) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height, pad = 4;
    ctx.clearRect(0, 0, w, h);
    let max = 0;
    for (let i = 1; i < 256; i++) if (bins[i] > max) max = bins[i];
    if (!max) max = 1;
    const bw = (w - pad * 2) / 256;
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, color);
    grad.addColorStop(1, color + '22');
    ctx.fillStyle = grad;
    for (let i = 0; i < 256; i++) {
      const norm = Math.sqrt(bins[i] / max);       // sqrt keeps the tail visible
      const bh = Math.max(bins[i] ? 1.5 : 0, norm * (h - pad * 2));
      ctx.fillRect(pad + i * bw, h - pad - bh, Math.max(1, bw - 0.4), bh);
    }
    ctx.strokeStyle = 'rgba(140,160,200,0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad, h - pad + 0.5);
    ctx.lineTo(w - pad, h - pad + 0.5);
    ctx.stroke();
  }

  /* ------------------------------------------------ code viewer */
  let currentCode = '';
  function openCode() {
    const op = state.activeOp;
    if (!op) return;
    const params = paramStore(op);
    let code;
    try { code = op.py(Object.assign({}, params, { id: op.id })); }
    catch (e) { code = '# Code generation failed: ' + e.message; }
    currentCode = code;
    el.codeBody.innerHTML = highlightPython(code);
    el.codeTitle.textContent = op.name + '.py';
    el.codeSub.textContent = 'Operation ' + op.num + ' · OpenCV + NumPy reference implementation';
    el.codeParams.textContent = describeParams(op, params);
    el.codeModal.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeCode() {
    el.codeModal.hidden = true;
    document.body.style.overflow = '';
  }

  function describeParams(op, params) {
    const bits = [];
    op.controls.forEach((c) => {
      if (c.type === 'button' || c.type === 'file') return;
      if (c.type === 'checkbox') { if (params[c.key]) bits.push(c.label.toLowerCase()); return; }
      const v = params[c.key];
      bits.push(c.key + '=' + v);
    });
    return bits.length ? bits.join(' · ') : 'no parameters';
  }

  function highlightPython(code) {
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const re = /(#[^\n]*)|("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|\b(\d+(?:\.\d+)?)\b|\b(import|from|as|def|return|if|elif|else|for|while|in|not|and|or|is|None|True|False|class|with|lambda|pass|break|continue|global|try|except|finally|raise|yield)\b|\b(print|cv2|np|numpy|math|int|float|len|range|enumerate|min|max|abs)\b/g;
    let out = '', last = 0, m;
    while ((m = re.exec(code)) !== null) {
      out += esc(code.slice(last, m.index));
      const t = m[0];
      const cls = m[1] ? 'tok-com' : m[2] ? 'tok-str' : m[3] ? 'tok-num' : m[4] ? 'tok-kw' : 'tok-fn';
      out += '<span class="' + cls + '">' + esc(t) + '</span>';
      last = m.index + t.length;
    }
    out += esc(code.slice(last));
    return out;
  }

  /* ------------------------------------------------ download */
  function download(format) {
    if (!state.current) { toast('Load an image first.', 'err'); return; }
    const img = state.current;
    const canvas = document.createElement('canvas');
    canvas.width = img.width; canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    if (format === 'jpg') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height); }
    ctx.putImageData(img, 0, 0);
    const mime = format === 'jpg' ? 'image/jpeg' : 'image/png';
    const ext = format === 'jpg' ? 'jpg' : 'png';
    const name = 'pixel-lab-' + (state.activeOp ? state.activeOp.id : 'image') + '-' + Date.now() + '.' + ext;
    canvas.toBlob((blob) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast('Downloaded ' + name + ' (' + (blob.size / 1024).toFixed(0) + ' KB)', 'ok');
    }, mime, 0.92);
  }

  /* ------------------------------------------------ camera */
  let camStream = null;
  async function openCamera() {
    el.cameraModal.hidden = false;
    el.camError.hidden = true;
    el.camShoot.disabled = true;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showCamError('This browser does not expose a camera API. Camera capture needs HTTPS or localhost.');
      return;
    }
    if (!window.isSecureContext) {
      showCamError('Camera access requires a secure context. Open the app over HTTPS (or localhost) and try again.');
      return;
    }
    try {
      camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      el.camVideo.srcObject = camStream;
      await el.camVideo.play();
      el.camShoot.disabled = false;
    } catch (err) {
      const map = {
        NotAllowedError: 'Camera permission was denied. Allow camera access in the browser settings and try again.',
        NotFoundError: 'No camera was found on this device.',
        NotReadableError: 'The camera is already in use by another application.',
        OverconstrainedError: 'The requested camera mode is not supported on this device.'
      };
      showCamError(map[err.name] || ('Camera error: ' + err.message));
    }
  }

  function showCamError(msg) {
    el.camError.hidden = false;
    el.camError.textContent = msg;
    el.camShoot.disabled = true;
  }

  function closeCamera() {
    if (camStream) { camStream.getTracks().forEach((t) => t.stop()); camStream = null; }
    el.camVideo.srcObject = null;
    el.cameraModal.hidden = true;
  }

  function shoot() {
    const v = el.camVideo;
    if (!v.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    const data = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    setImage(data, { name: 'camera-capture.png', size: 0, type: 'image/png', origW: c.width, origH: c.height, scaled: false });
    closeCamera();
  }

  /* ------------------------------------------------ PWA */
  let deferredPrompt = null;
  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (!/^https?:$/.test(location.protocol)) return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./service-worker.js').catch((err) => {
        console.warn('Service worker registration failed:', err.message);
      });
    });
  }

  function setupInstall() {
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredPrompt = e;
      el.installBtn.hidden = false;
      el.installBtnLanding.hidden = false;
    });
    window.addEventListener('appinstalled', () => {
      deferredPrompt = null;
      el.installBtn.hidden = true;
      el.installBtnLanding.hidden = true;
      toast('PIXEL LAB installed.', 'ok');
    });
    const doInstall = async () => {
      if (!deferredPrompt) {
        toast('Use your browser menu → “Install app” / “Add to Home Screen”.', 'ok');
        return;
      }
      deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') toast('Installing PIXEL LAB…', 'ok');
      deferredPrompt = null;
      el.installBtn.hidden = true;
      el.installBtnLanding.hidden = true;
    };
    el.installBtn.addEventListener('click', doInstall);
    el.installBtnLanding.addEventListener('click', doInstall);
    if (window.matchMedia('(display-mode: standalone)').matches || navigator.standalone) {
      el.installBtn.hidden = true;
      el.installBtnLanding.hidden = true;
    }
  }

  /* ------------------------------------------------ theme */
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('pl-theme', theme);
    const icon = theme === 'light' ? '☀' : '☾';
    if (el.themeBtn) el.themeBtn.textContent = icon;
    if (el.themeBtnLanding) el.themeBtnLanding.textContent = icon;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'light' ? '#eef2fa' : '#070b18');
    if (state.original) renderChartsIfAny();
  }
  function renderChartsIfAny() { /* charts redraw on next apply */ }
  function toggleTheme() {
    applyTheme(document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light');
  }

  /* ------------------------------------------------ landing particles */
  function startParticles() {
    const canvas = el.fxCanvas;
    if (!canvas || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = canvas.getContext('2d');
    let w = 0, h = 0, dpr = Math.min(2, window.devicePixelRatio || 1);
    const colors = ['#4f8cff', '#a855f7', '#22d3ee', '#f472b6'];
    let dots = [];
    let running = true;

    function resize() {
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.min(90, Math.round((w * h) / 18000));
      dots = Array.from({ length: count }, () => ({
        x: Math.random() * w, y: Math.random() * h,
        r: Math.random() * 2.2 + 0.6,
        vx: (Math.random() - 0.5) * 0.28, vy: (Math.random() - 0.5) * 0.28,
        c: colors[Math.floor(Math.random() * colors.length)],
        a: Math.random() * 0.5 + 0.25
      }));
    }
    resize();
    window.addEventListener('resize', resize);

    function frame() {
      if (!running) return;
      if (el.landing.hidden) { requestAnimationFrame(frame); return; }
      ctx.clearRect(0, 0, w, h);
      for (const d of dots) {
        d.x += d.vx; d.y += d.vy;
        if (d.x < -10) d.x = w + 10; if (d.x > w + 10) d.x = -10;
        if (d.y < -10) d.y = h + 10; if (d.y > h + 10) d.y = -10;
        ctx.beginPath();
        ctx.fillStyle = d.c;
        ctx.globalAlpha = d.a;
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    state.particles = { stop: () => { running = false; } };
  }

  /* ------------------------------------------------ screens */
  function showApp() {
    el.landing.hidden = true;
    el.app.hidden = false;
    document.body.style.overflow = 'hidden';
    window.scrollTo(0, 0);
    if (state.original) setTimeout(layout, 60);
  }

  function showLanding() {
    el.app.hidden = true;
    el.landing.hidden = false;
    document.body.style.overflow = '';
    window.scrollTo(0, 0);
  }

  function openSidebar() {
    el.sidebar.classList.add('open');
    el.scrim.hidden = false;
  }
  function closeSidebar() {
    el.sidebar.classList.remove('open');
    el.scrim.hidden = true;
  }

  /* ------------------------------------------------ toast */
  let toastTimer = null;
  function toast(msg, kind) {
    el.toast.textContent = msg;
    el.toast.className = 'toast show' + (kind ? ' ' + kind : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.toast.className = 'toast'; }, 2800);
  }

  /* ------------------------------------------------ events */
  function wireEvents() {
    el.startBtn.addEventListener('click', showApp);
    el.homeBtn.addEventListener('click', showLanding);
    el.themeBtn.addEventListener('click', toggleTheme);
    el.themeBtnLanding.addEventListener('click', toggleTheme);
    el.pickBtn.addEventListener('click', () => el.fileInput.click());
    el.fileInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) loadImageFile(e.target.files[0]);
      e.target.value = '';
    });
    el.cameraBtn.addEventListener('click', openCamera);
    el.replaceBtn.addEventListener('click', () => el.fileInput.click());
    el.camShoot.addEventListener('click', shoot);
    el.camClose.addEventListener('click', closeCamera);
    el.camCancel.addEventListener('click', closeCamera);
    el.applyBtn.addEventListener('click', applyActive);
    const syncVisibility = () => {
      if (state.activeOp) refreshVisibility(state.activeOp, paramStore(state.activeOp));
    };
    el.controls.addEventListener('input', syncVisibility);
    el.controls.addEventListener('change', syncVisibility);
    el.showCodeBtn.addEventListener('click', openCode);
    el.collapseCodeBtn.addEventListener('click', closeCode);
    el.codeModal.addEventListener('click', (e) => { if (e.target === el.codeModal) closeCode(); });
    el.copyCodeBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(currentCode);
        toast('Python code copied.', 'ok');
      } catch (e) {
        const ta = document.createElement('textarea');
        ta.value = currentCode; document.body.appendChild(ta); ta.select();
        document.execCommand('copy'); ta.remove();
        toast('Python code copied.', 'ok');
      }
    });
    el.downloadCodeBtn.addEventListener('click', () => {
      const op = state.activeOp;
      const blob = new Blob([currentCode], { type: 'text/x-python' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = (op ? op.id : 'operation') + '.py';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    });
    el.eduTabs.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      state.eduTab = b.dataset.tab;
      renderEdu();
    });
    el.compareToggle.addEventListener('change', () => { state.compare = el.compareToggle.checked; updateCompare(); });
    el.baSlider.addEventListener('input', () => { state.baPos = Number(el.baSlider.value); updateCompare(); });
    el.zoomIn.addEventListener('click', () => { state.zoom = Math.min(6, state.zoom * 1.25); layout(); });
    el.zoomOut.addEventListener('click', () => { state.zoom = Math.max(0.1, state.zoom / 1.25); layout(); });
    el.zoomFit.addEventListener('click', () => { state.zoom = 1; layout(); });
    el.zoomReset.addEventListener('click', () => { state.zoom = 1; layout(); toast('Zoom reset to fit.'); });
    el.undoBtn.addEventListener('click', undo);
    el.resetOriginalBtn.addEventListener('click', resetToOriginal);
    el.resetBtn.addEventListener('click', () => {
      if (!state.original) { toast('Nothing to reset yet.'); return; }
      resetToOriginal();
      if (state.activeOp) selectOp(state.activeOp.id);
    });
    el.downloadBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = el.downloadMenu.hidden;
      el.downloadMenu.hidden = !open;
      el.downloadBtn.setAttribute('aria-expanded', String(open));
    });
    el.downloadMenu.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      el.downloadMenu.hidden = true;
      download(b.dataset.fmt);
    });
    document.addEventListener('click', (e) => {
      if (!el.downloadMenu.hidden && !e.target.closest('.menu-wrap')) el.downloadMenu.hidden = true;
    });
    el.menuBtn.addEventListener('click', openSidebar);
    el.scrim.addEventListener('click', closeSidebar);
    el.closePanel.addEventListener('click', () => { window.scrollTo({ top: 0, behavior: 'smooth' }); });

    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (!el.app.hidden) { e.preventDefault(); undo(); }
      }
      if (e.key === 'Escape') {
        if (!el.codeModal.hidden) closeCode();
        if (!el.cameraModal.hidden) closeCamera();
        if (!el.downloadMenu.hidden) el.downloadMenu.hidden = true;
      }
    });

    // drag & drop
    const dz = el.viewer;
    ['dragenter', 'dragover'].forEach((evt) => dz.addEventListener(evt, (e) => {
      e.preventDefault();
      if (!el.dropzone.hidden) el.dropzone.classList.add('drag');
    }));
    ['dragleave', 'drop'].forEach((evt) => dz.addEventListener(evt, (e) => {
      e.preventDefault();
      el.dropzone.classList.remove('drag');
    }));
    dz.addEventListener('drop', (e) => {
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) loadImageFile(f);
    });

    // before/after dragging
    let dragging = false;
    const setFromEvent = (clientX) => {
      const rect = el.canvasFrame.getBoundingClientRect();
      const pct = ((clientX - rect.left) / rect.width) * 100;
      state.baPos = Math.max(0, Math.min(100, pct));
      updateCompare();
    };
    el.baLine.addEventListener('pointerdown', (e) => {
      dragging = true;
      el.baLine.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    el.canvasFrame.addEventListener('pointerdown', (e) => {
      if (e.target === el.baLine || e.target.classList.contains('ba-knob')) return;
      dragging = true;
      setFromEvent(e.clientX);
    });
    window.addEventListener('pointermove', (e) => { if (dragging) setFromEvent(e.clientX); });
    window.addEventListener('pointerup', () => { dragging = false; });

    // ctrl + wheel zoom
    el.board.addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      state.zoom = Math.max(0.1, Math.min(6, state.zoom * (e.deltaY < 0 ? 1.12 : 0.89)));
      layout();
    }, { passive: false });

    window.addEventListener('resize', () => { if (state.original && !el.app.hidden) layout(); });

    document.addEventListener('paste', (e) => {
      const items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.indexOf('image') === 0) {
          const f = item.getAsFile();
          if (f) { loadImageFile(f); toast('Image pasted from the clipboard.', 'ok'); }
          break;
        }
      }
    });

    setupInstall();
  }

  /* ------------------------------------------------ public api (used by the test harness) */
  function exposeApi() {
    PL.app = {
      state,
      selectOp,
      apply: applyActive,
      undo,
      resetToOriginal,
      download,
      loadImageFile,
      setImage,
      loadSecondImage,
      openCode,
      closeCode,
      currentCode: () => currentCode,
      showApp,
      showLanding,
      setZoom: (z) => { state.zoom = z; layout(); },
      layout,
      paramsFor: (id) => state.params[id],
      ops: PL.OPS
    };
  }

  document.addEventListener('DOMContentLoaded', init);
})();
