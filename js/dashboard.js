/* Dashboards. All counts come from the database (aggregated there), so they stay fast with thousands of employees. */
let _rulesCache = null;
async function companyRulesRow() {
  if (_rulesCache && _rulesCache.at > Date.now() - 300000 && _rulesCache.company === session.company_id) return _rulesCache.row;
  const r = await supabaseClient.from('companies').select('work_start_time,work_end_time,late_grace_minutes,work_days,annual_leave_days,emergency_leave_days,sick_leave_days,late_deduction_per_day,absence_deduction_per_day').eq('id', session.company_id).maybeSingle();
  _rulesCache = { at: Date.now(), company: session.company_id, row: {work_start_time:'09:00',work_end_time:'17:00',late_grace_minutes:30,work_days:[0,1,2,3,4],annual_leave_days:0,emergency_leave_days:0,sick_leave_days:0,late_deduction_per_day:0,absence_deduction_per_day:0} };
  return _rulesCache.row;
}
function cairoMinutes(iso) { const p = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)).split(':'); return Number(p[0]) * 60 + Number(p[1]); }
function lateMinutesOf(iso, rules) {
  const [h, m] = String(rules.work_start_time || '09:00').split(':').map(Number);
  const diff = cairoMinutes(iso) - (h * 60 + m);
  return diff > (rules.late_grace_minutes || 0) ? diff : 0;
}
const WD_SHORT = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
function dowOf(ymd) { return new Date(ymd + 'T12:00:00Z').getUTCDay(); }
function plural(n, one, two, few, many) { return n === 1 ? one : n === 2 ? two : n >= 3 && n <= 10 ? `${n} ${few}` : `${n} ${many}`; }

window.PAGES.dashboard = {
  render() { return session.role === 'manager' ? managerDashRender() : employeeDashRender(); },
  mount() { return session.role === 'manager' ? managerDashMount() : employeeDashMount(); },
};

/* ============================== manager ============================== */
function managerDashRender() {
  return `
  <div class="hero-card">
    <div><h2>${esc(greeting())}، ${esc(uiDisplayName())} 👋</h2><p>${esc(longToday())} <span class="live" id="dashLive" style="margin-inline-start:10px">مباشر</span></p></div>
    <div class="head-actions">
      <button class="ghost-btn" onclick="openPage('leaves')"><i class="fa-solid fa-umbrella-beach"></i> طلبات الإجازات <span class="badge danger hidden" id="dashPendingBadge"></span></button>
      <button class="primary-btn" onclick="openEmployeeModal()"><i class="fa-solid fa-user-plus"></i> إضافة موظف</button>
    </div>
  </div>
  <div class="stats-grid cols-6" id="dashStats">${Array.from({ length: 6 }, () => '<div class="skeleton" style="height:128px"></div>').join('')}</div>
  <div class="grid-main">
    <div class="card"><div class="card-head"><h3>الحضور خلال آخر 7 أيام</h3><button class="link" onclick="openPage('analytics')">كل التحليلات <i class="fa-solid fa-arrow-left"></i></button></div>
      <div class="chart-box"><canvas id="dashAttChart"></canvas></div><div class="insight hidden" id="dashInsight"></div></div>
    <div class="card"><div class="card-head"><h3>آخر تسجيلات اليوم</h3><button class="link" onclick="openPage('attendance')">عرض الكل</button></div><div id="dashRecent">${skeletonRows(5, 54)}</div></div>
  </div>
  ${dayCalendarCard()}
  <div class="grid-2">
    <div class="card"><div class="card-head"><h3>إجازات بانتظار قرارك</h3><button class="link" onclick="openPage('leaves')">عرض الكل</button></div><div id="dashLeaves">${skeletonRows(3, 64)}</div></div>
    <div class="card"><div class="card-head"><h3>مأموريات بانتظار الاعتماد</h3><button class="link" onclick="openPage('missions')">عرض الكل</button></div><div id="dashMissions">${skeletonRows(3, 64)}</div></div>
  </div>`;
}

async function managerDashMount() {
  const load = async () => {
    if (currentPage !== 'dashboard' || !session) return;
    const today = cairoYMD(), from = addDays(today, -6);
    const [daily, staff, recent, pend, missions, rules] = await Promise.all([
      supabaseClient.rpc('analytics_attendance_daily', { p_from: from, p_to: today }),
      supabaseClient.rpc('staff_count'),
      supabaseClient.from('attendance').select('id,check_in,check_out,work_hours,employees(full_name,department)').gte('check_in', cairoMidnightISO()).order('check_in', { ascending: false }).limit(8),
      supabaseClient.from('leaves').select('id,leave_type,start_date,end_date,days,balance_days,employees(full_name)', { count: 'exact' }).eq('status', 'pending').order('created_at', { ascending: false }).limit(4),
      supabaseClient.from('missions').select('id,title,destination,start_date,employees(full_name)', { count: 'exact' }).eq('status', 'pending_approval').order('start_date', { ascending: false }).limit(4),
      companyRulesRow(),
    ]);
    if (currentPage !== 'dashboard') return;
    const rows = daily.data || [], t0 = rows[rows.length - 1] || {};
    const total = staff.data || 0, workday = !!t0.workday;
    const rate = workday && t0.expected ? pct(t0.present, t0.expected) : null;
    const notYet = workday ? t0.absent || 0 : 0;
    document.getElementById('dashStats').innerHTML = [
      statCard('fa-users', 'purple', 'إجمالي الموظفين', fmtNum(total)),
      statCard('fa-user-check', 'green', 'حاضرون اليوم', fmtNum(t0.present || 0), workday ? `من ${fmtNum(t0.expected || 0)} متوقعين` : 'اليوم عطلة أسبوعية'),
      statCard('fa-clock', 'orange', 'متأخرون اليوم', fmtNum(t0.late || 0)),
      statCard('fa-user-clock', 'red', 'لم يسجلوا بعد', fmtNum(notYet), workday ? 'ليس لهم إجازة معتمدة' : ''),
      statCard('fa-umbrella-beach', 'blue', 'في إجازة اليوم', fmtNum(t0.on_leave || 0)),
      statCard('fa-gauge-high', 'green', 'نسبة الحضور اليوم', rate === null ? '—' : rate + '%', rate === null ? '' : 'من الموظفين المتوقعين'),
    ].join('');
    const pb = document.getElementById('dashPendingBadge'); if (pb) { pb.textContent = pend.count || 0; pb.classList.toggle('hidden', !pend.count); }

    /* chart: last 7 days */
    const c = themeColors();
    const wdRows = rows.filter((r) => r.workday);
    drawChart('dashAttChart', {
      type: 'bar',
      data: {
        labels: rows.map((r) => WD_SHORT[dowOf(r.day)] + ' ' + Number(r.day.slice(8))),
        datasets: [
          { label: 'في الموعد', data: rows.map((r) => Math.max(0, r.present - r.late)), backgroundColor: c.success, borderRadius: 8, stack: 's' },
          { label: 'متأخر', data: rows.map((r) => r.late), backgroundColor: c.warning, borderRadius: 8, stack: 's' },
          { label: 'لم يحضر', data: rows.map((r) => (r.workday && r.day < today ? r.absent : 0)), backgroundColor: c.danger, borderRadius: 8, stack: 's' },
        ],
      },
      options: { plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8 } } }, scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } } } },
    });
    const done = wdRows.filter((r) => r.day < today && r.expected > 0);
    const ins = document.getElementById('dashInsight');
    if (done.length && ins) {
      const avg = Math.round(done.reduce((a, r) => a + pct(r.present, r.expected), 0) / done.length);
      const worst = done.slice().sort((a, b) => b.late - a.late)[0];
      ins.innerHTML = `<i class="fa-solid fa-lightbulb"></i><div>متوسط الحضور في آخر ${done.length} أيام عمل <b>${avg}%</b>${worst && worst.late ? ` • أكثر يوم تأخيرًا <b>${WD_SHORT[dowOf(worst.day)]}</b> (${fmtNum(worst.late)} متأخر)` : ' • لا يوجد تأخير يُذكر'}</div>`;
      ins.classList.remove('hidden');
    }

    /* recent check-ins */
    const rec = recent.data || [];
    document.getElementById('dashRecent').innerHTML = rec.length ? `<div class="rank">${rec.map((a) => {
      const lm = lateMinutesOf(a.check_in, rules);
      const emp = a.employees || {};
      return `<div class="person" style="justify-content:space-between"><div class="person">${avatarHtml(emp.full_name, null, 'sm')}<div><b>${esc(emp.full_name || '—')}</b><small>${esc(emp.department || '')}</small></div></div>
        <div style="text-align:end"><b>${esc(fmtTimeAr(a.check_in))}</b><br>${lm ? `<span class="badge warning">متأخر ${fmtNum(lm)} د</span>` : '<span class="badge success">في الموعد</span>'}${a.check_out ? '' : ' <span class="live" style="font-size:.7rem">داخل العمل</span>'}</div></div>`;
    }).join('')}</div>` : emptyBlock('fa-fingerprint', 'لا توجد تسجيلات اليوم', 'ستظهر هنا فور تسجيل أول موظف حضوره.');

    /* pending leaves */
    const pl = pend.data || [];
    document.getElementById('dashLeaves').innerHTML = pl.length ? pl.map((l) => `<div class="person" style="justify-content:space-between;padding:10px 0;border-bottom:1px dashed var(--line);gap:10px;flex-wrap:wrap">
      <div class="person">${avatarHtml(l.employees?.full_name, null, 'sm')}<div><b>${esc(l.employees?.full_name || '—')}</b><small>${esc(l.leave_type)} • ${fmtNum(l.days)} يوم • ${esc(fmtDateAr(l.start_date, { day: 'numeric', month: 'short' }))}${l.end_date !== l.start_date ? ' ← ' + esc(fmtDateAr(l.end_date, { day: 'numeric', month: 'short' })) : ''}</small></div></div>
      <div><button class="action-btn ok" title="موافقة" onclick="decideLeave('${l.id}','approved')"><i class="fa-solid fa-check"></i></button><button class="action-btn danger" title="رفض" onclick="decideLeave('${l.id}','rejected')"><i class="fa-solid fa-xmark"></i></button></div></div>`).join('') + ((pend.count || 0) > pl.length ? `<p class="muted" style="margin-top:10px">و ${fmtNum(pend.count - pl.length)} طلبات أخرى</p>` : '')
      : emptyBlock('fa-circle-check', 'لا توجد طلبات معلقة', 'كل طلبات الإجازة تمت مراجعتها.');

    const ms = missions.data || [];
    document.getElementById('dashMissions').innerHTML = ms.length ? ms.map((m) => `<div class="person" style="justify-content:space-between;padding:10px 0;border-bottom:1px dashed var(--line);gap:10px">
      <div class="person"><span class="stat-icon orange" style="width:38px;height:38px"><i class="fa-solid fa-route"></i></span><div><b>${esc(m.title)}</b><small>${esc(m.employees?.full_name || '')} • ${esc(m.destination || '')}</small></div></div>
      <button class="ghost-btn sm" onclick="openPage('missions')">مراجعة</button></div>`).join('')
      : emptyBlock('fa-route', 'لا توجد مأموريات بانتظار الاعتماد');
  };
  await load();
  await mountDayCalendar('manager');
  const timer = setInterval(load, 45000);
  window.__pageCleanup = () => clearInterval(timer);
}

function statCard(icon, color, label, value, sub = '') {
  return `<div class="stat-card"><div class="stat-icon ${color}"><i class="fa-solid ${icon}"></i></div><div class="num">${value}</div><div class="lbl">${esc(label)}</div>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</div>`;
}

/* ============================== employee ============================== */
function employeeDashRender() {
  return `
  <div class="hero-card" id="empHero">
    <div><h2>${esc(greeting())}، ${esc(uiDisplayName())} 👋</h2><p>${esc(longToday())}</p></div>
    <div class="head-actions" id="empHeroActions"><div class="skeleton" style="width:170px;height:46px"></div></div>
  </div>
  <div class="stats-grid" id="empStats">${Array.from({ length: 4 }, () => '<div class="skeleton" style="height:128px"></div>').join('')}</div>
  <div class="grid-main">
    <div class="card"><div class="card-head"><h3>رصيد إجازاتي</h3><button class="primary-btn sm" onclick="openLeaveRequest()"><i class="fa-solid fa-plus"></i> طلب إجازة</button></div><div class="balance-grid" id="empBalances" style="margin:0">${skeletonRows(1, 96)}</div></div>
    <div class="card"><div class="card-head"><h3>راتبي الأساسي</h3><button class="link" onclick="openPage('payroll')">التفاصيل</button></div><div id="empSalary">${skeletonRows(1, 90)}</div></div>
  </div>
  ${dayCalendarCard()}
  <div class="grid-2">
    <div class="card"><div class="card-head"><h3>آخر حضور وانصراف</h3><button class="link" onclick="openPage('attendance')">عرض الكل</button></div><div id="empRecent">${skeletonRows(4, 54)}</div></div>
    <div class="card"><div class="card-head"><h3>مأمورياتي القادمة</h3><button class="link" onclick="openPage('missions')">عرض الكل</button></div><div id="empMissions">${skeletonRows(2, 64)}</div></div>
  </div>`;
}

async function employeeDashMount() {
  const emp = (await supabaseClient.from('employees').select('*').eq('profile_id', session.id).maybeSingle()).data;
  if (!emp) { document.getElementById('empStats').innerHTML = emptyBlock('fa-user-slash', 'لم يتم ربط حسابك ببيانات موظف', 'تواصل مع مدير الشركة.'); return; }
  data.currentEmployeeId = emp.id;
  const today = cairoYMD();
  let timer = null;
  const load = async () => {
    if (currentPage !== 'dashboard' || !session) return;
    const [todayRow, summary, bal, recent, missions, rules] = await Promise.all([
      supabaseClient.from('attendance').select('id,check_in,check_out,work_hours').eq('employee_id', emp.id).gte('check_in', cairoMidnightISO()).order('check_in', { ascending: false }).limit(1),
      supabaseClient.rpc('my_attendance_summary', { p_from: monthStart(today), p_to: today }),
      supabaseClient.rpc('leave_balances', { p_employee_ids: [emp.id], p_year: null }),
      supabaseClient.from('attendance').select('id,check_in,check_out,work_hours').eq('employee_id', emp.id).order('check_in', { ascending: false }).limit(5),
      supabaseClient.from('missions').select('id,title,destination,start_date,status').eq('employee_id', emp.id).in('status', ['scheduled', 'in_progress', 'pending_approval']).order('start_date').limit(3),
      companyRulesRow(),
    ]);
    if (currentPage !== 'dashboard') return;
    const row = (todayRow.data || [])[0], s = (summary.data || [])[0] || {};
    const state = !row ? 'none' : row.check_out ? 'done' : 'in';
    const lm = row ? lateMinutesOf(row.check_in, rules) : 0;
    const elapsedH = row && !row.check_out ? (Date.now() - new Date(row.check_in).getTime()) / 3600000 : row ? Number(row.work_hours || 0) : 0;
    document.getElementById('empHeroActions').innerHTML = state === 'none'
      ? '<button class="primary-btn" onclick="openAttendanceModal()"><i class="fa-solid fa-fingerprint"></i> تسجيل الحضور</button>'
      : state === 'in'
        ? `<div style="text-align:end"><div class="live" style="color:#cfe86a">حاضر منذ ${esc(fmtTimeAr(row.check_in))}${lm ? ` — متأخر ${fmtNum(lm)} د` : ''}</div><button class="primary-btn" style="margin-top:8px" onclick="openCheckoutModal()"><i class="fa-solid fa-person-walking-arrow-right"></i> تسجيل الانصراف</button></div>`
        : `<div style="text-align:end"><span class="badge success"><i class="fa-solid fa-circle-check"></i> أنهيت يومك</span><div style="opacity:.85;margin-top:6px">${esc(fmtTimeAr(row.check_in))} ← ${esc(fmtTimeAr(row.check_out))}</div></div>`;
    const annual = (bal.data || []).find((b) => b.policy_key === 'annual');
    document.getElementById('empStats').innerHTML = [
      statCard('fa-hourglass-half', 'purple', 'ساعات اليوم', state === 'none' ? '—' : (Math.round(elapsedH * 10) / 10) + ' س', state === 'in' ? 'تُحسب حتى الآن' : ''),
      statCard('fa-calendar-check', 'green', 'أيام الحضور هذا الشهر', `${fmtNum(s.present_days || 0)}<small style="font-size:.9rem;color:var(--muted)"> / ${fmtNum(s.expected_days || 0)}</small>`),
      statCard('fa-clock', 'orange', 'مرات التأخير هذا الشهر', fmtNum(s.late_days || 0), s.late_minutes ? `إجمالي ${fmtNum(s.late_minutes)} دقيقة` : 'ممتاز، استمر!'),
      statCard('fa-umbrella-beach', 'blue', 'المتبقي من إجازتي السنوية', annual ? fmtNum(annual.remaining) + ' يوم' : '—', annual ? `من ${fmtNum(annual.quota)} يوم` : ''),
    ].join('');
    document.getElementById('empBalances').innerHTML = balanceCards(bal.data || []);
    document.getElementById('empSalary').innerHTML = `<div class="salary-main" style="padding:20px"><small>الراتب الأساسي الشهري</small><div class="big">${fmtMoney(emp.salary)}</div><span class="lock"><i class="fa-solid fa-lock"></i> للعرض فقط</span></div>`;
    const rec = recent.data || [];
    document.getElementById('empRecent').innerHTML = rec.length ? `<div class="timeline">${rec.map((a) => `<div class="timeline-item"><span class="timeline-dot"></span><div style="flex:1"><b>${esc(fmtDateAr(cairoYMD(new Date(a.check_in)), { weekday: 'long', day: 'numeric', month: 'short' }))}</b><div class="muted">${esc(fmtTimeAr(a.check_in))} ← ${a.check_out ? esc(fmtTimeAr(a.check_out)) : 'لم تسجل الانصراف'}${a.work_hours ? ' • ' + fmtNum(a.work_hours) + ' ساعة' : ''}</div></div>${lateMinutesOf(a.check_in, rules) ? `<span class="badge warning">متأخر</span>` : '<span class="badge success">في الموعد</span>'}</div>`).join('')}</div>` : emptyBlock('fa-fingerprint', 'لا يوجد سجل حضور بعد');
    const ms = missions.data || [];
    document.getElementById('empMissions').innerHTML = ms.length ? ms.map((m) => `<div class="person" style="padding:10px 0;border-bottom:1px dashed var(--line);justify-content:space-between"><div class="person"><span class="stat-icon orange" style="width:38px;height:38px"><i class="fa-solid fa-route"></i></span><div><b>${esc(m.title)}</b><small>${esc(m.destination || '')} • ${esc(fmtDateAr(m.start_date, { day: 'numeric', month: 'short' }))}</small></div></div><span class="badge ${m.status === 'pending_approval' ? 'info' : 'warning'}">${m.status === 'pending_approval' ? 'بانتظار الاعتماد' : 'مجدولة'}</span></div>`).join('') : emptyBlock('fa-route', 'لا توجد مأموريات قادمة');
  };
  await load();
  await mountDayCalendar('employee');
  timer = setInterval(load, 60000);
  window.__pageCleanup = () => clearInterval(timer);
}

/* rings for the three leave types (shared with the leaves page) */
const LEAVE_META = { annual: { label: 'السنوية', icon: 'fa-umbrella-beach', color: 'var(--brand-2)' }, emergency: { label: 'الطارئة', icon: 'fa-bolt', color: 'var(--warning)' }, sick: { label: 'المرضية', icon: 'fa-notes-medical', color: 'var(--danger)' } };
function balanceCards(rows) {
  return ['annual', 'emergency', 'sick'].map((k) => {
    const b = rows.find((x) => x.policy_key === k) || { quota: 0, approved: 0, pending: 0, remaining: 0 };
    const p = b.quota ? Math.round((b.remaining / b.quota) * 100) : 0;
    return `<div class="balance-card"><div class="ring" style="--p:${p};--ring:${LEAVE_META[k].color}"><b>${fmtNum(b.remaining)}</b></div>
      <div><h4>${LEAVE_META[k].label}</h4><p>المتاح ${fmtNum(b.remaining)} من ${fmtNum(b.quota)} يوم<br>مستخدم ${fmtNum(b.approved)}${b.pending ? ` • معلق ${fmtNum(b.pending)}` : ''}</p></div></div>`;
  }).join('');
}

/* employee payroll page: the basic salary is always visible and read-only */
function salaryHeroHtml(e) {
  const hour=Number(e.salary||0)/30/8;
  return `<div class="salary-hero"><div class="salary-main"><small>الراتب الأساسي الشهري</small><div class="big">${fmtMoney(e.salary)}</div><span class="lock"><i class="fa-solid fa-lock"></i> للعرض فقط — لا يمكن تعديله</span><p>أجر الساعة: <b>${fmtMoney(hour)}</b> • أجر ساعة الإضافي: <b>${fmtMoney(hour*1.5)}</b></p></div>
  <div class="card" style="display:flex;flex-direction:column;justify-content:center;gap:6px"><b>تفاصيل راتبك الكاملة</b><span class="muted">الخصومات والإضافات محسوبة تلقائيًا من حضورك وإجازاتك حسب اللائحة الداخلية. اضغط على أي شهر في الجدول لعرض الحساب اليومي الكامل.</span></div></div>`;
}
