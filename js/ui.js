/* Shared UI helpers used by every module. */
const TZ = 'Africa/Cairo';
const CURRENCY = 'ج.م';
const _numFmt = new Intl.NumberFormat('ar-EG-u-nu-latn', { maximumFractionDigits: 2 });

function fmtNum(n) { return _numFmt.format(Number(n) || 0); }
function fmtMoney(n) { return fmtNum(n) + ' ' + CURRENCY; }
function pct(a, b) { return b > 0 ? Math.round((a / b) * 100) : 0; }

/* date helpers — the company works on Cairo time, whatever the device's clock says */
function cairoYMD(d = new Date()) { return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d); }
function addDays(ymd, n) { const d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
/* start/end (ISO) of the Cairo calendar day that contains `d` — for day-range queries on timestamptz columns */
function cairoDayRange(d = new Date()) {
  const ymd = cairoYMD(new Date(d)), at = (day) => { const [y, m, dd] = day.split('-').map(Number); const guess = Date.UTC(y, m - 1, dd);
    const off = Math.round((new Date(new Date(guess).toLocaleString('en-US', { timeZone: TZ })) - new Date(new Date(guess).toLocaleString('en-US', { timeZone: 'UTC' }))) / 60000);
    return new Date(guess - off * 60000).toISOString(); };
  return { start: at(ymd), end: at(addDays(ymd, 1)) };
}
function monthStart(ymd = cairoYMD()) { return ymd.slice(0, 8) + '01'; }
function monthEnd(ymd = cairoYMD()) { const d = new Date(ymd.slice(0, 8) + '01T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1, 0); return d.toISOString().slice(0, 10); }
function fmtDateAr(ymd, opts) { if (!ymd) return '—'; return new Intl.DateTimeFormat('ar-EG-u-nu-latn', opts || { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(ymd.slice(0, 10) + 'T12:00:00')); }
function fmtTimeAr(iso) { if (!iso) return '—'; return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit', timeZone: TZ }).format(new Date(iso)); }
function longToday() { return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ }).format(new Date()); }
function monthLabel(ymd) { return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { month: 'long', year: 'numeric' }).format(new Date(ymd.slice(0, 7) + '-15T12:00:00')); }
function greeting() { const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: TZ }).format(new Date())); return h < 12 ? 'صباح الخير' : h < 18 ? 'نهارك سعيد' : 'مساء الخير'; }
function leaveTypeLabel(type) { return type ? 'إجازة يومية' : '—'; }

function timeAgo(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 45) return 'الآن';
  const m = Math.round(s / 60); if (m < 60) return m === 1 ? 'منذ دقيقة' : m === 2 ? 'منذ دقيقتين' : m <= 10 ? `منذ ${m} دقائق` : `منذ ${m} دقيقة`;
  const h = Math.round(m / 60); if (h < 24) return h === 1 ? 'منذ ساعة' : h === 2 ? 'منذ ساعتين' : h <= 10 ? `منذ ${h} ساعات` : `منذ ${h} ساعة`;
  return fmtDateAr(iso.slice(0, 10));
}

function debounce(fn, ms = 250) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
function initial(name) { return ((name || '').trim()[0] || 'م').toUpperCase(); }

/* avatar with an optional signed photo */
const _photoCache = new Map();
async function signedPhoto(path) {
  if (!path) return null;
  const hit = _photoCache.get(path);
  if (hit && hit.exp > Date.now()) return hit.url;
  const r = await supabaseClient.storage.from('profile-photos').createSignedUrl(path, 3600);
  const url = r.data?.signedUrl || null;
  if (url) _photoCache.set(path, { url, exp: Date.now() + 50 * 60 * 1000 });
  return url;
}
function avatarHtml(name, url, cls = '') { return `<div class="avatar ${cls}">${url ? `<img src="${esc(url)}" alt="">` : esc(initial(name))}</div>`; }

function skeletonRows(n = 4, h = 56) { return Array.from({ length: n }, () => `<div class="skeleton" style="height:${h}px;margin-bottom:10px"></div>`).join(''); }
function emptyBlock(icon, title, text = '') { return `<div class="empty"><div class="ico"><i class="fa-solid ${icon}"></i></div><h4>${esc(title)}</h4>${text ? `<p>${esc(text)}</p>` : ''}</div>`; }

/* CSV export that Excel opens correctly in Arabic and that cannot run formulas */
function downloadCSV(filename, headers, rows) {
  const cell = (v) => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const csv = '\uFEFF' + [headers, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = filename; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800);
}

/* colours for charts follow the active theme */
function themeColors() {
  const cs = getComputedStyle(document.documentElement), g = (v) => cs.getPropertyValue(v).trim();
  return { text: g('--text'), muted: g('--muted'), line: g('--line'), brand: g('--brand-2'), accent: '#BED73B', success: g('--success'), warning: g('--warning'), danger: g('--danger'), info: g('--info'), purple: g('--purple'), surface: g('--surface') };
}
const _charts = {};
function drawChart(id, config) {
  const el = document.getElementById(id); if (!el || typeof Chart === 'undefined') return null;
  if (_charts[id]) { _charts[id].destroy(); delete _charts[id]; }
  const c = themeColors();
  Chart.defaults.locale = 'ar-EG-u-nu-latn'; Chart.defaults.font.family = "'Cairo', sans-serif"; Chart.defaults.color = c.muted; Chart.defaults.borderColor = c.line;
  config.options = Object.assign({ responsive: true, maintainAspectRatio: false, animation: { duration: 800, easing: 'easeOutQuart' } }, config.options || {});
  _charts[id] = new Chart(el, config);
  return _charts[id];
}
function destroyCharts() { Object.keys(_charts).forEach((k) => { _charts[k].destroy(); delete _charts[k]; }); }

/* read a big result set in pages of 1000 (the API returns at most 1000 rows per request) */
async function fetchAllRows(build, max = 5000) {
  const size = 1000; let out = [];
  for (let from = 0; from < max; from += size) {
    const r = await build().range(from, from + size - 1);
    if (r.error) return { data: out.length ? out : null, error: r.error };
    out = out.concat(r.data || []);
    if ((r.data || []).length < size) break;
  }
  return { data: out, error: null };
}
