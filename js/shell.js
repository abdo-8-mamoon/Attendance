/* App shell: navigation, routing, authentication flow, sidebar / bottom bar, header, install prompt. */
window.PAGES = {};   // new-style pages: PAGES.name = { title, render(), mount() }

const NAV_MANAGER = [
  { sec: 'الرئيسية' },
  ['dashboard', 'لوحة التحكم', 'fa-chart-pie'],
  ['employees', 'الموظفون', 'fa-users'],
  ['attendance', 'الحضور والانصراف', 'fa-fingerprint'],
  ['leaves', 'طلبات الإجازات', 'fa-umbrella-beach'],
  ['missions', 'المأموريات', 'fa-route'],
  ['payroll', 'الرواتب', 'fa-wallet'],
  { sec: 'التحليل' },
  ['analytics', 'التحليلات', 'fa-chart-line'],
  ['reports', 'التقارير', 'fa-file-lines'],
  { sec: 'الإدارة' },
  ['rules', 'اللائحة الداخلية', 'fa-scale-balanced'],
  ['directory', 'دليل الموظفين', 'fa-address-book'],
  ['profile', 'ملفي الشخصي', 'fa-circle-user'],
];
const NAV_EMPLOYEE = [
  ['dashboard', 'الرئيسية', 'fa-house'],
  ['attendance', 'حضوري', 'fa-fingerprint'],
  ['leaves', 'إجازاتي', 'fa-umbrella-beach'],
  ['missions', 'مأمورياتي', 'fa-route'],
  ['payroll', 'راتبي', 'fa-wallet'],
  ['directory', 'دليل الموظفين', 'fa-address-book'],
  ['rules', 'اللائحة الداخلية', 'fa-scale-balanced'],
  ['profile', 'ملفي الشخصي', 'fa-circle-user'],
];
const BOTTOM_MANAGER = ['dashboard', 'attendance', 'leaves', 'employees'];
const BOTTOM_EMPLOYEE = ['dashboard', 'attendance', 'leaves', 'missions'];
const PAGE_TITLES = {
  dashboard: 'لوحة التحكم', employees: 'إدارة الموظفين', attendance: 'الحضور والانصراف', leaves: 'الإجازات', missions: 'المأموريات',
  payroll: 'الرواتب', analytics: 'التحليلات', reports: 'التقارير', rules: 'اللائحة الداخلية', directory: 'دليل الموظفين', profile: 'ملفي الشخصي', settings: 'الإعدادات',
};
const NAV_BADGES = {};
const tr = (s) => (typeof t === 'function' ? t(s) : s);

function navList() { return session && session.role === 'manager' ? NAV_MANAGER : NAV_EMPLOYEE; }
function uiDisplayName() { return (session && session.name) || ''; }

function renderNav() {
  const el = document.getElementById('nav'); if (!el || !session) return;
  el.innerHTML = navList().map((n) => {
    if (n.sec) return `<div class="side-section">${esc(tr(n.sec))}</div>`;
    const b = NAV_BADGES[n[0]];
    return `<div class="nav-item ${currentPage === n[0] ? 'active' : ''}" onclick="openPage('${n[0]}')"><i class="fa-solid ${n[2]}"></i><span>${esc(tr(n[1]))}</span>${b ? `<span class="badge-count">${b}</span>` : ''}</div>`;
  }).join('');
  renderBottomNav();
}

function renderBottomNav() {
  const el = document.getElementById('bottomNav'); if (!el || !session) return;
  const keys = session.role === 'manager' ? BOTTOM_MANAGER : BOTTOM_EMPLOYEE;
  const all = navList().filter((n) => !n.sec);
  const short = { dashboard: 'الرئيسية', attendance: 'الحضور', leaves: 'الإجازات', employees: 'الموظفون', missions: 'المأموريات' };
  el.innerHTML = keys.map((k) => {
    const n = all.find((x) => x[0] === k); if (!n) return '';
    const b = NAV_BADGES[k];
    return `<button class="bn-item ${currentPage === k ? 'active' : ''}" onclick="openPage('${k}')"><i class="fa-solid ${n[2]}"></i><span>${esc(tr(short[k] || n[1]))}</span>${b ? `<i class="bdg">${b}</i>` : ''}</button>`;
  }).join('') + `<button class="bn-item" onclick="toggleSidebar()"><i class="fa-solid fa-grip"></i><span>${esc(tr('المزيد'))}</span></button>`;
}

function toggleSidebar() { document.getElementById('sidebar').classList.toggle('open'); document.getElementById('sideBackdrop').classList.toggle('open'); }
function closeSidebar() { document.getElementById('sidebar').classList.remove('open'); document.getElementById('sideBackdrop').classList.remove('open'); }

/* ---------- routing ---------- */
const LEGACY_LOADERS = {
  employees: () => loadEmployeesLive(), directory: () => session.role === 'manager' ? loadEmployeesLive() : loadDirectoryLive(), attendance: () => loadAttendanceLive(), missions: () => loadMissionsLive(),
  payroll: () => { loadPayrollLive(); if (session.role === 'manager' && !(data.employees && data.employees.length)) loadEmployeesLive(); },
  settings: () => { if (session.role === 'manager') loadCompanyGeo(); }, rules: () => { if (session.role === 'manager') loadRulesFromCompany(); },
};

function openPage(page) {
  if (!session) return;
  const alias = { tasks: 'dashboard', assets: 'dashboard', documents: 'dashboard', learning: 'dashboard', recognition: 'dashboard', allowances: 'leaves' };
  page = alias[page] || page;
  if (session.role !== 'manager' && ['employees', 'reports', 'analytics'].includes(page)) { toast('ليس لديك صلاحية للوصول إلى هذه الصفحة', 'error'); return; }
  if (typeof window.__pageCleanup === 'function') { try { window.__pageCleanup(); } catch (e) { /* ignore */ } window.__pageCleanup = null; }
  destroyCharts();
  currentPage = page;
  renderNav(); closeSidebar();
  const title = page === 'leaves' && session.role !== 'manager' ? 'إجازاتي' : PAGE_TITLES[page] || '';
  document.getElementById('topTitle').textContent = tr(title);
  const content = document.getElementById('content');
  const def = window.PAGES[page];
  window.scrollTo({ top: 0 });
  if (def) {
    content.innerHTML = def.render();
    content.classList.remove('page-enter'); void content.offsetWidth; content.classList.add('page-enter');
    setTimeout(() => { if (currentPage === page && def.mount) def.mount(); }, 30);
    return;
  }
  const fn = (views && views[page]) || (views && views.dashboard);
  content.innerHTML = fn ? fn() : '';
  content.classList.remove('page-enter'); void content.offsetWidth; content.classList.add('page-enter');
  setTimeout(() => { if (currentPage === page && LEGACY_LOADERS[page]) LEGACY_LOADERS[page](); if (typeof applyLanguage === 'function') applyLanguage(); }, 50);
}

/* label every table cell with its column title so tables can turn into cards on phones */
function enhanceTables() {
  document.querySelectorAll('#content table.data-table').forEach((tb) => {
    const heads = [...tb.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    if (!heads.length) return;
    tb.querySelectorAll('tbody tr').forEach((tr_) => {
      [...tr_.children].forEach((td, i) => { if (td.tagName === 'TD' && !td.hasAttribute('data-label') && heads[i] !== undefined) td.setAttribute('data-label', heads[i]); });
    });
  });
}
(function observeContent() {
  let timer;
  const start = () => {
    const c = document.getElementById('content'); if (!c) return;
    new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(enhanceTables, 60); }).observe(c, { childList: true, subtree: true });
  };
  document.addEventListener('DOMContentLoaded', start);
})();

/* ---------- header ---------- */
async function refreshHeader() {
  if (!session) return;
  document.getElementById('userName').textContent = session.name || '';
  document.getElementById('userRole').textContent = session.role === 'manager' ? tr('مدير الشركة') : tr('موظف');
  const av = document.getElementById('userAvatar');
  av.textContent = initial(session.name);
  if (session.photo_path) {
    const url = await signedPhoto(session.photo_path);
    if (url && session) av.innerHTML = `<img src="${esc(url)}" alt="">`;
  }
}

async function refreshNavBadges() {
  if (!session) return;
  if (session.role === 'manager') {
    const r = await supabaseClient.from('leaves').select('id', { count: 'exact', head: true }).eq('status', 'pending');
    NAV_BADGES.leaves = r.count || 0;
  }
  renderNav();
}

/* ---------- authentication flow ---------- */
function setSessionFromProfile(user, profile) {
  session = { id: user.id, email: user.email, role: profile.role, name: profile.full_name, company_id: profile.company_id, photo_path: profile.photo_path || null };
  forcePasswordChange = !!(user.user_metadata && user.user_metadata.must_change_password);
}

async function login(e) {
  if (e && e.preventDefault) e.preventDefault();
  const emailEl = document.getElementById('email'), passEl = document.getElementById('password'), err = document.getElementById('loginError'), btn = document.getElementById('loginSubmit');
  const showError = (msg) => { err.innerHTML = `<i class="fa-solid fa-circle-exclamation"></i><span>${esc(msg)}</span>`; err.classList.remove('hidden'); err.style.animation = 'none'; void err.offsetWidth; err.style.animation = ''; };
  err.classList.add('hidden');
  const email = emailEl.value.trim().toLowerCase(), password = passEl.value;
  if (!email || !password) { showError('أدخل البريد الإلكتروني وكلمة المرور'); return; }
  const original = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
  const restore = () => { btn.disabled = false; btn.innerHTML = original; };
  const { data: auth, error } = await supabaseClient.auth.signInWithPassword({ email, password });
  if (error) { restore(); showError('البريد الإلكتروني أو كلمة المرور غير صحيحة'); return; }
  const { data: profile, error: pErr } = await supabaseClient.from('profiles').select('*').eq('id', auth.user.id).single();
  if (pErr || !profile) { await supabaseClient.auth.signOut(); restore(); showError('الحساب غير مكتمل، تواصل مع مدير الشركة'); return; }
  setSessionFromProfile(auth.user, profile);
  passEl.value = '';
  restore();
  startApp();
}

async function restoreAuth() {
  const { data: s } = await supabaseClient.auth.getSession();
  if (!s.session) return;
  const { data: profile } = await supabaseClient.from('profiles').select('*').eq('id', s.session.user.id).single();
  if (!profile) { await supabaseClient.auth.signOut(); return; }
  setSessionFromProfile(s.session.user, profile);
  startApp({ instant: true });
}

function startApp(opts = {}) {
  const loginScreen = document.getElementById('loginScreen'), app = document.getElementById('app');
  app.style.display = 'block';
  if (opts.instant) { loginScreen.style.display = 'none'; app.classList.remove('enter'); }
  else { app.classList.remove('enter'); void app.offsetWidth; app.classList.add('enter'); loginScreen.classList.add('leaving'); setTimeout(() => { if (session) loginScreen.style.display = 'none'; }, 650); }
  refreshHeader(); renderNav(); refreshNavBadges();
  openPage('dashboard');
  if (typeof initAssistant === 'function') initAssistant();
  if (typeof isInviteFlow === 'function' && (isInviteFlow() || forcePasswordChange)) setTimeout(showInvitePasswordSetup, 450);
  if (typeof initNotifications === 'function') initNotifications();
  if (typeof applyLanguage === 'function') applyLanguage();
  updateInstallButtons();
}

async function logout() {
  if (typeof destroyAssistant === 'function') destroyAssistant();
  if (typeof teardownNotifications === 'function') teardownNotifications();
  await supabaseClient.auth.signOut();
  session = null; data.employees = []; data.attendance = []; data.leaves = []; data.missions = []; data.notifications = [];
  destroyCharts(); closeSidebar(); closeModal();
  document.getElementById('app').style.display = 'none';
  document.getElementById('content').innerHTML = '';
  const l = document.getElementById('loginScreen'); l.style.display = 'grid'; void l.offsetWidth; l.classList.remove('leaving');
  toast('تم تسجيل الخروج');
}

/* first-login password change: cannot be skipped */
function showInvitePasswordSetup() {
  const modal = document.getElementById('modal');
  document.getElementById('modalBackdrop').onclick = null;
  openModal(`<div class="modal-head"><h3>اختر كلمة مرور جديدة</h3></div>
  <div class="modal-body"><p class="muted" style="margin-bottom:14px">كلمة المرور المؤقتة للدخول الأول فقط. اختر كلمة مرور خاصة بك للمتابعة.</p>
  <div class="form-group"><label>كلمة المرور الجديدة</label><input id="invite-pass" type="password" class="form-control ltr" autocomplete="new-password" placeholder="8 أحرف على الأقل"></div>
  <div class="form-group"><label>تأكيد كلمة المرور</label><input id="invite-pass-confirm" type="password" class="form-control ltr" autocomplete="new-password"></div>
  <p id="invite-pass-error" class="error-text hidden"></p></div>
  <div class="modal-foot"><button class="primary-btn" onclick="finishInvitePassword()">حفظ والمتابعة</button></div>`);
  modal.classList.remove('wide');
}
async function finishInvitePassword() {
  const pass = document.getElementById('invite-pass').value, conf = document.getElementById('invite-pass-confirm').value, err = document.getElementById('invite-pass-error');
  const fail = (m) => { err.textContent = m; err.classList.remove('hidden'); };
  err.classList.add('hidden');
  if (pass.length < 8) return fail('كلمة المرور يجب ألا تقل عن 8 أحرف');
  if (pass !== conf) return fail('كلمتا المرور غير متطابقتين');
  const { error } = await supabaseClient.auth.updateUser({ password: pass, data: { must_change_password: false } });
  if (error) return fail('تعذر حفظ كلمة المرور: ' + error.message);
  forcePasswordChange = false;
  history.replaceState({}, document.title, location.pathname);
  document.getElementById('modalBackdrop').onclick = function (ev) { if (ev.target === this) closeModal(); };
  closeModal(); document.getElementById('modal').innerHTML = ''; toast('تم تعيين كلمة المرور بنجاح');
}

/* ---------- install the app ---------- */
let deferredInstallPrompt = null;
const isStandalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
function updateInstallButtons() {
  const hide = isStandalone();
  ['installBtn', 'installBtnSide'].forEach((id) => { const b = document.getElementById(id); if (b) b.classList.toggle('hidden', hide); });
}
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstallPrompt = e; updateInstallButtons(); });
window.addEventListener('appinstalled', () => { deferredInstallPrompt = null; updateInstallButtons(); toast('تم تثبيت التطبيق بنجاح'); });
document.addEventListener('DOMContentLoaded', updateInstallButtons);
window.addEventListener('load', () => setTimeout(updateInstallButtons, 500));

async function installApp() {
  if (isStandalone()) { toast('التطبيق مثبت بالفعل على هذا الجهاز'); return; }
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    const r = await deferredInstallPrompt.userChoice; deferredInstallPrompt = null;
    if (r && r.outcome === 'accepted') toast('جارٍ تثبيت التطبيق');
    return;
  }
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const safari = ios && /safari/i.test(navigator.userAgent) && !/crios|fxios|edgios/i.test(navigator.userAgent);
  const desktopSafari = /macintosh|mac os x/i.test(navigator.userAgent) && /safari/i.test(navigator.userAgent) && !/chrome|chromium|crios|fxios|edgios/i.test(navigator.userAgent);
  const secure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  openModal(`<div class="modal-head"><h3>تثبيت Milestones Group HR</h3><button class="close" onclick="closeModal()">×</button></div>
  <div class="modal-body">${!secure ? '<p class="error-text">يلزم فتح الموقع عبر HTTPS (اتصال آمن) حتى يعمل التثبيت. رابط HTTP أو فتح الملف مباشرة لا يدعمان تثبيت التطبيق.</p>' : ios
    ? (safari ? '<p>على iPhone أو iPad:</p><ol style="padding-inline-start:20px;line-height:2.2"><li>اضغط زر المشاركة <i class="fa-solid fa-arrow-up-from-bracket"></i> في Safari.</li><li>اختر <b>إضافة إلى الشاشة الرئيسية</b>.</li><li>اضغط <b>إضافة</b>.</li></ol>' : '<p>لتثبيت التطبيق على iPhone أو iPad افتح هذا الرابط في <b>Safari</b> ثم اختر المشاركة ← <b>إضافة إلى الشاشة الرئيسية</b>.</p>')
    : desktopSafari ? '<p>في Safari على Mac، افتح قائمة <b>File</b> واختر <b>Add to Dock</b> (قد يختلف الاسم حسب إصدار macOS).</p>'
    : '<p>في Chrome أو Edge على الهاتف أو الكمبيوتر، استخدم قائمة المتصفح ثم <b>تثبيت التطبيق</b> أو <b>إضافة إلى الشاشة الرئيسية</b>. قد يظهر رمز التثبيت داخل شريط العنوان.</p><p class="muted">إذا لم يظهر الخيار، حدّث الصفحة بعد التأكد من HTTPS، ثم جرّب Chrome أو Edge محدّثًا. على متصفحات iPhone غير Safari استخدم Safari لإضافة الموقع للشاشة الرئيسية؛ التثبيت يعتمد على دعم المتصفح وسياساته.</p>'}</div>
  <div class="modal-foot"><button class="primary-btn" onclick="closeModal()">حسنًا</button></div>`);
}

/* ---------- keyboard ---------- */
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (document.getElementById('modalBackdrop').classList.contains('show') && !document.getElementById('invite-pass')) closeModal();
  else if (typeof closeNotifications === 'function') closeNotifications();
  closeSidebar();
});

window.addEventListener('themechange', () => { if (session && currentPage === 'settings') openPage('settings'); });

/* offline support + installable app */
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
}
