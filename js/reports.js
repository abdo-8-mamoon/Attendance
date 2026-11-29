/* Reports — data comes from database functions, shown in a paged table and exportable to Excel (CSV). */
const MISSION_STATUS = { scheduled: ['مجدولة', 'info'], in_progress: ['قيد التنفيذ', 'warning'], pending_approval: ['بانتظار الاعتماد', 'purple'], completed: ['مكتملة', 'success'], cancelled: ['ملغاة', 'danger'] };
const PAY_STATUS = { pending: ['قيد الصرف', 'warning'], paid: ['تم الصرف', 'success'] };
const na = (v) => (v === null || v === undefined || v === '' ? '—' : v);
const personCell = (r) => `<div class="person">${avatarHtml(r.full_name, null, 'sm')}<div><b>${esc(r.full_name)}</b><small>${esc(r.employee_code || '')}</small></div></div>`;
const avgIn = (t) => (t ? (() => { const [h, m] = String(t).split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'ص' : 'م'}`; })() : '—');

const REPORTS = {
  attendance: {
    title: 'الحضور والانصراف', icon: 'fa-fingerprint', color: 'blue', desc: 'ملخص كل موظف: الحضور والتأخير والغياب والساعات', period: 'range',
    load: async (p) => supabaseClient.rpc('report_attendance', { p_from: p.from, p_to: p.to }),
    cols: [
      ['الموظف', personCell, (r) => r.full_name], ['القسم', (r) => esc(na(r.department)), (r) => r.department], ['أيام العمل', (r) => fmtNum(r.expected_days), (r) => r.expected_days],
      ['أيام الحضور', (r) => fmtNum(r.present_days), (r) => r.present_days], ['نسبة الحضور', (r) => { const v = pct(r.present_days, r.expected_days); return `<span class="badge ${v >= 90 ? 'success' : v >= 75 ? 'warning' : 'danger'}">${v}%</span>`; }, (r) => pct(r.present_days, r.expected_days) + '%'],
      ['مرات التأخير', (r) => fmtNum(r.late_days), (r) => r.late_days], ['دقائق التأخير', (r) => fmtNum(r.late_minutes), (r) => r.late_minutes], ['أيام الغياب', (r) => fmtNum(r.absent_days), (r) => r.absent_days],
      ['أيام الإجازة', (r) => fmtNum(r.leave_days), (r) => r.leave_days], ['إجمالي الساعات', (r) => fmtNum(r.total_hours), (r) => r.total_hours], ['متوسط الوصول', (r) => avgIn(r.avg_first_in), (r) => avgIn(r.avg_first_in)],
    ],
    kpis: (rows) => [['الموظفون', fmtNum(rows.length)], ['متوسط الحضور', pct(sumBy(rows, (r) => r.present_days), sumBy(rows, (r) => r.expected_days)) + '%'], ['مرات التأخير', fmtNum(sumBy(rows, (r) => r.late_days))], ['أيام الغياب', fmtNum(sumBy(rows, (r) => r.absent_days))], ['إجمالي الساعات', fmtNum(sumBy(rows, (r) => r.total_hours))]],
  },
  lateness: {
    title: 'التأخير', icon: 'fa-clock', color: 'orange', desc: 'من تأخر؟ وكم مرة؟ وكم دقيقة؟ مرتبة من الأكثر', period: 'range',
    load: async (p) => { const r = await supabaseClient.rpc('report_attendance', { p_from: p.from, p_to: p.to }); if (r.data) r.data = r.data.filter((x) => x.late_days > 0).sort((a, b) => b.late_minutes - a.late_minutes); return r; },
    cols: [
      ['الموظف', personCell, (r) => r.full_name], ['القسم', (r) => esc(na(r.department)), (r) => r.department], ['مرات التأخير', (r) => fmtNum(r.late_days), (r) => r.late_days], ['إجمالي الدقائق', (r) => `<b>${fmtNum(r.late_minutes)}</b>`, (r) => r.late_minutes],
      ['متوسط التأخير (د)', (r) => fmtNum(Math.round(r.late_minutes / r.late_days)), (r) => Math.round(r.late_minutes / r.late_days)], ['نسبة التأخير من أيام الحضور', (r) => `<span class="badge ${pct(r.late_days, r.present_days) > 30 ? 'danger' : 'warning'}">${pct(r.late_days, r.present_days)}%</span>`, (r) => pct(r.late_days, r.present_days) + '%'],
    ],
    kpis: (rows) => [['موظفون تأخروا', fmtNum(rows.length)], ['مرات التأخير', fmtNum(sumBy(rows, (r) => r.late_days))], ['إجمالي الدقائق', fmtNum(sumBy(rows, (r) => r.late_minutes))], ['إجمالي الساعات الضائعة', fmtNum(Math.round(sumBy(rows, (r) => r.late_minutes) / 6) / 10)]],
  },
  absence: {
    title: 'الغياب', icon: 'fa-user-xmark', color: 'red', desc: 'أيام الغياب بدون إجازة معتمدة لكل موظف', period: 'range',
    load: async (p) => { const r = await supabaseClient.rpc('report_attendance', { p_from: p.from, p_to: p.to }); if (r.data) r.data = r.data.filter((x) => x.absent_days > 0).sort((a, b) => b.absent_days - a.absent_days); return r; },
    cols: [['الموظف', personCell, (r) => r.full_name], ['القسم', (r) => esc(na(r.department)), (r) => r.department], ['أيام الغياب', (r) => `<b>${fmtNum(r.absent_days)}</b>`, (r) => r.absent_days], ['أيام العمل', (r) => fmtNum(r.expected_days), (r) => r.expected_days], ['نسبة الغياب', (r) => `<span class="badge ${pct(r.absent_days, r.expected_days) > 15 ? 'danger' : 'warning'}">${pct(r.absent_days, r.expected_days)}%</span>`, (r) => pct(r.absent_days, r.expected_days) + '%'], ['أيام إجازة معتمدة', (r) => fmtNum(r.leave_days), (r) => r.leave_days]],
    kpis: (rows) => [['موظفون غابوا', fmtNum(rows.length)], ['إجمالي أيام الغياب', fmtNum(sumBy(rows, (r) => r.absent_days))], ['أعلى غياب', fmtNum(Math.max(0, ...rows.map((r) => r.absent_days))) + ' يوم']],
  },
  leaves: {
    title: 'الإجازات والأرصدة', icon: 'fa-umbrella-beach', color: 'purple', desc: 'رصيد كل موظف من الإجازة السنوية والطارئة والمرضية', period: 'year',
    load: async (p) => supabaseClient.rpc('report_leaves', { p_year: p.year }),
    cols: [
      ['الموظف', personCell, (r) => r.full_name], ['القسم', (r) => esc(na(r.department)), (r) => r.department],
      ['السنوية: مستخدم', (r) => `${fmtNum(r.annual_used)} / ${fmtNum(r.annual_quota)}`, (r) => `${r.annual_used}/${r.annual_quota}`], ['السنوية: متبقي', (r) => `<b>${fmtNum(r.annual_remaining)}</b>${r.annual_pending ? ` <small class="muted">(معلق ${r.annual_pending})</small>` : ''}`, (r) => r.annual_remaining],
      ['الطارئة: متبقي', (r) => `${fmtNum(r.emergency_remaining)} / ${fmtNum(r.emergency_quota)}`, (r) => `${r.emergency_remaining}/${r.emergency_quota}`], ['المرضية: متبقي', (r) => `${fmtNum(r.sick_remaining)} / ${fmtNum(r.sick_quota)}`, (r) => `${r.sick_remaining}/${r.sick_quota}`],
      ['أنواع أخرى (أيام)', (r) => fmtNum(r.other_days), (r) => r.other_days], ['عدد الطلبات', (r) => fmtNum(r.requests), (r) => r.requests],
    ],
    kpis: (rows) => [['الموظفون', fmtNum(rows.length)], ['إجازات سنوية مستخدمة', fmtNum(sumBy(rows, (r) => r.annual_used)) + ' يوم'], ['طارئة مستخدمة', fmtNum(sumBy(rows, (r) => r.emergency_used)) + ' يوم'], ['مرضية مستخدمة', fmtNum(sumBy(rows, (r) => r.sick_used)) + ' يوم'], ['طلبات', fmtNum(sumBy(rows, (r) => r.requests))]],
  },
  payroll: {
    title: 'كشف الرواتب', icon: 'fa-wallet', color: 'green', desc: 'الرواتب المعتمدة لشهر محدد بالتفصيل', period: 'month',
    load: async (p) => supabaseClient.rpc('report_payroll', { p_month: p.month }),
    cols: [
      ['الموظف', personCell, (r) => r.full_name], ['القسم', (r) => esc(na(r.department)), (r) => r.department], ['الأساسي', (r) => fmtMoney(r.basic_salary), (r) => r.basic_salary], ['البدلات', (r) => fmtMoney(r.allowances), (r) => r.allowances], ['الإضافي', (r) => fmtMoney(r.overtime), (r) => r.overtime],
      ['الخصومات', (r) => fmtMoney(r.deductions), (r) => r.deductions], ['الصافي', (r) => `<b>${fmtMoney(r.net_salary)}</b>`, (r) => r.net_salary], ['الحالة', (r) => { const s = PAY_STATUS[r.status] || [r.status, 'muted']; return `<span class="badge ${s[1]}">${s[0]}</span>`; }, (r) => (PAY_STATUS[r.status] || [r.status])[0]],
    ],
    kpis: (rows) => [['الموظفون', fmtNum(rows.length)], ['إجمالي الأساسي', fmtMoney(sumBy(rows, (r) => r.basic_salary))], ['إجمالي الخصومات', fmtMoney(sumBy(rows, (r) => r.deductions))], ['إجمالي الصافي', fmtMoney(sumBy(rows, (r) => r.net_salary))]],
  },
  missions: {
    title: 'المأموريات', icon: 'fa-route', color: 'orange', desc: 'المأموريات خلال فترة مع حالتها ومصروفاتها', period: 'range',
    load: async (p) => supabaseClient.rpc('report_missions', { p_from: p.from, p_to: p.to }),
    cols: [
      ['المأمورية', (r) => `<b>${esc(r.title)}</b><br><small class="muted">${esc(na(r.purpose))}</small>`, (r) => r.title], ['الموظف', (r) => esc(na(r.employee_name)), (r) => r.employee_name], ['الوجهة', (r) => esc(na(r.destination)), (r) => r.destination],
      ['من', (r) => esc(fmtDateAr(r.start_date)), (r) => r.start_date], ['إلى', (r) => esc(fmtDateAr(r.end_date)), (r) => r.end_date], ['الحالة', (r) => { const s = MISSION_STATUS[r.status] || [r.status, 'muted']; return `<span class="badge ${s[1]}">${s[0]}</span>`; }, (r) => (MISSION_STATUS[r.status] || [r.status])[0]],
      ['المصروفات', (r) => fmtMoney(r.expenses), (r) => r.expenses], ['تقرير التنفيذ', (r) => (r.has_report ? '<i class="fa-solid fa-circle-check" style="color:var(--success)"></i>' : '—'), (r) => (r.has_report ? 'نعم' : 'لا')],
    ],
    kpis: (rows) => [['المأموريات', fmtNum(rows.length)], ['مكتملة', fmtNum(rows.filter((r) => r.status === 'completed').length)], ['بانتظار الاعتماد', fmtNum(rows.filter((r) => r.status === 'pending_approval').length)], ['إجمالي المصروفات', fmtMoney(sumBy(rows, (r) => r.expenses))]],
  },
  employees: {
    title: 'بيانات الموظفين', icon: 'fa-address-card', color: 'purple', desc: 'قائمة الموظفين الكاملة مع القسم والراتب وتاريخ الانضمام', period: 'none',
    load: async () => supabaseClient.from('employees').select('employee_code,full_name,department,job_title,phone,email,salary,join_date,status').order('full_name').limit(5000),
    cols: [
      ['الموظف', personCell, (r) => r.full_name], ['القسم', (r) => esc(na(r.department)), (r) => r.department], ['المسمى', (r) => esc(na(r.job_title)), (r) => r.job_title], ['الجوال', (r) => `<span class="ltr">${esc(na(r.phone))}</span>`, (r) => r.phone],
      ['البريد', (r) => `<span class="ltr">${esc(na(r.email))}</span>`, (r) => r.email], ['الراتب الأساسي', (r) => fmtMoney(r.salary), (r) => r.salary], ['الانضمام', (r) => (r.join_date ? esc(fmtDateAr(r.join_date)) : '—'), (r) => r.join_date], ['الحالة', (r) => `<span class="badge ${r.status === 'active' ? 'success' : 'muted'}">${r.status === 'active' ? 'نشط' : 'غير نشط'}</span>`, (r) => (r.status === 'active' ? 'نشط' : 'غير نشط')],
    ],
    kpis: (rows) => [['إجمالي الموظفين', fmtNum(rows.length)], ['النشطون', fmtNum(rows.filter((r) => r.status === 'active').length)], ['الأقسام', fmtNum(new Set(rows.map((r) => r.department).filter(Boolean)).size)]],
  },
};

let _rp = { type: 'attendance', rows: [], search: '', dept: '', page: 1, size: 15, from: null, to: null, month: null, year: null, loading: false };

window.PAGES.reports = {
  render() {
    const today = cairoYMD();
    _rp = Object.assign(_rp, { rows: [], search: '', dept: '', page: 1, from: monthStart(today), to: today, month: today.slice(0, 7), year: Number(today.slice(0, 4)) });
    return `
    <div class="page-head"><div><h1>التقارير</h1><p>اختر التقرير، حدّد الفترة، ثم اعرضه أو صدّره إلى Excel أو اطبعه.</p></div><div class="head-actions"><button class="ghost-btn" onclick="openPage('analytics')"><i class="fa-solid fa-chart-line"></i> الرسوم والتحليلات</button></div></div>
    <div class="report-cards" id="rpCards">${Object.entries(REPORTS).map(([k, r]) => `<button class="report-card ${_rp.type === k ? 'active' : ''}" onclick="openReport('${k}')"><span class="stat-icon ${r.color}"><i class="fa-solid ${r.icon}"></i></span><span><b>${r.title}</b><small>${r.desc}</small></span></button>`).join('')}</div>
    <div class="card" id="rpCard"><div id="rpControls"></div><div id="rpKpis"></div><div id="rpTable">${skeletonRows(4, 56)}</div><div class="pager" id="rpPager"></div></div>`;
  },
  mount() { rpControls(); rpLoad(); },
};

function openReport(type) {
  _rp.type = type; _rp.search = ''; _rp.dept = ''; _rp.page = 1;
  if (currentPage !== 'reports') { openPage('reports'); setTimeout(() => { _rp.type = type; document.querySelectorAll('#rpCards .report-card').forEach((c, i) => c.classList.toggle('active', Object.keys(REPORTS)[i] === type)); rpControls(); rpLoad(); }, 80); return; }
  document.querySelectorAll('#rpCards .report-card').forEach((c, i) => c.classList.toggle('active', Object.keys(REPORTS)[i] === type));
  rpControls(); rpLoad();
}

function rpControls() {
  const R = REPORTS[_rp.type], el = document.getElementById('rpControls'); if (!el) return;
  const years = [0, 1, 2, 3].map((i) => Number(cairoYMD().slice(0, 4)) - i);
  const period = R.period === 'range' ? `<input type="date" id="rpFrom" class="form-control ltr" value="${_rp.from}" onchange="rpPeriod()"><span class="muted">إلى</span><input type="date" id="rpTo" class="form-control ltr" value="${_rp.to}" onchange="rpPeriod()">
      <button class="chip" onclick="rpQuick('month')">هذا الشهر</button><button class="chip" onclick="rpQuick('last')">الشهر الماضي</button><button class="chip" onclick="rpQuick('90')">آخر 90 يومًا</button>`
    : R.period === 'month' ? `<input type="month" id="rpMonth" class="form-control ltr" value="${_rp.month}" onchange="rpPeriod()">`
      : R.period === 'year' ? `<select id="rpYear" class="form-control" onchange="rpPeriod()">${years.map((y) => `<option ${y === _rp.year ? 'selected' : ''}>${y}</option>`).join('')}</select>` : '';
  el.innerHTML = `<div class="card-head"><h3><i class="fa-solid ${R.icon}" style="color:var(--brand-2)"></i> ${R.title}</h3>
    <div class="head-actions"><button class="ghost-btn sm" onclick="rpPrint()"><i class="fa-solid fa-print"></i> طباعة</button><button class="primary-btn sm" onclick="rpExport()"><i class="fa-solid fa-file-excel"></i> تصدير Excel</button></div></div>
    <div class="toolbar">${period}<div class="search-box" style="max-width:260px"><i class="fa-solid fa-magnifying-glass"></i><input class="form-control" id="rpSearch" placeholder="بحث" value="${esc(_rp.search)}" oninput="rpSearchChanged(this.value)"></div><select class="form-control" id="rpDept" onchange="rpDeptChanged(this.value)"><option value="">كل الأقسام</option></select></div>`;
}

function rpQuick(k) {
  const today = cairoYMD();
  if (k === 'month') { _rp.from = monthStart(today); _rp.to = today; } else if (k === 'last') { const e = addDays(monthStart(today), -1); _rp.from = monthStart(e); _rp.to = e; } else { _rp.from = addDays(today, -89); _rp.to = today; }
  rpControls(); rpLoad();
}
function rpPeriod() {
  const g = (id) => document.getElementById(id);
  if (g('rpFrom')) { _rp.from = g('rpFrom').value; _rp.to = g('rpTo').value; if (!_rp.from || !_rp.to || _rp.to < _rp.from) { toast('تحقق من الفترة المختارة', 'error'); return; } }
  if (g('rpMonth')) _rp.month = g('rpMonth').value;
  if (g('rpYear')) _rp.year = Number(g('rpYear').value);
  rpLoad();
}
const rpSearchChanged = debounce((v) => { _rp.search = v.trim(); _rp.page = 1; rpRender(); }, 250);
function rpDeptChanged(v) { _rp.dept = v; _rp.page = 1; rpRender(); }
function rpGoto(p) { _rp.page = p; rpRender(); }

async function rpLoad() {
  const R = REPORTS[_rp.type], box = document.getElementById('rpTable'); if (!box) return;
  box.innerHTML = skeletonRows(4, 56); document.getElementById('rpKpis').innerHTML = '';
  const r = await R.load({ from: _rp.from, to: _rp.to, month: (_rp.month || '') + '-01', year: _rp.year });
  if (r.error) { box.innerHTML = emptyBlock('fa-triangle-exclamation', 'تعذر تحميل التقرير', r.error.message); return; }
  _rp.rows = r.data || []; _rp.page = 1;
  const sel = document.getElementById('rpDept');
  if (sel) { const ds = [...new Set(_rp.rows.map((x) => x.department).filter(Boolean))].sort(); sel.innerHTML = '<option value="">كل الأقسام</option>' + ds.map((d) => `<option value="${esc(d)}" ${d === _rp.dept ? 'selected' : ''}>${esc(d)}</option>`).join(''); sel.classList.toggle('hidden', !ds.length); }
  rpRender();
}

function rpFiltered() {
  const q = _rp.search.toLowerCase();
  return _rp.rows.filter((r) => (!_rp.dept || r.department === _rp.dept) && (!q || Object.values(r).some((v) => v != null && String(v).toLowerCase().includes(q))));
}

function rpRender() {
  const R = REPORTS[_rp.type], rows = rpFiltered(), box = document.getElementById('rpTable'); if (!box) return;
  document.getElementById('rpKpis').innerHTML = `<div class="kpi-row">${R.kpis(rows).map((k) => `<div class="kpi"><small>${k[0]}</small><b>${k[1]}</b></div>`).join('')}</div>`;
  if (!rows.length) { box.innerHTML = emptyBlock('fa-folder-open', 'لا توجد بيانات لهذا التقرير', 'غيّر الفترة أو الفلاتر.'); document.getElementById('rpPager').innerHTML = ''; return; }
  const from = (_rp.page - 1) * _rp.size, pageRows = rows.slice(from, from + _rp.size);
  box.innerHTML = `<div class="table-wrap"><table class="data-table"><thead><tr>${R.cols.map((c) => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>${pageRows.map((r) => `<tr>${R.cols.map((c) => `<td>${c[1](r)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const pages = Math.max(1, Math.ceil(rows.length / _rp.size));
  document.getElementById('rpPager').innerHTML = `<span>${fmtNum(from + 1)}–${fmtNum(Math.min(from + _rp.size, rows.length))} من ${fmtNum(rows.length)}</span><div class="btns"><button class="ghost-btn sm" ${_rp.page <= 1 ? 'disabled' : ''} onclick="rpGoto(${_rp.page - 1})"><i class="fa-solid fa-chevron-right"></i></button><span style="padding:6px 10px">${fmtNum(_rp.page)} / ${fmtNum(pages)}</span><button class="ghost-btn sm" ${_rp.page >= pages ? 'disabled' : ''} onclick="rpGoto(${_rp.page + 1})"><i class="fa-solid fa-chevron-left"></i></button></div>`;
}

function rpName() {
  const R = REPORTS[_rp.type], p = R.period === 'range' ? `${_rp.from}_${_rp.to}` : R.period === 'month' ? _rp.month : R.period === 'year' ? _rp.year : cairoYMD();
  return `${R.title.replace(/\s+/g, '-')}_${p}`;
}
function rpExport() {
  const R = REPORTS[_rp.type], rows = rpFiltered();
  if (!rows.length) { toast('لا توجد بيانات للتصدير', 'error'); return; }
  downloadCSV(`${rpName()}.csv`, R.cols.map((c) => c[0]), rows.map((r) => R.cols.map((c) => { const v = c[2](r); return v == null ? '' : v; })));
  toast('تم تصدير التقرير');
}
function rpPrint() { document.title = 'Milestones Group HR — ' + REPORTS[_rp.type].title; window.print(); document.title = 'Milestones Group HR'; }
