/* Leaves — balances and rules come from the database (companies row); the database also validates every request. */
function leaveKey(type) { return 'annual'; }
const LEAVE_STATUS = { pending: ['معلّقة', 'warning', 'fa-hourglass-half'], approved: ['مقبولة', 'success', 'fa-circle-check'], rejected: ['مرفوضة', 'danger', 'fa-circle-xmark'] };
function leaveBadge(s) { const m = LEAVE_STATUS[s] || [s, 'muted', 'fa-circle']; return `<span class="badge ${m[1]}"><i class="fa-solid ${m[2]}"></i> ${m[0]}</span>`; }
function leavePeriod(l) { const a = fmtDateAr(l.start_date, { day: 'numeric', month: 'short' }), b = fmtDateAr(l.end_date, { day: 'numeric', month: 'short', year: 'numeric' }); return l.start_date === l.end_date ? fmtDateAr(l.start_date) : `${a} ← ${b}`; }

let _lv = { tab: 'pending', page: 1, size: 12, search: '', total: 0, counts: {}, rows: [], bal: new Map() };

window.PAGES.leaves = {
  render() { return session.role === 'manager' ? leavesManagerRender() : leavesEmployeeRender(); },
  mount() { return session.role === 'manager' ? leavesManagerMount() : leavesEmployeeMount(); },
};

/* =============================== manager =============================== */
function leavesManagerRender() {
  _lv = { tab: 'pending', page: 1, size: 12, search: '', total: 0, counts: {}, rows: [], bal: new Map() };
  return `
  <div class="page-head"><div><h1>طلبات الإجازات</h1><p>راجع الطلبات واتخذ قرارك، والرصيد المتاح محسوب تلقائيًا حسب اللائحة الداخلية.</p></div>
    <div class="head-actions"><button class="ghost-btn" onclick="openPage('rules')"><i class="fa-solid fa-scale-balanced"></i> اللائحة الداخلية</button><button class="ghost-btn" onclick="openPage('reports')"><i class="fa-solid fa-file-lines"></i> تقرير أرصدة الإجازات</button></div></div>
  <div class="stats-grid" id="lvStats">${Array.from({ length: 4 }, () => '<div class="skeleton" style="height:120px"></div>').join('')}</div>
  <div class="card">
    <div class="toolbar" style="justify-content:space-between">
      <div class="tabs" id="lvTabs"></div>
      <div class="search-box" style="max-width:320px"><i class="fa-solid fa-magnifying-glass"></i><input class="form-control" id="lvSearch" placeholder="ابحث باسم الموظف" oninput="lvSearchChanged(this.value)"></div>
    </div>
    <div id="lvTable">${skeletonRows(5, 60)}</div>
    <div class="pager" id="lvPager"></div>
  </div>
  <div class="card leave-team-balances-card" style="margin-top:16px">
    <div class="card-head"><div><h2>أرصدة الإجازات لكل الموظفين</h2><p class="muted">الرصيد المتبقي للسنة الحالية، للموظفين التابعين لشركتك.</p></div><span class="badge info" id="lvBalanceYear"></span></div>
    <div id="lvTeamBalances">${skeletonRows(4, 54)}</div>
  </div>`;
}

async function leavesManagerMount() {
  const sync = await supabaseClient.rpc('sync_absence_leave_balance_usage');
  if (sync.error) console.warn('تعذر تحديث استهلاك رصيد الغياب تلقائيًا:', sync.error.message);
  await Promise.all([lvLoadCounts(), lvLoadPage(), lvLoadTeamBalances()]);
}

async function lvLoadCounts() {
  const today = cairoYMD();
  const head = (f) => f(supabaseClient.from('leaves').select('id', { count: 'exact', head: true }));
  const [p, a, r, now] = await Promise.all([
    head((q) => q.eq('status', 'pending')), head((q) => q.eq('status', 'approved')), head((q) => q.eq('status', 'rejected')),
    head((q) => q.eq('status', 'approved').lte('start_date', today).gte('end_date', today)),
  ]);
  _lv.counts = { pending: p.count || 0, approved: a.count || 0, rejected: r.count || 0 }; _lv.counts.all = _lv.counts.pending + _lv.counts.approved + _lv.counts.rejected;
  const st = document.getElementById('lvStats'); if (!st) return;
  st.innerHTML = [
    statCard('fa-hourglass-half', 'orange', 'بانتظار قرارك', fmtNum(_lv.counts.pending)),
    statCard('fa-umbrella-beach', 'blue', 'في إجازة اليوم', fmtNum(now.count || 0)),
    statCard('fa-circle-check', 'green', 'طلبات مقبولة', fmtNum(_lv.counts.approved)),
    statCard('fa-circle-xmark', 'red', 'طلبات مرفوضة', fmtNum(_lv.counts.rejected)),
  ].join('');
  const tabs = [['pending', 'معلّقة'], ['approved', 'مقبولة'], ['rejected', 'مرفوضة'], ['all', 'الكل']];
  document.getElementById('lvTabs').innerHTML = tabs.map(([k, l]) => `<button class="tab ${_lv.tab === k ? 'active' : ''}" onclick="lvSetTab('${k}')">${l} <span class="n">${fmtNum(_lv.counts[k] || 0)}</span></button>`).join('');
  refreshNavBadges();
}

function lvSetTab(k) { _lv.tab = k; _lv.page = 1; lvLoadCounts(); lvLoadPage(); }
const lvSearchChanged = debounce((v) => { _lv.search = v.trim(); _lv.page = 1; lvLoadPage(); }, 350);
function lvGoto(p) { _lv.page = p; lvLoadPage(); }

async function lvLoadPage() {
  const box = document.getElementById('lvTable'); if (!box) return;
  let q = supabaseClient.from('leaves').select('id,leave_type,start_date,end_date,days,reason,status,rejection_reason,attachment_path,created_at,employee_id,balance_days,employees!inner(full_name,department,employee_code)', { count: 'exact' });
  if (_lv.tab !== 'all') q = q.eq('status', _lv.tab);
  if (_lv.search) q = q.ilike('employees.full_name', `%${_lv.search.replace(/[%,]/g, ' ')}%`);
  const from = (_lv.page - 1) * _lv.size;
  const r = await q.order('created_at', { ascending: false }).range(from, from + _lv.size - 1);
  if (r.error) { box.innerHTML = emptyBlock('fa-triangle-exclamation', 'تعذر تحميل الطلبات', r.error.message); return; }
  _lv.rows = r.data || []; _lv.total = r.count || 0;
  // balances for the employees on this page (one aggregated call per year)
  const years = [...new Set(_lv.rows.map((l) => Number(l.start_date.slice(0, 4))))];
  _lv.bal = new Map();
  await Promise.all(years.map(async (y) => {
    const ids = [...new Set(_lv.rows.filter((l) => Number(l.start_date.slice(0, 4)) === y).map((l) => l.employee_id))];
    const b = await supabaseClient.rpc('leave_balances', { p_employee_ids: ids, p_year: y });
    (b.data || []).forEach((x) => _lv.bal.set(`${x.employee_id}|${x.policy_key}|${y}`, x));
  }));
  lvRenderTable();
}

async function lvLoadTeamBalances() {
  const box = document.getElementById('lvTeamBalances'); if (!box) return;
  const year = Number(cairoYMD().slice(0, 4));
  const yearLabel = document.getElementById('lvBalanceYear'); if (yearLabel) yearLabel.textContent = `السنة ${year}`;
  const staffResult = await fetchAllRows(() => supabaseClient.from('employees').select('id,full_name,employee_code,department,leave_balance_days').eq('company_id', session.company_id).order('full_name'), 10000);
  if (staffResult.error) { box.innerHTML = emptyBlock('fa-triangle-exclamation', 'تعذر تحميل أرصدة الموظفين', staffResult.error.message); return; }
  const staff = staffResult.data || [];
  if (!staff.length) { box.innerHTML = emptyBlock('fa-users-slash', 'لا يوجد موظفون مسجلون'); return; }
  const byEmployee = new Map();
  const idBatches = [];
  for (let i = 0; i < staff.length; i += 250) idBatches.push(staff.slice(i, i + 250).map((e) => e.id));
  for (let i = 0; i < idBatches.length; i += 4) {
    const results = await Promise.all(idBatches.slice(i, i + 4).map((ids) => supabaseClient.rpc('leave_balances', { p_employee_ids: ids, p_year: year })));
    const failed = results.find((result) => result.error);
    if (failed) { box.innerHTML = emptyBlock('fa-triangle-exclamation', 'تعذر تحميل أرصدة الموظفين', failed.error.message); return; }
    results.forEach((result) => (result.data || []).filter((b) => b.policy_key === 'annual').forEach((b) => byEmployee.set(b.employee_id, b)));
  }
  box.innerHTML = `<div class="table-wrap"><table class="data-table"><thead><tr><th>الموظف</th><th>القسم</th><th>الرصيد المتبقي</th></tr></thead><tbody>${staff.map((e) => {
    const b = byEmployee.get(e.id);
    const quota = b?.quota ?? e.leave_balance_days ?? null;
    const remaining = b?.remaining ?? null;
    const balanceText = remaining == null ? '<span class="muted">غير متاح</span>' : `<b>${fmtNum(remaining)}</b> <small class="muted">من ${quota == null ? '—' : fmtNum(quota)} يوم</small>`;
    return `<tr><td><div class="person">${avatarHtml(e.full_name, null, 'sm')}<div><b>${esc(e.full_name || '—')}</b><small class="muted">${esc(e.employee_code || '')}</small></div></div></td><td>${esc(e.department || '—')}</td><td>${balanceText}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}

function lvBalanceCell(l) {
  const k = 'annual';
  const b = _lv.bal.get(`${l.employee_id}|${k}|${l.start_date.slice(0, 4)}`); if (!b) return '—';
  if (l.status === 'pending') {
    const before = b.remaining + l.days;
    return `<b>${fmtNum(before)}</b> <i class="fa-solid fa-arrow-left muted"></i> <b style="color:${b.remaining === 0 ? 'var(--warning)' : 'var(--success)'}">${fmtNum(b.remaining)}</b><br><small class="muted">من ${fmtNum(b.quota)} يوم</small>`;
  }
  return `<b>${fmtNum(b.remaining)}</b> <small class="muted">متبقي من ${fmtNum(b.quota)}</small>`;
}

function lvRenderTable() {
  const box = document.getElementById('lvTable'); if (!box) return;
  if (!_lv.rows.length) { box.innerHTML = emptyBlock('fa-umbrella-beach', _lv.search ? 'لا توجد نتائج مطابقة' : _lv.tab === 'pending' ? 'لا توجد طلبات معلّقة' : 'لا توجد طلبات', _lv.tab === 'pending' && !_lv.search ? 'كل الطلبات تمت مراجعتها 🎉' : ''); document.getElementById('lvPager').innerHTML = ''; return; }
  box.innerHTML = `<div class="table-wrap"><table class="data-table"><thead><tr><th>الموظف</th><th>نوع الإجازة</th><th>الفترة</th><th>الأيام</th><th>الرصيد (قبل ← بعد)</th><th>الحالة</th><th></th></tr></thead><tbody>
  ${_lv.rows.map((l) => `<tr>
    <td><div class="person">${avatarHtml(l.employees.full_name, null, 'sm')}<div><b>${esc(l.employees.full_name)}</b><small>${esc(l.employees.department || '')}</small></div></div></td>
    <td>${esc(leaveTypeLabel(l.leave_type))}${l.attachment_path ? ' <i class="fa-solid fa-paperclip muted" title="مرفق"></i>' : ''}</td>
    <td>${esc(leavePeriod(l))}<br><small class="muted">قُدّم ${esc(timeAgo(l.created_at))}</small></td>
    <td class="num"><b>${fmtNum(l.days)}</b></td>
    <td>${lvBalanceCell(l)}</td>
    <td>${leaveBadge(l.status)}${l.status === 'rejected' && l.rejection_reason ? `<br><small class="muted">${esc(l.rejection_reason)}</small>` : ''}</td>
    <td style="white-space:nowrap"><button class="action-btn" title="تفاصيل" onclick="openLeaveDetails('${l.id}')"><i class="fa-solid fa-eye"></i></button>${l.status === 'pending' ? `<button class="action-btn ok" title="موافقة" onclick="decideLeave('${l.id}','approved')"><i class="fa-solid fa-check"></i></button><button class="action-btn danger" title="رفض" onclick="decideLeave('${l.id}','rejected')"><i class="fa-solid fa-xmark"></i></button>` : ''}</td>
  </tr>`).join('')}</tbody></table></div>`;
  const pages = Math.max(1, Math.ceil(_lv.total / _lv.size));
  document.getElementById('lvPager').innerHTML = `<span>${fmtNum((_lv.page - 1) * _lv.size + 1)}–${fmtNum(Math.min(_lv.page * _lv.size, _lv.total))} من ${fmtNum(_lv.total)}</span><div class="btns"><button class="ghost-btn sm" ${_lv.page <= 1 ? 'disabled' : ''} onclick="lvGoto(${_lv.page - 1})"><i class="fa-solid fa-chevron-right"></i></button><span style="padding:6px 10px">${fmtNum(_lv.page)} / ${fmtNum(pages)}</span><button class="ghost-btn sm" ${_lv.page >= pages ? 'disabled' : ''} onclick="lvGoto(${_lv.page + 1})"><i class="fa-solid fa-chevron-left"></i></button></div>`;
}

async function decideLeave(id, status) {
  if (status === 'rejected') {
    openModal(`<div class="modal-head"><h3>رفض طلب الإجازة</h3><button class="close" onclick="closeModal()">×</button></div>
      <div class="modal-body"><div class="form-group"><label>سبب الرفض (اختياري، يظهر للموظف)</label><textarea id="rejReason" class="form-control" maxlength="240" placeholder="مثال: ضغط العمل في هذه الفترة"></textarea></div></div>
      <div class="modal-foot"><button class="ghost-btn" onclick="closeModal()">إلغاء</button><button class="danger-btn" onclick="confirmReject('${id}')"><i class="fa-solid fa-xmark"></i> تأكيد الرفض</button></div>`);
    return;
  }
  const r = await supabaseClient.from('leaves').update({ status: 'approved' }).eq('id', id).eq('status', 'pending').select('id');
  if (r.error) { toast('تعذر الاعتماد: ' + r.error.message, 'error'); return; }
  if (!r.data || !r.data.length) { toast('تم اتخاذ قرار في هذا الطلب مسبقًا', 'error'); } else toast('تمت الموافقة وتم إبلاغ الموظف');
  afterLeaveDecision();
}
async function confirmReject(id) {
  const reason = (document.getElementById('rejReason').value || '').trim();
  const r = await supabaseClient.from('leaves').update({ status: 'rejected', rejection_reason: reason || null }).eq('id', id).eq('status', 'pending').select('id');
  closeModal();
  if (r.error) { toast('تعذر الرفض: ' + r.error.message, 'error'); return; }
  if (!r.data || !r.data.length) toast('تم اتخاذ قرار في هذا الطلب مسبقًا', 'error'); else toast('تم رفض الطلب وإبلاغ الموظف');
  afterLeaveDecision();
}
function afterLeaveDecision() { if (currentPage === 'leaves') { lvLoadCounts(); lvLoadPage(); } else if (currentPage === 'dashboard') openPage('dashboard'); else refreshNavBadges(); }

async function openLeaveDetails(id) {
  const r = await supabaseClient.from('leaves').select('*,employees(full_name,department,job_title,employee_code)').eq('id', id).maybeSingle();
  const l = r.data; if (!l) return;
  const year = Number(l.start_date.slice(0, 4));
  const b = await supabaseClient.rpc('leave_balances', { p_employee_ids: [l.employee_id], p_year: year });
  const att = l.attachment_path ? `<button class="ghost-btn sm" onclick="openLeaveAttachment('${jsq(l.attachment_path)}')"><i class="fa-solid fa-paperclip"></i> عرض المرفق</button>` : '<span class="muted">لا يوجد مرفق</span>';
  openModal(`<div class="modal-head"><h3>تفاصيل طلب الإجازة</h3><button class="close" onclick="closeModal()">×</button></div>
  <div class="modal-body">
    <div class="person" style="margin-bottom:16px">${avatarHtml(l.employees?.full_name, null)}<div><b style="font-size:1.1rem">${esc(l.employees?.full_name || '')}</b><small>${esc(l.employees?.job_title || '')} • ${esc(l.employees?.department || '')}</small></div><span style="margin-inline-start:auto">${leaveBadge(l.status)}</span></div>
    <div class="info-grid" style="margin-bottom:16px"><div class="info-tile"><small>نوع الإجازة</small><b>${esc(leaveTypeLabel(l.leave_type))}</b></div><div class="info-tile"><small>الفترة</small><b>${esc(leavePeriod(l))}</b></div><div class="info-tile"><small>عدد أيام العمل</small><b>${fmtNum(l.days)} يوم</b></div><div class="info-tile"><small>تاريخ الطلب</small><b>${esc(fmtDateAr(l.created_at.slice(0, 10)))}</b></div></div>
    <div class="form-group"><label>السبب</label><div class="info-tile">${esc(l.reason || '—')}</div></div>
    ${l.status === 'rejected' && l.rejection_reason ? `<div class="form-group"><label>سبب الرفض</label><div class="info-tile">${esc(l.rejection_reason)}</div></div>` : ''}
    <div class="form-group"><label>المرفق</label>${att}</div>
    <label class="field-label">رصيد الإجازات الموحد لعام ${year}</label><div class="balance-grid" style="margin:0">${balanceCards(b.data || [])}</div>
  </div>
  <div class="modal-foot">${l.status === 'pending' ? `<button class="danger-btn" onclick="closeModal();decideLeave('${l.id}','rejected')"><i class="fa-solid fa-xmark"></i> رفض</button><button class="primary-btn" onclick="closeModal();decideLeave('${l.id}','approved')"><i class="fa-solid fa-check"></i> موافقة</button>` : '<button class="ghost-btn" onclick="closeModal()">إغلاق</button>'}</div>`);
  document.getElementById('modal').classList.add('wide');
}

async function openLeaveAttachment(path) {
  const r = await supabaseClient.storage.from('leave-attachments').createSignedUrl(path, 600);
  if (r.error || !r.data) { toast('تعذر فتح المرفق', 'error'); return; }
  window.open(r.data.signedUrl, '_blank', 'noopener');
}

/* =============================== employee =============================== */
let _le = { rows: [], absences: [], absenceError: null, tab: 'all', emp: null, bal: [], rules: null };

function leavesEmployeeRender() {
  return `
  <div class="page-head"><div><h1>إجازاتي</h1><p>رصيدك محسوب تلقائيًا حسب اللائحة الداخلية للشركة.</p></div><div class="head-actions"><button class="primary-btn" onclick="openLeaveRequest()"><i class="fa-solid fa-plus"></i> طلب إجازة جديد</button></div></div>
  <div class="balance-grid" id="leBalances">${skeletonRows(1, 96)}</div>
  <div class="card"><div class="toolbar"><div class="tabs" id="leTabs"></div></div><div id="leList">${skeletonRows(4, 60)}</div></div>
  <div class="card" style="margin-top:16px"><div style="margin-bottom:14px"><h2 style="margin:0 0 6px">أيام الغياب</h2><p class="muted" style="margin:0">تظهر هنا أيام الغياب المسجلة على حسابك بعد انتهاء الدوام بتوقيت القاهرة.</p></div><div id="leAbsenceList">${skeletonRows(2, 56)}</div></div>`;
}

async function leavesEmployeeMount() {
  _le.emp = (await supabaseClient.from('employees').select('id,company_id').eq('profile_id', session.id).maybeSingle()).data;
  if (_le.emp?.id) {
    const sync = await supabaseClient.rpc('sync_absence_leave_balance_usage', { p_employee_ids: [_le.emp.id] });
    if (sync.error) console.warn('تعذر تحديث استهلاك رصيد الغياب تلقائيًا:', sync.error.message);
  }
  _le.rules = await companyRulesRow();
  await leReload();
}

async function leReload() {
  if (!_le.emp) { const el = document.getElementById('leList'); if (el) el.innerHTML = emptyBlock('fa-user-slash', 'لا يوجد ملف موظف مرتبط بحسابك'); return; }
  const [rows, bal, absences] = await Promise.all([
    fetchAllRows(() => supabaseClient.from('leaves').select('*').eq('employee_id', _le.emp.id).order('created_at', { ascending: false })),
    supabaseClient.rpc('leave_balances', { p_employee_ids: [_le.emp.id], p_year: null }),
    fetchAllRows(() => supabaseClient.from('absence_deductions').select('absence_date').eq('employee_id', _le.emp.id).order('absence_date', { ascending: false })),
  ]);
  _le.rows = rows.data || []; _le.absences = absences.data || []; _le.absenceError = absences.error || null; _le.bal = bal.data || [];
  const bEl = document.getElementById('leBalances'); if (bEl) bEl.innerHTML = balanceCards(_le.bal);
  leRender();
}

function leSetTab(k) { _le.tab = k; leRender(); }
function leRender() {
  const list = document.getElementById('leList'); if (!list) return;
  leRenderAbsences();
  const c = { all: _le.rows.length, pending: 0, approved: 0, rejected: 0 }; _le.rows.forEach((l) => { c[l.status] = (c[l.status] || 0) + 1; });
  document.getElementById('leTabs').innerHTML = [['all', 'الكل'], ['pending', 'معلّقة'], ['approved', 'مقبولة'], ['rejected', 'مرفوضة']].map(([k, l]) => `<button class="tab ${_le.tab === k ? 'active' : ''}" onclick="leSetTab('${k}')">${l} <span class="n">${fmtNum(c[k] || 0)}</span></button>`).join('');
  const rows = _le.tab === 'all' ? _le.rows : _le.rows.filter((l) => l.status === _le.tab);
  if (!rows.length) { list.innerHTML = emptyBlock('fa-umbrella-beach', 'لا توجد طلبات هنا', 'اضغط "طلب إجازة جديد" لتقديم أول طلب.'); return; }
  list.innerHTML = `<div class="table-wrap"><table class="data-table"><thead><tr><th>الطلب</th><th>الفترة</th><th>الأيام</th><th>السبب</th><th>الحالة</th><th></th></tr></thead><tbody>${rows.map((l) => `<tr>
    <td><b>إجازة يومية</b>${l.attachment_path ? ' <i class="fa-solid fa-paperclip muted"></i>' : ''}<br><small class="muted">قُدّم ${esc(timeAgo(l.created_at))}</small></td>
    <td>${esc(leavePeriod(l))}</td><td class="num"><b>${fmtNum(l.days)}</b></td>
    <td style="max-width:240px">${esc(l.reason || '—')}</td>
    <td>${leaveBadge(l.status)}${l.status === 'rejected' && l.rejection_reason ? `<br><small class="muted">السبب: ${esc(l.rejection_reason)}</small>` : ''}</td>
    <td style="white-space:nowrap"><button class="action-btn" title="التفاصيل الكاملة" onclick="openMyLeaveDetails('${l.id}')"><i class="fa-solid fa-eye"></i></button>${l.status === 'pending' ? `<button class="action-btn" title="تعديل" onclick="openLeaveRequest('${l.id}')"><i class="fa-solid fa-pen"></i></button><button class="action-btn danger" title="حذف" onclick="deleteMyLeave('${l.id}')"><i class="fa-solid fa-trash"></i></button>` : ''}</td>
  </tr>`).join('')}</tbody></table></div>`;
}

function leRenderAbsences() {
  const box = document.getElementById('leAbsenceList'); if (!box) return;
  if (_le.absenceError) { box.innerHTML = emptyBlock('fa-triangle-exclamation', 'تعذر تحميل أيام الغياب', ''); return; }
  if (!_le.absences.length) { box.innerHTML = emptyBlock('fa-circle-check', 'لا توجد أيام غياب مسجلة', 'لن يُحتسب غياب اليوم قبل نهاية الدوام الساعة 5 مساءً بتوقيت القاهرة.'); return; }
  box.innerHTML = `<div class="table-wrap"><table class="data-table"><thead><tr><th>أيام الغياب المسجلة</th></tr></thead><tbody>${_le.absences.map((a) => `<tr><td><span class="badge danger"><i class="fa-solid fa-user-xmark"></i> غاب يوم ${esc(fmtDateAr(a.absence_date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}</span></td></tr>`).join('')}</tbody></table></div>`;
}

async function openMyLeaveDetails(id) {
  const l = _le.rows.find(x => String(x.id) === String(id));
  if (!l) { toast('تعذر العثور على طلب الإجازة', 'error'); return; }
  const attachment = l.attachment_path ? `<button class="ghost-btn sm" onclick="openLeaveAttachment('${jsq(l.attachment_path)}')"><i class="fa-solid fa-paperclip"></i> عرض المرفق</button>` : '<span class="muted">لا يوجد مرفق</span>';
  const submitted = l.created_at ? fmtDateAr(l.created_at.slice(0, 10), { day: 'numeric', month: 'long', year: 'numeric' }) : '—';
  openModal(`<div class="modal-head"><h3>تفاصيل طلب الإجازة</h3><button class="close" onclick="closeModal()">×</button></div><div class="modal-body"><div class="info-grid" style="margin-bottom:16px"><div class="info-tile"><small>الطلب</small><b>إجازة</b></div><div class="info-tile"><small>الفترة</small><b>${esc(leavePeriod(l))}</b></div><div class="info-tile"><small>أيام العمل</small><b>${fmtNum(l.days)} يوم</b></div><div class="info-tile"><small>الحالة</small><b>${leaveBadge(l.status)}</b></div><div class="info-tile"><small>تاريخ التقديم</small><b>${esc(submitted)}</b></div></div><div class="form-group"><label>السبب</label><div class="info-tile">${esc(l.reason || 'لم يُذكر سبب')}</div></div>${l.status === 'rejected' ? `<div class="form-group"><label>سبب الرفض</label><div class="info-tile">${esc(l.rejection_reason || 'لم يُسجل سبب للرفض')}</div></div>` : ''}<div class="form-group"><label>المرفق</label>${attachment}</div></div><div class="modal-foot">${l.status === 'pending' ? `<button class="ghost-btn" onclick="closeModal();openLeaveRequest('${l.id}')">تعديل الطلب</button><button class="danger-btn" onclick="closeModal();deleteMyLeave('${l.id}')">حذف الطلب</button>` : ''}<button class="ghost-btn" onclick="closeModal()">إغلاق</button></div>`);
}



/* working days between two dates according to the company rules (same rule the database applies) */
function workingDaysBetween(a, b, rules) {
  const wd = rules.work_days || [0, 1, 2, 3, 4]; let n = 0;
  for (let d = a; d <= b; d = addDays(d, 1)) if (wd.includes(dowOf(d))) n++;
  return n;
}

let _lrEditing = null, _lrBalCache = {};
async function openLeaveRequest(id) {
  if (session.role !== 'employee') { toast('تقديم الإجازات متاح للموظفين فقط', 'error'); return; }
  if (!_le.emp) _le.emp = (await supabaseClient.from('employees').select('id,company_id').eq('profile_id', session.id).maybeSingle()).data;
  _le.rules = await companyRulesRow();
  _lrEditing = id ? (_le.rows.find((l) => l.id === id) || (await supabaseClient.from('leaves').select('*').eq('id', id).maybeSingle()).data) : null;
  const l = _lrEditing || {}, today = cairoYMD();
  openModal(`<div class="modal-head"><h3>${_lrEditing ? 'تعديل طلب الإجازة' : 'طلب إجازة جديد'}</h3><button class="close" onclick="closeModal()">×</button></div>
  <div class="modal-body">
    <div class="info-tile" style="margin-bottom:14px"><b>نوع الطلب: إجازة يومية</b></div>
    <div class="form-grid"><div class="form-group"><label>من تاريخ</label><input id="lr-start" type="date" class="form-control ltr" value="${esc(l.start_date || today)}" onchange="lrPreview()"></div>
    <div class="form-group"><label>إلى تاريخ</label><input id="lr-end" type="date" class="form-control ltr" value="${esc(l.end_date || today)}" onchange="lrPreview()"></div></div>
    <div class="leave-preview" id="lr-preview"></div>
    <div class="form-group"><label>السبب</label><textarea id="lr-reason" class="form-control" maxlength="400" placeholder="اكتب سبب الإجازة باختصار">${esc(l.reason || '')}</textarea></div>
    <div class="form-group"><label>مرفق (اختياري — صورة أو PDF حتى 5 ميجا)${l.attachment_path ? ' <small class="muted">يوجد مرفق حالي، اختيار ملف جديد يستبدله</small>' : ''}</label><input id="lr-file" type="file" class="form-control" accept="image/*,application/pdf"></div>
    <p class="error-text hidden" id="lr-error"></p>
  </div>
  <div class="modal-foot"><button class="ghost-btn" onclick="closeModal()">إلغاء</button><button class="primary-btn" id="lr-save" onclick="saveMyLeave()"><i class="fa-solid fa-paper-plane"></i> ${_lrEditing ? 'حفظ التعديل' : 'إرسال الطلب'}</button></div>`);
  document.getElementById('modal').classList.remove('wide');
  lrPreview();
}

async function lrPreview() {
  const a = document.getElementById('lr-start').value, b = document.getElementById('lr-end').value, box = document.getElementById('lr-preview');
  if (!a || !b || b < a) { box.innerHTML = '<div class="pv bad"><small>تحقق من التواريخ</small><b>تاريخ النهاية قبل البداية</b></div>'; return; }
  const days = workingDaysBetween(a, b, _le.rules || {}), key = 'annual', year = a.slice(0, 4);
  if (!_lrBalCache[year]) { const r = await supabaseClient.rpc('leave_balances', { p_employee_ids: [_le.emp.id], p_year: Number(year) }); _lrBalCache[year] = r.data || []; }
  const bal = _lrBalCache[year].find((x) => x.policy_key === key) || { quota: 0, remaining: 0 };
  const editing = _lrEditing && leaveKey(_lrEditing.leave_type) === key && String(_lrEditing.start_date).slice(0, 4) === year && ['pending', 'approved'].includes(_lrEditing.status) ? _lrEditing.days : 0;
  const available = bal.remaining + editing, after = available - days, ok = days > 0 && after >= 0;
  box.innerHTML = `<div class="pv"><small>أيام العمل المطلوبة</small><b>${fmtNum(days)}</b></div><div class="pv"><small>رصيد إجازاتك المتاح</small><b>${fmtNum(available)}</b></div><div class="pv ${ok ? 'good' : 'bad'}"><small>${ok ? 'يتبقى بعد الطلب' : days <= 0 ? 'الفترة كلها عطلة' : 'الرصيد غير كافٍ'}</small><b>${days <= 0 ? '—' : fmtNum(Math.max(after, 0))}</b></div>`;
}

async function saveMyLeave() {
  const btn = document.getElementById('lr-save'), err = document.getElementById('lr-error');
  const a = document.getElementById('lr-start').value, b = document.getElementById('lr-end').value, reason = document.getElementById('lr-reason').value.trim(), file = document.getElementById('lr-file').files[0];
  const fail = (m) => { err.textContent = m; err.classList.remove('hidden'); btn.disabled = false; };
  err.classList.add('hidden');
  if (!a || !b || b < a) return fail('تحقق من تاريخ البداية والنهاية');
  if (file && file.size > 5 * 1024 * 1024) return fail('حجم الملف أكبر من 5 ميجا');
  btn.disabled = true;
  let path = _lrEditing ? _lrEditing.attachment_path : null, oldPath = null;
  if (file) {
    const up = `${_le.emp.company_id}/${_le.emp.id}/${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const u = await supabaseClient.storage.from('leave-attachments').upload(up, file, { upsert: false });
    if (u.error) return fail('تعذر رفع المرفق: ' + u.error.message);
    oldPath = path; path = up;
  }
  const payload = { leave_type: _lrEditing?.leave_type || 'إجازة سنوية', start_date: a, end_date: b, reason: reason || null, attachment_path: path };
  const res = _lrEditing
    ? await supabaseClient.from('leaves').update(payload).eq('id', _lrEditing.id).eq('status', 'pending').select('id')
    : await supabaseClient.from('leaves').insert({ ...payload, company_id: _le.emp.company_id, employee_id: _le.emp.id, employee_profile_id: session.id, status: 'pending' }).select('id');
  if (res.error) { if (file) await supabaseClient.storage.from('leave-attachments').remove([path]); return fail(res.error.message); }
  if (_lrEditing && !(res.data || []).length) { return fail('لا يمكن تعديل الطلب بعد اتخاذ قرار فيه'); }
  if (oldPath) await supabaseClient.storage.from('leave-attachments').remove([oldPath]);
  closeModal(); _lrBalCache = {};
  toast(_lrEditing ? 'تم تعديل الطلب وإبلاغ الإدارة' : 'تم إرسال الطلب إلى الإدارة');
  if (currentPage === 'leaves') leReload(); else if (currentPage === 'dashboard') openPage('dashboard');
}

async function deleteMyLeave(id) {
  const l = _le.rows.find((x) => x.id === id); if (!l) return;
  if (!confirm('هل تريد حذف طلب الإجازة؟ سيتم إلغاؤه نهائيًا.')) return;
  const r = await supabaseClient.from('leaves').delete().eq('id', id).eq('status', 'pending').select('id');
  if (r.error) { toast('تعذر الحذف: ' + r.error.message, 'error'); return; }
  if (!(r.data || []).length) { toast('لا يمكن حذف الطلب بعد اتخاذ قرار فيه', 'error'); leReload(); return; }
  if (l.attachment_path) await supabaseClient.storage.from('leave-attachments').remove([l.attachment_path]);
  _lrBalCache = {}; toast('تم حذف الطلب'); leReload();
}
