/* Analytics — every number is computed inside the database (see the analytics_* functions). */
let _an = { preset: '30', from: null, to: null, data: null };

function anRange(preset) {
  const today = cairoYMD();
  if (preset === '7') return [addDays(today, -6), today];
  if (preset === '30') return [addDays(today, -29), today];
  if (preset === '90') return [addDays(today, -89), today];
  if (preset === 'month') return [monthStart(today), today];
  if (preset === 'last') { const prevEnd = addDays(monthStart(today), -1); return [monthStart(prevEnd), prevEnd]; }
  return [_an.from, _an.to];
}
const WD_ABBR = ['أحد', 'إثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];
const hourLabel = (h) => `${h % 12 || 12} ${h < 12 ? 'ص' : 'م'}`;
const sumBy = (arr, f) => arr.reduce((a, x) => a + (Number(f(x)) || 0), 0);
function anInsight(html) { return `<div class="insight"><i class="fa-solid fa-lightbulb"></i><div>${html}</div></div>`; }

window.PAGES.analytics = {
  render() {
    const [f, t_] = anRange(_an.preset);
    const chip = (k, l) => `<button class="chip ${_an.preset === k ? 'active' : ''}" onclick="anSetPreset('${k}')">${l}</button>`;
    return `
    <div class="page-head"><div><h1>التحليلات</h1><p>صورة واضحة لأداء الحضور والالتزام والإجازات والرواتب، محسوبة مباشرة من بيانات شركتك.</p></div>
      <div class="head-actions"><button class="ghost-btn" onclick="openPage('reports')"><i class="fa-solid fa-file-lines"></i> التقارير التفصيلية</button></div></div>
    <div class="range-bar"><div class="chips">${chip('7', 'آخر 7 أيام')}${chip('30', 'آخر 30 يومًا')}${chip('90', 'آخر 90 يومًا')}${chip('month', 'هذا الشهر')}${chip('last', 'الشهر الماضي')}${chip('custom', 'فترة مخصصة')}</div>
      <div class="head-actions ${_an.preset === 'custom' ? '' : 'hidden'}" id="anCustom"><input type="date" id="anFrom" class="form-control ltr" value="${esc(f)}" style="min-height:40px;width:auto"><input type="date" id="anTo" class="form-control ltr" value="${esc(t_)}" style="min-height:40px;width:auto"><button class="primary-btn sm" onclick="anApplyCustom()">تطبيق</button></div></div>
    <div id="anBody">${skeletonRows(2, 120)}</div>`;
  },
  async mount() {
    if (!_an.themeHook) { _an.themeHook = true; window.addEventListener('themechange', () => { if (currentPage === 'analytics' && _an.data) anPaint(); }); }
    await anLoad();
  },
};

function anSetPreset(k) { _an.preset = k; if (k === 'custom') { document.getElementById('anCustom').classList.remove('hidden'); document.querySelectorAll('.range-bar .chip').forEach((c) => c.classList.toggle('active', c.textContent.trim() === 'فترة مخصصة')); return; } openPage('analytics'); }
function anApplyCustom() {
  const f = document.getElementById('anFrom').value, t_ = document.getElementById('anTo').value;
  if (!f || !t_ || t_ < f) { toast('تحقق من الفترة المختارة', 'error'); return; }
  if ((new Date(t_) - new Date(f)) / 86400000 > 119) { toast('الحد الأقصى للفترة 120 يومًا', 'error'); return; }
  _an.from = f; _an.to = t_; anLoad();
}

async function anLoad() {
  const body = document.getElementById('anBody'); if (!body) return;
  const [from, to] = anRange(_an.preset); const year = Number(to.slice(0, 4));
  body.innerHTML = skeletonRows(3, 160);
  const [daily, depts, hours, rep, leaves, payroll, staff] = await Promise.all([
    supabaseClient.rpc('analytics_attendance_daily', { p_from: from, p_to: to }),
    supabaseClient.rpc('analytics_departments', { p_from: from, p_to: to }),
    supabaseClient.rpc('analytics_checkin_hours', { p_from: from, p_to: to }),
    supabaseClient.rpc('report_attendance', { p_from: from, p_to: to }),
    supabaseClient.rpc('analytics_leaves', { p_year: year }),
    supabaseClient.rpc('analytics_payroll', { p_months: 6 }),
    supabaseClient.rpc('staff_count'),
  ]);
  const err = [daily, depts, hours, rep, leaves, payroll].find((r) => r.error);
  if (err) { body.innerHTML = emptyBlock('fa-triangle-exclamation', 'تعذر تحميل التحليلات', err.error.message); return; }
  _an.data = { from, to, year, daily: daily.data || [], depts: depts.data || [], hours: hours.data || [], rep: rep.data || [], leaves: leaves.data || [], payroll: payroll.data || [], staff: staff.data || 0 };
  anPaint();
}

function anPaint() {
  const D = _an.data, body = document.getElementById('anBody'); if (!body || !D) return;
  const today = cairoYMD(), c = themeColors();
  const done = D.daily.filter((r) => r.workday && r.day <= today && r.expected > 0);
  const hasAtt = D.rep.some((r) => r.present_days > 0);
  const expected = sumBy(D.rep, (r) => r.expected_days), present = sumBy(D.rep, (r) => r.present_days), late = sumBy(D.rep, (r) => r.late_days), lateMin = sumBy(D.rep, (r) => r.late_minutes), absent = sumBy(D.rep, (r) => r.absent_days), hours = sumBy(D.rep, (r) => r.total_hours);
  const rate = pct(present, expected), onTime = present ? pct(present - late, present) : 0;
  const kpi = (cls, l, v) => `<div class="kpi ${cls}"><small>${l}</small><b>${v}</b></div>`;
  body.innerHTML = `
  <div class="kpi-row">
    ${kpi(rate >= 90 ? 'good' : rate >= 75 ? 'warn' : 'bad', 'معدل الحضور', hasAtt ? rate + '%' : '—')}
    ${kpi(onTime >= 90 ? 'good' : onTime >= 75 ? 'warn' : 'bad', 'الالتزام بالمواعيد', hasAtt ? onTime + '%' : '—')}
    ${kpi('', 'متوسط ساعات العمل اليومية', present ? (Math.round((hours / present) * 10) / 10) + ' س' : '—')}
    ${kpi(absent ? 'warn' : 'good', 'أيام الغياب', fmtNum(absent))}
    ${kpi(late ? 'warn' : 'good', 'إجمالي التأخير', lateMin >= 60 ? (Math.round(lateMin / 6) / 10) + ' ساعة' : fmtNum(lateMin) + ' دقيقة')}
  </div>
  ${hasAtt ? '' : `<div class="card" style="margin-bottom:18px">${emptyBlock('fa-chart-line', 'لا توجد بيانات حضور في هذه الفترة', 'جرّب فترة أخرى أو انتظر تسجيل الموظفين لحضورهم.')}</div>`}
  <div class="grid-main">
    <div class="card"><div class="card-head"><h3>اتجاه الحضور اليومي</h3><span class="muted">${fmtNum(done.length)} يوم عمل</span></div><div class="chart-box lg"><canvas id="anTrend"></canvas></div><div id="anTrendI"></div></div>
    <div class="card"><div class="card-head"><h3>الالتزام بمواعيد الحضور</h3></div><div class="chart-box"><canvas id="anPunct"></canvas></div><div id="anPunctI"></div></div>
  </div>
  <div class="grid-2">
    <div class="card"><div class="card-head"><h3>أوقات الوصول</h3></div><div class="chart-box sm"><canvas id="anHours"></canvas></div><div id="anHoursI"></div></div>
    <div class="card"><div class="card-head"><h3>أيام الأسبوع: أين الغياب والتأخير؟</h3></div><div class="chart-box sm"><canvas id="anWeek"></canvas></div><div id="anWeekI"></div></div>
  </div>
  <div class="grid-2">
    <div class="card"><div class="card-head"><h3>الأقسام: نسبة الحضور والتأخير</h3><span class="muted">${fmtNum(D.staff)} موظف</span></div><div class="chart-box"><canvas id="anDept"></canvas></div><div id="anDeptI"></div></div>
    <div class="card"><div class="card-head"><h3>الإجازات المعتمدة خلال ${D.year}</h3></div><div class="chart-box sm"><canvas id="anLeaveM"></canvas></div><div id="anLeaveI"></div></div>
  </div>
  <div class="grid-2">
    <div class="card"><div class="card-head"><h3>كشوف الرواتب المعتمدة (آخر 6 أشهر)</h3></div><div id="anPayWrap"><div class="chart-box sm"><canvas id="anPay"></canvas></div></div><div id="anPayI"></div></div>
    <div class="card"><div class="card-head"><h3>أنواع الإجازات</h3></div><div class="chart-box sm"><canvas id="anLeaveT"></canvas></div></div>
  </div>
  <div class="grid-2">
    <div class="card"><div class="card-head"><h3>الأكثر تأخيرًا</h3><button class="link" onclick="openReport('lateness')">التقرير</button></div><div id="anLateRank"></div></div>
    <div class="card"><div class="card-head"><h3>الأكثر غيابًا</h3><button class="link" onclick="openReport('absence')">التقرير</button></div><div id="anAbsRank"></div></div>
  </div>`;

  /* 1) daily trend */
  const labels = done.map((r) => `${WD_ABBR[dowOf(r.day)]} ${Number(r.day.slice(8))}`);
  drawChart('anTrend', {
    data: { labels, datasets: [
      { type: 'bar', label: 'في الموعد', data: done.map((r) => Math.max(0, r.present - r.late)), backgroundColor: c.success, borderRadius: 6, stack: 's', yAxisID: 'y' },
      { type: 'bar', label: 'متأخر', data: done.map((r) => r.late), backgroundColor: c.warning, borderRadius: 6, stack: 's', yAxisID: 'y' },
      { type: 'bar', label: 'لم يحضر', data: done.map((r) => (r.day < today ? r.absent : 0)), backgroundColor: c.danger, borderRadius: 6, stack: 's', yAxisID: 'y' },
      { type: 'line', label: 'نسبة الحضور %', data: done.map((r) => pct(r.present, r.expected)), borderColor: c.brand, backgroundColor: c.brand, tension: .35, pointRadius: 2, yAxisID: 'y1' },
    ] },
    options: { plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8 } } }, scales: { x: { stacked: true, grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 14 } }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 }, title: { display: true, text: 'موظفون' } }, y1: { position: 'right', min: 0, max: 100, grid: { display: false }, ticks: { callback: (v) => v + '%' } } } },
  });
  if (done.length) {
    const rates = done.map((r) => pct(r.present, r.expected)), best = done[rates.indexOf(Math.max(...rates))], worst = done[rates.indexOf(Math.min(...rates))];
    document.getElementById('anTrendI').innerHTML = anInsight(`متوسط الحضور <b>${Math.round(rates.reduce((a, b) => a + b, 0) / rates.length)}%</b> • أفضل يوم <b>${WD_SHORT[dowOf(best.day)]} ${fmtDateAr(best.day, { day: 'numeric', month: 'short' })}</b> (${Math.max(...rates)}%) • أضعف يوم <b>${WD_SHORT[dowOf(worst.day)]} ${fmtDateAr(worst.day, { day: 'numeric', month: 'short' })}</b> (${Math.min(...rates)}%)`);
  }

  /* 2) punctuality doughnut */
  drawChart('anPunct', { type: 'doughnut', data: { labels: ['في الموعد', 'متأخر'], datasets: [{ data: [Math.max(0, present - late), late], backgroundColor: [c.success, c.warning], borderWidth: 0, hoverOffset: 8 }] }, options: { cutout: '68%', plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8 } } } } });
  document.getElementById('anPunctI').innerHTML = present ? anInsight(late ? `<b>${fmtNum(late)}</b> مرة تأخير من أصل ${fmtNum(present)} حضور — بمتوسط <b>${fmtNum(Math.round(lateMin / late))} دقيقة</b> للمرة.` : 'لا يوجد أي تأخير في هذه الفترة، التزام ممتاز.') : '';

  /* 3) arrival hours */
  const hmap = new Map(D.hours.map((h) => [h.hour, h.arrivals])), hrs = []; const hv = D.hours.map((h) => h.hour);
  if (hv.length) for (let h = Math.min(...hv); h <= Math.max(...hv); h++) hrs.push(h);
  drawChart('anHours', { type: 'bar', data: { labels: hrs.map(hourLabel), datasets: [{ label: 'عدد مرات الوصول', data: hrs.map((h) => hmap.get(h) || 0), backgroundColor: hrs.map((h) => (h >= 9 ? c.warning : c.brand)), borderRadius: 8 }] }, options: { plugins: { legend: { display: false } }, scales: { x: { grid: { display: false } }, y: { beginAtZero: true, ticks: { precision: 0 } } } } });
  if (hrs.length) { const peak = hrs.reduce((a, h) => ((hmap.get(h) || 0) > (hmap.get(a) || 0) ? h : a), hrs[0]); document.getElementById('anHoursI').innerHTML = anInsight(`ذروة الوصول في الساعة <b>${hourLabel(peak)}</b> (${fmtNum(hmap.get(peak))} مرة).`); }

  /* 4) weekday pattern */
  const wk = Array.from({ length: 7 }, () => ({ e: 0, p: 0, l: 0, a: 0 }));
  done.forEach((r) => { const w = wk[dowOf(r.day)]; w.e += r.expected; w.p += r.present; w.l += r.late; w.a += r.day < today ? r.absent : 0; });
  const wdays = [0, 1, 2, 3, 4, 5, 6].filter((i) => wk[i].e > 0);
  drawChart('anWeek', { type: 'bar', data: { labels: wdays.map((i) => WD_SHORT[i]), datasets: [{ label: 'نسبة الغياب %', data: wdays.map((i) => pct(wk[i].a, wk[i].e)), backgroundColor: c.danger, borderRadius: 8 }, { label: 'نسبة التأخير %', data: wdays.map((i) => pct(wk[i].l, wk[i].p)), backgroundColor: c.warning, borderRadius: 8 }] }, options: { plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8 } } }, scales: { x: { grid: { display: false } }, y: { beginAtZero: true, ticks: { callback: (v) => v + '%' } } } } });
  if (wdays.length) { const worstA = wdays.reduce((a, i) => (pct(wk[i].a, wk[i].e) > pct(wk[a].a, wk[a].e) ? i : a), wdays[0]); const worstL = wdays.reduce((a, i) => (pct(wk[i].l, wk[i].p) > pct(wk[a].l, wk[a].p) ? i : a), wdays[0]); document.getElementById('anWeekI').innerHTML = anInsight(`أعلى غياب يوم <b>${WD_SHORT[worstA]}</b> (${pct(wk[worstA].a, wk[worstA].e)}%) • أعلى تأخير يوم <b>${WD_SHORT[worstL]}</b> (${pct(wk[worstL].l, wk[worstL].p)}%)`); }

  /* 5) departments */
  const dp = D.depts.filter((d) => d.expected_days > 0);
  drawChart('anDept', { type: 'bar', data: { labels: dp.map((d) => `${d.department} (${d.headcount})`), datasets: [{ label: 'نسبة الحضور %', data: dp.map((d) => pct(d.present_days, d.expected_days)), backgroundColor: c.brand, borderRadius: 8 }, { label: 'نسبة التأخير %', data: dp.map((d) => pct(d.late_days, d.present_days)), backgroundColor: c.warning, borderRadius: 8 }] }, options: { indexAxis: 'y', plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8 } } }, scales: { x: { beginAtZero: true, max: 100, ticks: { callback: (v) => v + '%' } }, y: { grid: { display: false } } } } });
  if (dp.length > 1) { const r = dp.map((d) => pct(d.present_days, d.expected_days)); document.getElementById('anDeptI').innerHTML = anInsight(`أفضل حضور في <b>${esc(dp[r.indexOf(Math.max(...r))].department)}</b> (${Math.max(...r)}%) • الأقل في <b>${esc(dp[r.indexOf(Math.min(...r))].department)}</b> (${Math.min(...r)}%)`); }

  /* 6) leaves per month + per type */
  const lm = Array(12).fill(0), lt = {}; D.leaves.filter((x) => x.status === 'approved').forEach((x) => { lm[x.month - 1] += x.days; const label = leaveTypeLabel(x.leave_type); lt[label] = (lt[label] || 0) + x.days; });
  const MN = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  drawChart('anLeaveM', { type: 'bar', data: { labels: MN, datasets: [{ label: 'أيام إجازة معتمدة', data: lm, backgroundColor: c.purple, borderRadius: 8 }] }, options: { plugins: { legend: { display: false } }, scales: { x: { grid: { display: false } }, y: { beginAtZero: true, ticks: { precision: 0 } } } } });
  const tot = sumBy(lm, (x) => x), pend = sumBy(D.leaves.filter((x) => x.status === 'pending'), (x) => x.days);
  document.getElementById('anLeaveI').innerHTML = anInsight(tot ? `إجمالي <b>${fmtNum(tot)}</b> يوم إجازة معتمدة هذا العام${pend ? ` • و<b>${fmtNum(pend)}</b> يوم بانتظار القرار` : ''}.` : 'لا توجد إجازات معتمدة هذا العام بعد.');
  const types = Object.keys(lt);
  if (types.length) drawChart('anLeaveT', { type: 'doughnut', data: { labels: types, datasets: [{ data: types.map((k) => lt[k]), backgroundColor: [c.brand, c.warning, c.danger, c.success, c.purple, c.info], borderWidth: 0 }] }, options: { cutout: '62%', plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8 } } } } });
  else document.getElementById('anLeaveT').closest('.card').querySelector('.chart-box').outerHTML = emptyBlock('fa-umbrella-beach', 'لا توجد إجازات معتمدة');

  /* 7) payroll */
  if (D.payroll.length) {
    drawChart('anPay', { data: { labels: D.payroll.map((p) => monthLabel(p.month)), datasets: [
      { type: 'bar', label: 'الأساسي', data: D.payroll.map((p) => Number(p.basic)), backgroundColor: c.brand, borderRadius: 6, stack: 'p' },
      { type: 'bar', label: 'بدلات وإضافي', data: D.payroll.map((p) => Number(p.allowances) + Number(p.overtime)), backgroundColor: c.success, borderRadius: 6, stack: 'p' },
      { type: 'line', label: 'الصافي', data: D.payroll.map((p) => Number(p.net)), borderColor: c.warning, backgroundColor: c.warning, tension: .3 },
    ] }, options: { plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8 } } }, scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, beginAtZero: true, ticks: { callback: (v) => fmtNum(v) } } } } });
    const last = D.payroll[D.payroll.length - 1]; document.getElementById('anPayI').innerHTML = anInsight(`صافي ${esc(monthLabel(last.month))}: <b>${fmtMoney(last.net)}</b> لعدد ${fmtNum(last.employees)} موظف • الخصومات <b>${fmtMoney(last.deductions)}</b>`);
  } else document.getElementById('anPayWrap').innerHTML = emptyBlock('fa-wallet', 'لا توجد كشوف رواتب معتمدة بعد', 'سيظهر الرسم هنا بعد حفظ كشوف الرواتب من صفحة الرواتب.');

  /* 8) rankings */
  const rank = (rows, valFn, fmt, maxV) => rows.length ? `<div class="rank">${rows.map((r, i) => `<div class="rank-row"><span class="no">${i + 1}</span><div><b>${esc(r.full_name)}</b> <small class="muted">${esc(r.department || '')}</small><div class="bar"><span style="width:${maxV ? Math.round((valFn(r) / maxV) * 100) : 0}%"></span></div></div><b>${fmt(r)}</b></div>`).join('')}</div>` : emptyBlock('fa-face-smile', 'لا شيء يستحق الذكر', 'لا توجد حالات في هذه الفترة.');
  const lateTop = D.rep.filter((r) => r.late_minutes > 0).sort((a, b) => b.late_minutes - a.late_minutes).slice(0, 6);
  const absTop = D.rep.filter((r) => r.absent_days > 0).sort((a, b) => b.absent_days - a.absent_days).slice(0, 6);
  document.getElementById('anLateRank').innerHTML = rank(lateTop, (r) => r.late_minutes, (r) => `${fmtNum(r.late_days)} مرة • ${fmtNum(r.late_minutes)} د`, lateTop[0]?.late_minutes);
  document.getElementById('anAbsRank').innerHTML = rank(absTop, (r) => r.absent_days, (r) => `${fmtNum(r.absent_days)} يوم`, absTop[0]?.absent_days);
}
