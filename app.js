
// ==========================================================
// Configuration & Supabase client
// ==========================================================
const SUPABASE_URL = 'https://ftnowxxzlprnoagncsew.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_pZueCb4KVnR4u9gG9PLTpw_8vxTAiUK';
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    detectSessionInUrl: true,
    persistSession: true,
    autoRefreshToken: true
  }
});

// ---- Security helpers: HTML-escape any DB/user text before putting it in innerHTML ----
function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function jsq(v){return String(v??'').replace(/[\\'"<>&\n\r\u2028\u2029]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));} // for values inside inline onclick="f('...')" JS strings
function safeUrl(u){if(!u)return '';try{const x=new URL(String(u||''),location.href);return /^https?:$/.test(x.protocol)?x.href:'';}catch(_){return '';}}

// ==========================================================
// Live application state (loaded from Supabase after authentication)
let forcePasswordChange = false;
const depts = ['HR', 'Sales', 'Marketing', 'IT', 'Accounting', 'Operations', 'Customer Service', 'Management'];
const jobs = ['أخصائي موارد بشرية', 'تنفيذي مبيعات', 'مصمم جرافيك', 'مطور برمجيات', 'محاسب أول', 'منسق عمليات', 'مسؤول خدمة عملاء', 'مدير قسم'];
// App state
// ==========================================================
let data = { employees: [], attendance: [], leaves: [], missions: [], notifications: [], rules: {}, currentEmployee: null, dark: localStorage.getItem('workflow_hr_dark') === 'true' };
let dashboardRefreshTimer = null;
let session = null;
let companyManagerProfileIds = [];
let companyManagerEmployeeIds = [];
async function loadCompanyManagerContext() {
  if (!session?.company_id || session.role !== 'manager') { companyManagerProfileIds=[]; companyManagerEmployeeIds=[]; return; }
  const pr = await supabaseClient.from('profiles').select('id,role').eq('company_id', session.company_id);
  companyManagerProfileIds = (pr.data || []).filter(x => x.role === 'manager').map(x => String(x.id));
  if (session.id && !companyManagerProfileIds.includes(String(session.id))) companyManagerProfileIds.push(String(session.id));
  if (!companyManagerProfileIds.length) { companyManagerEmployeeIds=[]; return; }
  const er = await supabaseClient.from('employees').select('id,profile_id').eq('company_id', session.company_id).in('profile_id', companyManagerProfileIds);
  companyManagerEmployeeIds = (er.data || []).map(x => String(x.id));
}
function isCompanyManagerEmployee(row) {
  return session?.role === 'manager' && (companyManagerEmployeeIds.includes(String(row?.id)) || companyManagerEmployeeIds.includes(String(row?.employee_id)) || companyManagerProfileIds.includes(String(row?.profile_id)));
}
function onlyCompanyStaff(rows) { return (rows || []).filter(row => !isCompanyManagerEmployee(row)); }
// employees a mission can be assigned to (managers and mission delegates; no salaries) — from the mission_employee_options RPC
let missionEmployeeOptionsCache = null, missionEmployeeOptionsFor = null;
async function loadMissionEmployeeOptions(force = false) {
  if (!force && missionEmployeeOptionsCache && missionEmployeeOptionsFor === session?.id) return missionEmployeeOptionsCache;
  const r = await supabaseClient.rpc('mission_employee_options');
  if (r.error) { console.warn('mission_employee_options failed', r.error); return []; }
  missionEmployeeOptionsFor = session?.id;
  missionEmployeeOptionsCache = (r.data || []).map(e => ({ id: e.id, dbId: e.id, name: e.full_name, code: e.employee_code, profileId: e.profile_id }));
  return missionEmployeeOptionsCache;
}
async function employeeProfileId(employeeId) {
  const o = (missionEmployeeOptionsFor === session?.id ? missionEmployeeOptionsCache || [] : []).find(e => String(e.id) === String(employeeId));
  if (o?.profileId) return o.profileId;
  const p = await supabaseClient.from('employees').select('profile_id').eq('id', employeeId).maybeSingle();
  if (p.data?.profile_id) return p.data.profile_id;
  if (session?.role !== 'manager' && canManageMissions()) return (await loadMissionEmployeeOptions()).find(e => String(e.id) === String(employeeId))?.profileId || null;
  return null;
}
let currentPage = 'dashboard',
  charts = {};


// ==========================================================
// Persistence & toast helpers
// ==========================================================
function save() {
  localStorage.setItem('workflow_hr_dark', data.dark ? 'true' : 'false')
}

function toast(msg, type = 'success') {
  let el = document.createElement('div');
  el.className = 'toast ' + type;
  const ic = document.createElement('i'); ic.className = 'fa-solid ' + (type === 'error' ? 'fa-circle-xmark' : 'fa-circle-check'); const sp = document.createElement('span'); sp.textContent = msg; el.append(ic, sp);
  document.getElementById('toastWrap').appendChild(el);
  setTimeout(() => el.remove(), 3500)
}

// ==========================================================
// Authentication (login / logout / invite flow)
// ==========================================================
function isInviteFlow() {
  let raw = location.hash + ' ' + location.search;
  return raw.includes('type=invite') || raw.includes('access_token=') || raw.includes('token_hash=')
}

let notificationChannel=null;
function requestBrowserNotifications(){ if('Notification' in window && Notification.permission==='default') Notification.requestPermission().catch(()=>{}); }
function enableNotificationAudio(){try{const C=window.AudioContext||window.webkitAudioContext;if(!C)return;window.__notifAudioCtx=window.__notifAudioCtx||new C();if(window.__notifAudioCtx.state==='suspended')window.__notifAudioCtx.resume();}catch(e){}}
function playNotificationSound(){try{const C=window.AudioContext||window.webkitAudioContext;if(!C)return;const ctx=window.__notifAudioCtx||(window.__notifAudioCtx=new C());if(ctx.state==='suspended')ctx.resume();[0,0.18].forEach((delay,i)=>{const o=ctx.createOscillator(),g=ctx.createGain();o.type='sine';o.frequency.value=i?1046:880;g.gain.setValueAtTime(.0001,ctx.currentTime+delay);g.gain.exponentialRampToValueAtTime(.22,ctx.currentTime+delay+.025);g.gain.exponentialRampToValueAtTime(.0001,ctx.currentTime+delay+.16);o.connect(g);g.connect(ctx.destination);o.start(ctx.currentTime+delay);o.stop(ctx.currentTime+delay+.18);});}catch(e){}}
document.addEventListener('pointerdown',enableNotificationAudio,{once:true,passive:true});
function showBrowserNotification(n){ if('Notification' in window && Notification.permission==='granted'){ const x=new Notification(n.title||'Milestones Group HR',{body:n.message||'',tag:String(n.id||Date.now())}); x.onclick=()=>{window.focus();openNotification(n);x.close()}; } }
// ==========================================================
// Navigation & routing
// ==========================================================
// ==========================================================
// Shared UI helpers (page head, stat cards)
// ==========================================================
function pageHead(title, sub, actions = '') {
  return `<div class="page-head"><div><h1>${title}</h1><p>${sub}</p></div><div class="head-actions">${actions}</div></div>`
}

function stat(icon, label, value, cls, trend = '') {
  return `<div class="stat-card"><div class="stat-top"><span class="stat-icon ${cls}"><i class="fa-solid ${icon}"></i></span><span class="trend">${trend}</span></div><div class="stat-value">${value}</div><div class="stat-label">${label}</div></div>`
}


// ==========================================================
// Dashboard views
// ==========================================================
function todayLabel() {
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
}
function emptyState(text = 'لا توجد بيانات') {
  return `<div class="empty"><i class="fa-solid fa-inbox"></i><p>${text}</p></div>`;
}
// Employees module
// ==========================================================
function employeesView() {
  return pageHead('الموظفون', 'إدارة بيانات فريقك ومتابعة حالة كل موظف', `<button class="primary-btn" onclick="openEmployeeModal()"><i class="fa-solid fa-user-plus"></i> إضافة موظف</button>`) + `<div class="card"><div class="toolbar"><input id="empSearch" class="form-control" placeholder="ابحث عن موظف..." oninput="filterEmployees()"><select id="empDeptFilter" class="form-control" onchange="filterEmployees()"><option value="">كل الأقسام</option>${depts.map(d=>`<option>${d}</option>`).join('')}</select><select id="empStatusFilter" class="form-control" onchange="filterEmployees()"><option value="">كل الحالات</option><option>نشط</option><option>إجازة</option></select><button class="ghost-btn" onclick="exportEmployeesCSV()"><i class="fa-solid fa-download"></i> تصدير</button></div><div id="employeesTable"><div class="empty"><i class="fa-solid fa-spinner fa-spin"></i><p>جاري تحميل الموظفين...</p></div></div></div>`;
}
async function loadEmployeesLive() {
  if (!session?.company_id) return;
  await loadCompanyManagerContext();
  const { data: rows, error } = await fetchAllRows(() => supabaseClient.from('employees').select('*').eq('company_id', session.company_id).order('created_at', { ascending: false }).order('id'));
  if (error) {
    toast('تعذر تحميل الموظفين من Supabase — تأكد من تشغيل migration الموظفين', 'error');
    document.getElementById('employeesTable').innerHTML = employeesTable(data.employees);
    return
  }
  const mapped = onlyCompanyStaff(rows || []).map(e => ({
    id: e.employee_code || e.id,
    name: e.full_name,
    dept: e.department || '—',
    job: e.job_title || '—',
    phone: e.phone || '—',
    email: e.email || '—',
    join: e.join_date || '—',
    salary: Number(e.salary || 0),
    leaveBalanceDays: Number(e.leave_balance_days ?? 21),
    status: e.status === 'active' ? 'نشط' : e.status || 'نشط',
    dbId: e.id,
    profile_id: e.profile_id,
    canCreateMissions: !!e.can_create_missions
  }));
  data.employees = mapped;
  if (document.getElementById('employeesTable')) document.getElementById('employeesTable').innerHTML = employeesTable(mapped);
  if (document.getElementById('directoryGrid')) document.getElementById('directoryGrid').innerHTML = directoryCards(mapped);
  if (document.getElementById('orgStructure')) {
    let counts = {};
    mapped.forEach(e => {
      counts[e.dept] = (counts[e.dept] || 0) + 1
    });
    document.getElementById('orgStructure').innerHTML = depts.map(d => `<div class="quick"><span class="avatar">${d[0]}</span><div><b>${d}</b><small class="muted" style="display:block">${counts[d]||0} موظفين</small></div></div>`).join('')
  }
}

function employeesTable(rows) {
  return `<div class="table-wrap"><table class="data-table"><thead><tr><th>الموظف</th><th>الرقم الوظيفي</th><th>القسم</th><th>المسمى الوظيفي</th><th>الراتب</th><th>الحالة</th><th>صلاحية المأموريات</th><th>إجراءات</th></tr></thead><tbody>${rows.map((e,i)=>`<tr><td><div class="person"><span class="avatar">${esc(e.name[0])}</span><b>${esc(e.name)}</b></div></td><td class="ltr">${esc(e.id)}</td><td>${esc(e.dept)}</td><td>${esc(e.job)}</td><td class="num">${e.salary.toLocaleString('ar-EG-u-nu-latn')} ج.م</td><td><span class="badge ${esc(e.status==='نشط'?'success':'warning')}">${esc(e.status)}</span></td><td>${e.canCreateMissions?'<span class="badge success">مفعّلة</span>':'<span class="muted">—</span>'}</td><td><button class="action-btn" onclick="viewEmployeeProfile('${e.dbId}')"><i class="fa-solid fa-eye"></i></button><button class="action-btn" onclick="openEmployeeModal('${e.dbId}')"><i class="fa-solid fa-pen"></i></button><button class="action-btn" onclick="deleteEmployee('${e.dbId}')"><i class="fa-solid fa-trash"></i></button></td></tr>`).join('')}</tbody></table></div>`
}

function filterEmployees() {
  let q = (document.getElementById('empSearch')?.value || '').toLowerCase();
  let dept = document.getElementById('empDeptFilter')?.value || '';
  let st = document.getElementById('empStatusFilter')?.value || '';
  let rows = data.employees.filter(e => (e.name + e.email + e.dept).toLowerCase().includes(q) && (!dept || e.dept === dept) && (!st || e.status === st));
  document.getElementById('employeesTable').innerHTML = employeesTable(rows)
}

async function exportEmployeesCSV() {
  if (!data.employees?.length) await loadEmployeesLive();
  let rows = data.employees || [];
  if (!rows.length) {
    toast('لا يوجد بيانات لتصديرها', 'error');
    return
  }
  let head = ['الاسم', 'الرقم الوظيفي', 'القسم', 'المسمى الوظيفي', 'الهاتف', 'البريد', 'تاريخ الانضمام', 'الراتب', 'الحالة'];
  let lines = [head.join(',')].concat(rows.map(e => [e.name, e.id, e.dept, e.job, e.phone, e.email || '', e.join, e.salary, e.status].map(v => `"${String(v??'').replace(/"/g,'""')}"`).join(',')));
  let blob = new Blob(['\ufeff' + lines.join('\n')], {
    type: 'text/csv;charset=utf-8;'
  });
  let url = URL.createObjectURL(blob);
  let a = document.createElement('a');
  a.href = url;
  a.download = 'employees.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  toast('تم تصدير ملف CSV بنجاح')
}

function viewEmployeeProfile(dbId) {
  let e = data.employees.find(x => String(x.dbId) === String(dbId));
  if (!e) {
    toast('تعذر العثور على الموظف', 'error');
    return
  }
  openModal(`<div class="modal-head"><h3>ملف الموظف</h3><button class="close" onclick="closeModal()">×</button></div><div class="modal-body"><div class="form-grid"><p><small class="muted">الاسم</small><br><b>${esc(e.name)}</b></p><p><small class="muted">الرقم الوظيفي</small><br><b>${esc(e.id)}</b></p><p><small class="muted">القسم</small><br><b>${esc(e.dept)}</b></p><p><small class="muted">المسمى الوظيفي</small><br><b>${esc(e.job)}</b></p><p><small class="muted">الهاتف</small><br><b class="ltr">${esc(e.phone)}</b></p><p><small class="muted">البريد الإلكتروني</small><br><b class="ltr">${esc(e.email||'—')}</b></p><p><small class="muted">تاريخ الانضمام</small><br><b>${e.join}</b></p><p><small class="muted">الراتب</small><br><b>${e.salary.toLocaleString('ar-EG-u-nu-latn')} ج.م</b></p></div></div><div class="modal-foot"><button class="ghost-btn" onclick="closeModal()">إغلاق</button></div>`)
}


// ==========================================================
// Attendance module
// ==========================================================
function localDateKey(d=new Date()){const x=new Date(d);return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`;}
function localDayRange(key){const r=cairoDayRange(new Date(String(key)+'T12:00:00Z'));return {start:new Date(r.start),end:new Date(r.end)};}
async function getCompanyRules(){
  return {start:'09:00',end:'17:00',grace:30,hours:8,overtime:1.5,late:0,absence:0,workDays:[0,1,2,3,4]};
}
function attendanceStatusFor(checkIn,rules){const parts=String(rules?.start||'09:00').split(':').map(Number),start=parts[0]*60+(parts[1]||0),p=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Cairo',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(checkIn)).split(':').map(Number),minutes=p[0]*60+p[1];return minutes>start+Number(rules?.grace||0)?'late':'present';}
function attendanceView() {
  let mine = session.role === 'employee';
  return pageHead(mine ? 'حضوري اليوم' : 'الحضور والانصراف', 'متابعة دقيقة للحضور، الانصراف، التأخير والموقع', mine ? `<button class="primary-btn" onclick="openAttendanceModal()"><i class="fa-solid fa-fingerprint"></i> تسجيل الحضور</button><button class="ghost-btn" onclick="openCheckoutModal()"><i class="fa-solid fa-right-from-bracket"></i> تسجيل الانصراف</button>` : `<button class="ghost-btn" onclick="exportAttendanceCSV()"><i class="fa-solid fa-download"></i> تصدير التقرير</button>`) + `<div class="card"><div class="toolbar"><input id="attSearch" class="form-control" placeholder="بحث بالاسم..." oninput="filterAttendance()"><label class="muted" style="display:flex;align-items:center;gap:8px"><i class="fa-regular fa-calendar"></i> اليوم: <input id="attDate" type="date" class="form-control" value="${localDateKey()}" onchange="loadAttendanceLive()"></label><button class="ghost-btn" type="button" onclick="document.getElementById('attDate').value=localDateKey();loadAttendanceLive()">اليوم</button><select id="attStatus" class="form-control" onchange="filterAttendance()"><option value="">كل الحالات</option><option>حاضر</option><option>متأخر</option><option>غائب</option><option>إجازة</option></select></div><div id="attendanceTable"><div class="empty"><i class="fa-solid fa-spinner fa-spin"></i><p>جاري تحميل سجلات الحضور...</p></div></div></div>`
}
async function loadAttendanceLive(){
  if(!session?.company_id)return;
  const selected=document.getElementById('attDate')?.value||localDateKey(),range=localDayRange(selected),rules=await getCompanyRules();
  const buildAtt=()=>{let q=supabaseClient.from('attendance').select('*, employees(full_name,employee_code)').eq('company_id',session.company_id).gte('check_in',range.start.toISOString()).lt('check_in',range.end.toISOString()).order('check_in',{ascending:false}).order('id');if(session.role==='employee')q=q.eq('employee_profile_id',session.id);return q;};
  const {data:rows,error}=await fetchAllRows(buildAtt);
  if(error){toast('تعذر تحميل حضور يوم '+selected+': '+error.message,'error');document.getElementById('attendanceTable').innerHTML=attendanceTable([]);return;}
  const mapped=(rows||[]).map(a=>{const computed=a.source==='mission'?(Number(a.late_minutes_override||0)>0?'late':'present'):attendanceStatusFor(a.check_in,rules),statusKey=a.status==='completed'?'completed':computed;return {employee:a.employees?.full_name||'—',date:localDateKey(a.check_in),in:a.check_in?new Date(a.check_in).toLocaleTimeString('ar-EG-u-nu-latn',{hour:'2-digit',minute:'2-digit'}):'—',out:a.check_out?new Date(a.check_out).toLocaleTimeString('ar-EG-u-nu-latn',{hour:'2-digit',minute:'2-digit'}):'—',hours:a.work_hours?`${a.work_hours} ساعات`:a.check_out?'مكتملة':'قيد العمل',late:statusKey==='late'?'نعم':'لا',status:statusKey==='present'?'حاضر':statusKey==='late'?'متأخر':statusKey==='completed'?'مكتمل':statusKey==='absent'?'غائب':'قيد العمل',location:a.latitude?`GPS ${Number(a.latitude).toFixed(4)}, ${Number(a.longitude).toFixed(4)}`:'—',dbId:a.id};});
  data.attendance=mapped;document.getElementById('attendanceTable').innerHTML=attendanceTable(mapped);
}

function attendanceTable(rows) {
  return `<div class="table-wrap"><table class="data-table"><thead><tr><th>الموظف</th><th>الدخول</th><th>الخروج</th><th>الساعات</th><th>التأخير</th><th>الحالة</th><th>الموقع GPS</th><th>إجراء</th></tr></thead><tbody>${rows.map(a=>`<tr><td><div class="person"><span class="avatar">${esc(a.employee[0])}</span><b>${esc(a.employee)}</b></div></td><td class="ltr">${a.in}</td><td class="ltr">${a.out}</td><td>${a.hours}</td><td>${a.late}</td><td><span class="badge ${esc(a.status==='حاضر'?'success':a.status==='متأخر'?'warning':a.status==='غائب'?'danger':'info')}">${esc(a.status)}</span></td><td>${esc(a.location)} <i class="fa-solid fa-location-dot muted"></i></td><td><button class="action-btn" onclick="showAttendanceDetails('${jsq(a.employee)}','${a.in}','${a.out}','${esc(a.location)}')"><i class="fa-solid fa-eye"></i></button><button class="action-btn" onclick="requestMissingPunch('${jsq(a.employee)}')"><i class="fa-solid fa-clock-rotate-left"></i></button></td></tr>`).join('')}</tbody></table></div>`
}

function filterAttendance() {
  let q = (document.getElementById('attSearch')?.value || '');
  let d = document.getElementById('attDate')?.value || '';
  let st = document.getElementById('attStatus')?.value || '';
  let rows = (data.attendance || []).filter(a => a.employee.includes(q) && (!d || a.date === d) && (!st || a.status === st));
  document.getElementById('attendanceTable').innerHTML = attendanceTable(rows)
}

async function exportAttendanceCSV() {
  if (!data.attendance?.length) await loadAttendanceLive();
  let rows = data.attendance || [];
  if (!rows.length) {
    toast('لا يوجد بيانات لتصديرها', 'error');
    return
  }
  let head = ['الموظف', 'التاريخ', 'الدخول', 'الخروج', 'الساعات', 'الحالة', 'الموقع'];
  let lines = [head.join(',')].concat(rows.map(a => [a.employee, a.date, a.in, a.out, a.hours, a.status, a.location].map(v => `"${String(v??'').replace(/"/g,'""')}"`).join(',')));
  let blob = new Blob(['\ufeff' + lines.join('\n')], {
    type: 'text/csv;charset=utf-8;'
  });
  let url = URL.createObjectURL(blob);
  let a = document.createElement('a');
  a.href = url;
  a.download = 'attendance.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  toast('تم تصدير تقرير الحضور')
}


// ==========================================================
// Leaves module
// ==========================================================
// ==========================================================
// Missions module
// ==========================================================
function canManageMissions(){return session?.role==='manager'||!!data.currentEmployee?.can_create_missions;}
function canCreateMissions(){return canManageMissions();}
function renderMissionCreateAction(){
  const el=document.getElementById('missionCreateAction');
  if(el)el.innerHTML=canCreateMissions()?`<button class="primary-btn" onclick="openMissionModal()"><i class="fa-solid fa-plus"></i> إضافة مأمورية</button>`:'';
}
function missionsView() {
  const action = `<span id="missionCreateAction"></span>`;
  return pageHead(session.role === 'employee' ? 'مأمورياتي' : 'المأموريات', 'تخطيط ومتابعة مهام السفر والعمل الميداني', action) + `<div id="missionsGrid" class="grid-2"><div class="empty"><i class="fa-solid fa-spinner fa-spin"></i><p>جاري تحميل المأموريات...</p></div></div>`
}
async function loadMissionsLive() {
  let q = supabaseClient.from('missions').select('*, employees(full_name)').eq('company_id', session.company_id).order('created_at', { ascending: false }).limit(300);
  if (session.role === 'employee') { let currentEmp = await getCurrentEmployee(true); data.currentEmployee=currentEmp; if (!currentEmp) { document.getElementById('missionsGrid')?.replaceChildren(); return } if(!canManageMissions()) q = q.eq('employee_id', currentEmp.id); }
  let { data: rows, error } = await q;
  if (error) { toast('تعذر تحميل المأموريات — شغّل migration المأموريات', 'error'); return }
  if (session.role !== 'manager' && canManageMissions()) { const names = new Map((await loadMissionEmployeeOptions()).map(o => [String(o.id), o.name])); (rows || []).forEach(m => { if (!m.employees?.full_name && names.has(String(m.employee_id))) m.employees = { full_name: names.get(String(m.employee_id)) }; }); }
  window.__missionRows = rows || [];
  renderMissionCreateAction();
  let reports = {};
  const ids = (rows || []).map(r => r.id).filter(Boolean);
  for (let c = 0; c < ids.length; c += 60) {
    const r = await supabaseClient.from('mission_attendance').select('*').in('mission_id', ids.slice(c, c + 60)).order('created_at', { ascending: false });
    (r.data || []).forEach(x => { if (!reports[x.mission_id]) reports[x.mission_id] = x; });
  }
  document.getElementById('missionsGrid').innerHTML = (rows || []).map(m => {
    const report = reports[m.id], status = m.status === 'completed' ? 'مكتملة' : m.status === 'pending_approval' ? 'بانتظار اعتماد المدير' : m.status === 'in_progress' ? 'قيد التنفيذ' : 'مجدولة';
    const canCheck = session.role === 'employee' && String(m.employee_id)===String(data.currentEmployee?.id) && !report && m.status !== 'completed';
    const reportBtn = report && canManageMissions() ? `<button class="ghost-btn" onclick="openMissionReport('${m.id}')"><i class="fa-solid fa-image"></i> تفاصيل التنفيذ والصورة</button>` : '';
    const ownMission = session.role !== 'manager' && String(m.employee_id) === String(data.currentEmployee?.id);
    const approvalBtn = report && canManageMissions() && !ownMission && m.status === 'pending_approval' ? `<button class="primary-btn" onclick="approveMission('${m.id}')"><i class="fa-solid fa-circle-check"></i> اعتماد وتسجيل الحضور</button>` : '';
    const managerActions = canManageMissions() ? `<div style="display:flex;gap:8px;margin-top:16px"><button class="ghost-btn" onclick="openMissionModal('${m.id}')"><i class="fa-solid fa-pen"></i> تعديل</button><button class="ghost-btn danger" onclick="deleteMission('${m.id}')"><i class="fa-solid fa-trash"></i> حذف</button></div>` : '';
    return `<div class="card"><div class="card-head"><h3>${esc(m.title)}</h3><span class="badge ${esc(m.status==='completed'?'success':m.status==='in_progress'?'info':'warning')}">${status}</span></div><div class="muted"><i class="fa-solid fa-user"></i> ${esc(m.employees?.full_name||'—')} &nbsp; <i class="fa-solid fa-location-dot"></i> ${esc(m.destination||'—')}</div><p>${esc(m.purpose||'—')}</p><div class="muted"><i class="fa-regular fa-calendar"></i> ${m.start_date||'—'}${m.end_date?` — ${m.end_date}`:''}<br><i class="fa-solid fa-car"></i> ${esc(m.transportation||'—')}</div><hr style="border:0;border-top:1px solid var(--line);margin:16px 0"><b>المصروفات: ${Number(m.expenses||0).toLocaleString('ar-EG-u-nu-latn')} ج.م</b>${canCheck?`<div style="margin-top:16px"><button class="primary-btn" onclick="openMissionCheckIn('${m.id}')"><i class="fa-solid fa-camera"></i> تسجيل حضور المأمورية</button></div>`:''}${reportBtn}${approvalBtn}${managerActions}</div>`;
  }).join('') || '<div class="empty">لا توجد مأموريات</div>'
}


// ==========================================================
// Payroll module
// ==========================================================
function payrollView(){
  const isManager=session.role==='manager';
  return (isManager?'':'<div id="salaryHero"></div>')+pageHead(isManager?'الرواتب وكشوف الحساب':'راتبي','كشف شهري مرتبط بالحضور واللائحة الداخلية',isManager?`<button class="primary-btn" onclick="openPayrollModal()"><i class="fa-solid fa-plus"></i> إضافة راتب</button><button class="ghost-btn" onclick="exportPayrollCSV()"><i class="fa-solid fa-download"></i> تصدير</button>`:'')+`<div class="card"><div class="toolbar"><label class="muted">الشهر</label><input id="payrollMonth" type="month" class="form-control ltr" value="${cairoYMD().slice(0,7)}" onchange="loadPayrollLive()"><span class="muted">اضغط على الموظف لعرض التفاصيل اليومية والحساب الكامل</span></div><div class="table-wrap"><table class="data-table"><thead><tr><th>الموظف</th><th>الشهر</th><th>الأساسي</th><th>أيام الحضور</th><th>التأخير</th><th>الغياب</th><th>خصم اللائحة</th><th>إجمالي الخصم</th><th>الصافي</th><th>التفاصيل</th></tr></thead><tbody id="payrollTable"><tr><td colspan="10" class="empty">جاري تحميل كشف الرواتب...</td></tr></tbody></table></div></div>`
}
function payrollCairoDayStart(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  let instant = Date.UTC(y, m - 1, d);
  const formatter = new Intl.DateTimeFormat('en-CA-u-ca-gregory', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  for (let i = 0; i < 3; i++) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(instant)).map(x => [x.type, x.value]));
    const seen = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
    const wanted = Date.UTC(y, m - 1, d);
    const delta = wanted - seen;
    if (!delta) break;
    instant += delta;
  }
  return new Date(instant);
}
function payrollMonthRange(month) {
  const [y, m] = String(month).split('-').map(Number), startKey = `${y}-${String(m).padStart(2, '0')}-01`;
  const endKey = addDays(startKey, new Date(Date.UTC(y, m, 0)).getUTCDate());
  return { year: y, month: m, startKey, endKey, start: payrollCairoDayStart(startKey), end: payrollCairoDayStart(endKey) };
}
function payrollDateKey(x) { return x ? cairoYMD(new Date(x)) : ''; }
function isPolicyWorkDay(d, workDays = [0,1,2,3,4]) { return workDays.includes(new Date(payrollDateKey(d) + 'T12:00:00Z').getUTCDay()); }
function payrollWorkdays(year, month, workDays = [0,1,2,3,4]) {
  let n = 0, d = `${year}-${String(month).padStart(2, '0')}-01`, end = addDays(d, new Date(Date.UTC(year, month, 0)).getUTCDate());
  for (; d < end; d = addDays(d, 1)) if (workDays.includes(new Date(d + 'T12:00:00Z').getUTCDay())) n++;
  return n;
}
function payrollWorkdaysBetween(start, end, workDays = [0,1,2,3,4]) {
  let n = 0, d = payrollDateKey(start), until = payrollDateKey(end);
  for (; d < until; d = addDays(d, 1)) if (workDays.includes(new Date(d + 'T12:00:00Z').getUTCDay())) n++;
  return n;
}
function cairoMinutesNow() {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()).split(':');
  return Number(p[0]) * 60 + Number(p[1]);
}
function approvedLeaveDaysInMonth(rows, range, employeeId, profileId, workDays = [0,1,2,3,4]) {
  const days = new Set();
  (rows || []).filter(l => (String(l.employee_id) === String(employeeId) || (profileId && String(l.employee_profile_id) === String(profileId))) && l.status === 'approved').forEach(l => {
    let d = l.start_date < range.startKey ? range.startKey : l.start_date, end = l.end_date >= range.endKey ? addDays(range.endKey, -1) : l.end_date;
    for (; d <= end; d = addDays(d, 1)) if (workDays.includes(new Date(d + 'T12:00:00Z').getUTCDay())) days.add(d);
  });
  return days;
}
function allocateApprovedLeave(rows, range, employeeId, profileId, quota, workDays) {
  const paid = new Set(), over = new Set(), remaining = {};
  const list = (rows || []).filter(l => (String(l.employee_id) === String(employeeId) || (profileId && String(l.employee_profile_id) === String(profileId))) && l.status === 'approved').sort((a, b) => a.start_date.localeCompare(b.start_date));
  for (const l of list) for (let d = l.start_date; d <= l.end_date; d = addDays(d, 1)) {
    if (!workDays.includes(new Date(d + 'T12:00:00Z').getUTCDay())) continue;
    const y = Number(d.slice(0, 4));
    if (remaining[y] === undefined) remaining[y] = Math.max(0, Number(quota) || 0);
    if (remaining[y] > 0) { remaining[y]--; if (d >= range.startKey && d < range.endKey) paid.add(d); }
    else if (d >= range.startKey && d < range.endKey) over.add(d);
  }
  return { paid, over, remaining };
}
function payrollMoney(n) { return Number(n || 0).toLocaleString('ar-EG-u-nu-latn', { maximumFractionDigits: 2 }); }
async function openSmartPayrollDetails(employeeId, month) {
  const item = (window.__smartPayroll || []).find(x => String(x.employee_id) === String(employeeId));
  if (!item) { toast('تعذر العثور على كشف الموظف', 'error'); return; }
  const fmt = payrollMoney, rows = item.attendanceRows || [], late = [...item.lateDates].sort();
  const lateLines = late.map(k => {
    const row = rows.find(a => payrollDateKey(a.check_in) === k); if (!row) return '';
    const t = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(row.check_in));
    const mins = Number(t.slice(0, 2)) * 60 + Number(t.slice(3)), half = mins >= 600, amount = half ? item.basic / 60 : item.hourly;
    return `<div class="quick"><b class="ltr">${k} — ${t}</b><span>${half ? 'تسجيل من 10:00 أو بعده: خصم نصف يوم' : 'بعد 09:30 وقبل 10:00: خصم أجر ساعة'}</span><b>${fmt(amount)} ج.م</b></div>`;
  }).join('');
  const absentLines = item.absentDates.map(k => {
    if ((item.overQuotaLeaveDates || []).includes(k)) return `<div class="quick"><b class="ltr">${k}</b><span>طلب إجازة معتمد بعد نفاد الرصيد: خصم يوم عادي (الراتب ÷ 30)</span><b>${fmt(item.absenceRate)} ج.م</b></div>`;
    if ((item.coveredAbsentDates || []).includes(k)) return `<div class="quick"><b class="ltr">${k}</b><span>استهلك اليوم من رصيد الإجازة تلقائيًا</span><b>لا يوجد خصم راتب</b></div>`;
    const d = window.__absenceDecisions?.[`${item.employee_id}|${k}`] || {}, days = Math.max(0, Number(d.deduction_days) || 0), amount = days * item.absenceRate;
    return `<div class="quick" style="gap:8px;flex-wrap:wrap"><b class="ltr">${k}</b>${session.role === 'manager' ? `<label>أيام الخصم التي يحددها المدير</label><input id="abs-days-${k}" type="number" min="0" step="0.5" class="form-control ltr" style="max-width:100px" value="${d.deduction_days || 0}"><button class="primary-btn sm" onclick="saveAbsenceDecision('${item.employee_id}','${k}')">حفظ الخصم</button>` : ''}<span>${days ? `${fmt(days)} يوم × الراتب ÷ 30` : 'غياب بلا طلب مقبول أو رصيد كافٍ؛ لم يسجل المدير أيام خصم بعد'}</span><b>${fmt(amount)} ج.م</b></div>`;
  }).join('');
  const rec = item.record || {}, otherDeduction = Number(rec.deductions || 0);
  const overtimeExplanation = rec.overtime_hours !== null && rec.overtime_hours !== undefined
    ? `${fmt(rec.overtime_hours)} ساعة × ${fmt(item.hourly)} × 1.5 = ${fmt(item.overtime)} ج.م`
    : 'قيمة مسجلة في كشف الراتب القديم دون عدد ساعات؛ لم يُفترض عدد ساعات.';
  const absentTitle = item.absentDates.length ? absentLines : '<p class="muted">لا يوجد غياب حتى تاريخ الاستحقاق المحسوب.</p>';
  openModal(`<div class="modal-head"><h3>تفاصيل راتب ${esc(item.name)}</h3><button class="close" onclick="closeModal()">×</button></div><div class="modal-body"><div class="info-grid"><div class="info-tile"><small>الشهر</small><b class="ltr">${esc(month)}</b></div><div class="info-tile"><small>الراتب الأساسي</small><b>${fmt(item.basic)} ج.م</b></div><div class="info-tile"><small>أجر الساعة</small><b>${fmt(item.basic)} ÷ 30 ÷ 8 = ${fmt(item.hourly)} ج.م</b></div><div class="info-tile"><small>أجر ساعة الإضافي</small><b>${fmt(item.hourly)} × 1.5 = ${fmt(item.overtimeRate)} ج.م</b></div><div class="info-tile"><small>أيام العمل المحتسبة حتى الآن</small><b>${item.workdays} يوم</b></div><div class="info-tile"><small>أيام الحضور</small><b>${item.presentDates.size} يوم</b></div></div><h4>الإضافات</h4><div class="quick"><span>البدلات — القيمة المسجلة في كشف الراتب</span><b>${fmt(item.allowances)} ج.م</b></div><div class="quick"><span>الإضافي — ${overtimeExplanation}</span><b>${fmt(item.overtime)} ج.م</b></div><h4>خصم التأخير (${late.length} يوم)</h4>${late.length ? lateLines : '<p class="muted">لا يوجد خصم تأخير.</p>'}<p>إجمالي خصم التأخير: <b>${fmt(item.lateDeduction)} ج.م</b></p><h4>الغياب (${item.absentDays} يوم)</h4>${absentTitle}<p>إجمالي خصم الغياب: <b>${fmt(item.absenceDeduction)} ج.م</b></p><h4>خصم إداري/آخر</h4><div class="quick"><span>${otherDeduction ? esc(rec.deductions_reason || 'سبب غير مسجل في السجل التاريخي؛ لم يُفترض سبب.') : 'لا يوجد خصم إداري/آخر مسجل.'}</span><b>${fmt(otherDeduction)} ج.م</b></div><hr><p>الإجمالي = الراتب الأساسي + البدلات + الإضافي − (خصم التأخير + خصم الغياب + الخصم الإداري/الآخر)</p><h3 style="color:var(--success)">الصافي المستحق: ${fmt(item.net)} ج.م</h3></div><div class="modal-foot">${session.role === 'manager' ? `<button class="primary-btn" onclick="closeModal();openEmployeeModal('${item.employee_id}')">تعديل الراتب الأساسي</button>` : ''}<button class="ghost-btn" onclick="closeModal()">إغلاق</button></div>`);
}
async function saveAbsenceDecision(employeeId,date){if(session.role!=='manager')return;const days=Math.max(0,Number(document.getElementById(`abs-days-${date}`).value)||0);const r=await supabaseClient.from('absence_deductions').upsert({company_id:session.company_id,employee_id:employeeId,absence_date:date,notice_approved:false,deduction_days:days,created_by:session.id,updated_at:new Date().toISOString()},{onConflict:'employee_id,absence_date'});if(r.error){toast('تعذر حفظ قرار الغياب: '+r.error.message,'error');return;}toast('تم حفظ عدد أيام الخصم للغياب غير المبلّغ عنه');await loadPayrollLive();openSmartPayrollDetails(employeeId,document.getElementById('payrollMonth')?.value||cairoYMD().slice(0,7));}

async function notifyNoBalanceAbsences(rows){if(session?.role!=='manager')return;const mr=await supabaseClient.from('profiles').select('id').eq('company_id',session.company_id).eq('role','manager').limit(100);if(mr.error||!mr.data?.length)return;for(const e of rows){for(const date of e.absentDates){if(e.overQuotaLeaveDates.includes(date)||e.coveredAbsentDates.includes(date))continue;const msg=`${e.name} غاب يوم ${date} دون طلب إجازة، وقد نفد رصيد إجازاته. حدّد أيام الخصم من كشف الراتب.`;for(const manager of mr.data){const seen=await supabaseClient.from('notifications').select('id').eq('user_id',manager.id).eq('message',msg).limit(1);if(!seen.data?.length)await supabaseClient.from('notifications').insert({user_id:manager.id,title:'غياب دون طلب مع نفاد رصيد الإجازات',message:msg,target_page:'payroll'});}}}}
async function loadPayrollLive(){
  await loadCompanyManagerContext();
  const month=document.getElementById('payrollMonth')?.value||cairoYMD().slice(0,7),range=payrollMonthRange(month),rules=await getCompanyRules();
  const lateRate=0,absenceRate=0;
  if(!data.employees?.length) await loadEmployeesLive();
  let employees=data.employees||[];
  if(session.role==='employee'){const e=await getCurrentEmployee();if(!e)return;const hero=document.getElementById('salaryHero');if(hero)supabaseClient.from('employees').select('salary').eq('profile_id',session.id).maybeSingle().then(r=>{if(r.data&&document.getElementById('salaryHero'))document.getElementById('salaryHero').innerHTML=salaryHeroHtml(r.data)});employees=employees.filter(x=>String(x.dbId||x.id)===String(e.id));}
  employees=employees.filter(e=>!companyManagerEmployeeIds.includes(String(e.dbId||e.id)));
  const [attQ,leaveQ,payQ,absQ]=await Promise.all([
    supabaseClient.from('attendance').select('employee_id,employee_profile_id,check_in,check_out,status,source,late_minutes_override').eq('company_id',session.company_id).gte('check_in',range.start.toISOString()).lt('check_in',range.end.toISOString()),
    supabaseClient.from('leaves').select('employee_id,employee_profile_id,start_date,end_date,days,status').eq('company_id',session.company_id).in('status',['approved']),
    supabaseClient.from('payroll_records').select('*').eq('company_id',session.company_id).gte('month',range.startKey).lt('month',range.endKey),
    supabaseClient.from('absence_deductions').select('employee_id,absence_date,notice_approved,deduction_days,manager_note,leave_balance_days_used').eq('company_id',session.company_id).gte('absence_date',`${range.year}-01-01`).lt('absence_date',range.endKey)
  ]);
  window.__absenceDecisions=Object.fromEntries((absQ.data||[]).map(x=>[`${x.employee_id}|${x.absence_date}`,x]));
  if(attQ.error||leaveQ.error){toast('تعذر تحميل بيانات الحساب الذكي: '+(attQ.error?.message||leaveQ.error?.message),'error');return;}
  const workDays=Array.isArray(rules.workDays)?rules.workDays:[0,1,2,3,4],todayKey=cairoYMD(),startTime=String(rules.workEndTime||rules.work_end_time||'17:00').slice(0,5).split(':').map(Number),workEndMinutes=startTime[0]*60+startTime[1],completedThrough=cairoMinutesNow()>=workEndMinutes?todayKey:addDays(todayKey,-1),calcEnd=range.end<payrollCairoDayStart(addDays(completedThrough,1))?range.end:payrollCairoDayStart(addDays(completedThrough,1));const workdays=payrollWorkdays(range.year,range.month,workDays),smart=employees.map(e=>{const id=e.dbId||e.id,employeeStart=e.join&&e.join!=='—'?payrollCairoDayStart(e.join):range.start,ar=(attQ.data||[]).filter(a=>String(a.employee_id)===String(id)||(e.profile_id&&String(a.employee_profile_id)===String(e.profile_id))),presentDates=new Set(ar.map(a=>payrollDateKey(a.check_in))),lateDates=new Set(ar.filter(a=>a.source==='mission'?Number(a.late_minutes_override||0)>0:(a.status==='late'||attendanceStatusFor(a.check_in,rules)==='late')).map(a=>payrollDateKey(a.check_in))),leaveAllocation=allocateApprovedLeave(leaveQ.data,range,id,e.profile_id,e.leaveBalanceDays??21,workDays),leaveDates=leaveAllocation.paid,effectivePresent=new Set([...presentDates].filter(x=>x)),absentDates=[];for(let d=new Date(Math.max(range.start,employeeStart));d<calcEnd;d.setDate(d.getDate()+1)){const k=payrollDateKey(d);if(isPolicyWorkDay(d,workDays)&&!effectivePresent.has(k)&&(!leaveDates.has(k)||leaveAllocation.over.has(k)))absentDates.push(k);}let quotaLeft=Math.max(0,Number(leaveAllocation.remaining[range.year]??e.leaveBalanceDays??21)-(absQ.data||[]).filter(x=>String(x.employee_id)===String(id)&&Number(String(x.absence_date).slice(0,4))===range.year).reduce((n,x)=>n+Number(x.leave_balance_days_used||0),0));const coveredAbsentDates=[];for(const k of [...absentDates].sort()){if(leaveAllocation.over.has(k))continue;const saved=window.__absenceDecisions?.[`${id}|${k}`];if(Number(saved?.leave_balance_days_used)>0){coveredAbsentDates.push(k);continue;}if(quotaLeft>0){coveredAbsentDates.push(k);quotaLeft--;}}const rec=(payQ.data||[]).find(r=>String(r.employee_id)===String(id)),basic=Number(e.salary||rec?.basic_salary||0),allowances=Number(rec?.allowances||0),overtime=rec?.overtime_hours!==null&&rec?.overtime_hours!==undefined?Number(rec.overtime_hours)*basic/30/8*1.5:Number(rec?.overtime||0),hourly=basic/30/8,halfDay=basic/2/30,lateDeduction=[...lateDates].reduce((sum,k)=>{const row=ar.find(a=>payrollDateKey(a.check_in)===k);const t=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Cairo',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(row.check_in));const m=Number(t.slice(0,2))*60+Number(t.slice(3));return sum+(m>=600?halfDay:hourly)},0),absenceDeduction=absentDates.reduce((sum,k)=>sum+((leaveAllocation.over.has(k)?1:(coveredAbsentDates.includes(k)?0:(window.__absenceDecisions?.[`${id}|${k}`]?.deduction_days||0)))*(basic/30)),0),totalDeduction=lateDeduction+absenceDeduction+Number(rec?.deductions||0),net=basic+allowances+overtime-totalDeduction;return {employee_id:id,name:e.name||e.full_name||'—',month,basic,allowances,overtime,workdays:payrollWorkdaysBetween(Math.max(range.start,employeeStart),calcEnd,workDays),presentDates:effectivePresent,lateDates,absentDates,absentDays:absentDates.length,leaveDays:leaveDates.size,overQuotaLeaveDates:[...leaveAllocation.over],coveredAbsentDates,remainingLeave:quotaLeft,lateRate:hourly,absenceRate:basic/30,lateDeduction,absenceDeduction,hourly,overtimeRate:hourly*1.5,totalDeduction,net,attendanceRows:ar,record:rec,deductionsReason:rec?.deductions_reason||null};});
  data.payroll=smart;window.__smartPayroll=smart;if(session.role==='manager'){const usedRows=smart.flatMap(e=>e.coveredAbsentDates.filter(k=>!Number(window.__absenceDecisions?.[`${e.employee_id}|${k}`]?.leave_balance_days_used)).map(k=>({company_id:session.company_id,employee_id:e.employee_id,absence_date:k,notice_approved:false,deduction_days:0,leave_balance_days_used:1,created_by:session.id,updated_at:new Date().toISOString()})));if(usedRows.length){const saved=await supabaseClient.from('absence_deductions').upsert(usedRows,{onConflict:'employee_id,absence_date'});if(saved.error)toast('تعذر حفظ استهلاك رصيد الإجازات: '+saved.error.message,'error');else usedRows.forEach(x=>window.__absenceDecisions[`${x.employee_id}|${x.absence_date}`]={...x});}await notifyNoBalanceAbsences(smart);}window.__payrollRows=Object.fromEntries((payQ.data||[]).map(r=>[String(r.id),r]));
  document.getElementById('payrollTable').innerHTML=smart.map(x=>`<tr><td><button class="link" onclick="openSmartPayrollDetails('${x.employee_id}','${month}')"><b>${esc(x.name)}</b></button></td><td class="ltr">${month}</td><td>${x.basic.toLocaleString('ar-EG-u-nu-latn')} ج.م</td><td>${x.presentDates.size}</td><td><span class="badge ${x.lateDates.size?'warning':'success'}">${x.lateDates.size}</span></td><td><span class="badge ${x.absentDays?'danger':'success'}">${x.absentDays}</span></td><td>${(x.lateDeduction+x.absenceDeduction).toLocaleString('ar-EG-u-nu-latn')} ج.م</td><td>${x.totalDeduction.toLocaleString('ar-EG-u-nu-latn')} ج.م</td><td><b>${x.net.toLocaleString('ar-EG-u-nu-latn')} ج.م</b></td><td><button class="action-btn" title="كشف تفصيلي" onclick="openSmartPayrollDetails('${x.employee_id}','${month}')"><i class="fa-solid fa-eye"></i></button>${x.record?`<button class="action-btn" title="تعديل البدلات والإضافي" onclick="openPayrollModal('${x.record.id}')"><i class="fa-solid fa-pen"></i></button>`:''}</td></tr>`).join('')||'<tr><td colspan="10" class="empty">لا يوجد موظفون</td></tr>';
}

function openPayrollSlip(recordId) {
  let r = window.__payrollRows?.[String(recordId)];
  if (!r) { toast('لم يتم العثور على سجل الراتب','error'); return }
  openSlip(r.employees?.full_name||'—', r.employees?.employee_code||'—', Number(r.basic_salary||0), Number(r.net_salary||0), Number(r.allowances||0), Number(r.overtime||0), Number(r.deductions||0), r.month||'—', r.status);
}
function exportPayrollCSV(){
  const rows=window.__smartPayroll||[];if(!rows.length){toast('لا يوجد بيانات لتصديرها','error');return;}
  const head=['الموظف','الشهر','الراتب الأساسي','أيام الحضور','أيام التأخير','أيام الغياب','إجازات معتمدة','خصم التأخير','خصم الغياب','إجمالي الخصم','الصافي'];
  const lines=[head.join(',')].concat(rows.map(r=>[r.name,r.month,r.basic,r.presentDates.size,r.lateDates.size,r.absentDays,r.leaveDays,r.lateDeduction,r.absenceDeduction,r.totalDeduction,r.net].map(v=>`"${String(v??'').replace(/"/g,'""')}"`).join(',')));
  const blob=new Blob(['\ufeff'+lines.join('\n')],{type:'text/csv;charset=utf-8;'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`payroll-${document.getElementById('payrollMonth')?.value||'month'}.csv`;document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);toast('تم تصدير كشف الرواتب الذكي بنجاح');
}

function openPayrollModal(recordId = null) {
  const r = recordId ? window.__payrollRows?.[String(recordId)] : null;
  if (recordId && !r) { toast('تعذر العثور على سجل الراتب', 'error'); return; }
  const empOptions = data.employees.slice(0, 200).map(e => `<option value="${e.dbId || e.id}" ${r && String(r.employee_id) === String(e.dbId || e.id) ? 'selected' : ''}>${esc(e.name)}${e.salary ? ` (الأساسي الحالي: ${e.salary.toLocaleString('ar-EG-u-nu-latn')} ج.م)` : ''}</option>`).join('');
  const hours = r?.overtime_hours;
  const rate = Number(r?.basic_salary || 0) / 30 / 8;
  const overtimeValue = hours !== null && hours !== undefined ? Number(hours) * rate * 1.5 : Number(r?.overtime || 0);
  openModal(`<div class="modal-head"><h3>${recordId ? 'تعديل الراتب' : 'إضافة راتب لموظف'}</h3><button class="close" onclick="closeModal()">×</button></div><div class="modal-body"><div class="form-grid"><div class="form-group full"><label>الموظف</label><select id="p-emp" class="form-control">${empOptions}</select></div><div class="form-group"><label>الشهر</label><input id="p-month" type="month" class="form-control ltr" value="${r?.month ? String(r.month).slice(0, 7) : cairoYMD().slice(0, 7)}"></div><div class="form-group"><label>الحالة</label><select id="p-status" class="form-control"><option value="draft" ${r && r.status !== 'paid' ? 'selected' : ''}>مسودة</option><option value="paid" ${r?.status === 'paid' ? 'selected' : ''}>مدفوع</option></select></div><div class="form-group"><label>الراتب الأساسي</label><input id="p-basic" type="number" class="form-control ltr" value="${r?.basic_salary ?? ''}" oninput="updatePayrollNetPreview()"></div><div class="form-group"><label>البدلات</label><input id="p-allow" type="number" class="form-control ltr" value="${r?.allowances ?? 0}" oninput="updatePayrollNetPreview()"></div><div class="form-group"><label>ساعات الإضافي</label><input id="p-overtime-hours" type="number" min="0" step="0.25" class="form-control ltr" value="${hours ?? ''}" oninput="updatePayrollNetPreview()"><small class="muted">المبلغ تلقائيًا: الساعات × (الراتب ÷ 30 ÷ 8) × 1.5</small></div><div class="form-group"><label>قيمة الإضافي</label><input id="p-ot" type="number" class="form-control ltr" value="${overtimeValue}" disabled></div><div class="form-group"><label>الخصم الإداري/الآخر</label><input id="p-ded" type="number" min="0" class="form-control ltr" value="${r?.deductions ?? 0}" oninput="updatePayrollNetPreview()"></div><div class="form-group full"><label>سبب الخصم الإداري/الآخر</label><textarea id="p-ded-reason" class="form-control" maxlength="300" placeholder="مطلوب عند تسجيل خصم جديد">${esc(r?.deductions_reason || '')}</textarea><small class="muted">السجلات القديمة بلا سبب تظل بلا افتراض أو إضافة سبب تلقائي.</small></div><div class="form-group"><label>الصافي (تلقائي)</label><input id="p-net" class="form-control ltr" value="${Number((r?.basic_salary || 0) + (r?.allowances || 0) + overtimeValue - (r?.deductions || 0)).toLocaleString('ar-EG-u-nu-latn')}" disabled></div></div></div><div class="modal-foot"><button class="primary-btn" onclick="savePayroll(${recordId ? `'${recordId}'` : 'null'})">حفظ الراتب</button><button class="ghost-btn" onclick="closeModal()">إلغاء</button></div>`);
  if (!data.employees.length) toast('لا يوجد موظفون بعد — أضف موظفًا أولاً', 'error');
}
function updatePayrollNetPreview() {
  const basic = Number(document.getElementById('p-basic')?.value) || 0;
  const allow = Number(document.getElementById('p-allow')?.value) || 0;
  const ded = Number(document.getElementById('p-ded')?.value) || 0;
  const hoursEl = document.getElementById('p-overtime-hours');
  const overtimeEl = document.getElementById('p-ot');
  const r = document.getElementById('p-emp')?.value ? Object.values(window.__payrollRows || {}).find(x => String(x.employee_id) === String(document.getElementById('p-emp').value) && String(x.month || '').slice(0, 7) === String(document.getElementById('p-month')?.value || '')) : null;
  const overtime = hoursEl?.value !== '' ? (Number(hoursEl?.value) || 0) * (basic / 30 / 8) * 1.5 : Number(r?.overtime || 0);
  if (overtimeEl) overtimeEl.value = overtime.toFixed(2);
  const net = document.getElementById('p-net');
  if (net) net.value = (basic + allow + overtime - ded).toLocaleString('ar-EG-u-nu-latn', { maximumFractionDigits: 2 });
}
async function savePayroll(recordId) {
  const empId = document.getElementById('p-emp')?.value;
  const emp = data.employees.find(e => String(e.dbId || e.id) === String(empId));
  if (!emp || companyManagerEmployeeIds.includes(String(emp.dbId || emp.id))) { toast('مدير الشركة ليس ضمن الموظفين ولا يمكن إنشاء راتب له', 'error'); return; }
  const existing = recordId ? window.__payrollRows?.[String(recordId)] : null;
  const basic = Number(document.getElementById('p-basic').value) || 0, allow = Number(document.getElementById('p-allow').value) || 0;
  const hoursText = document.getElementById('p-overtime-hours').value;
  const hours = hoursText === '' ? (existing?.overtime_hours ?? null) : Math.max(0, Number(hoursText) || 0);
  const overtime = hoursText !== '' ? hours * (basic / 30 / 8) * 1.5 : Number(existing?.overtime || 0);
  const ded = Math.max(0, Number(document.getElementById('p-ded').value) || 0);
  const reason = document.getElementById('p-ded-reason').value.trim();
  const unchangedLegacyDeduction = existing && Number(existing.deductions || 0) > 0 && !existing.deductions_reason && ded <= Number(existing.deductions || 0);
  if (ded > 0 && !reason && !unchangedLegacyDeduction) { toast('اكتب سبب الخصم الإداري/الآخر قبل الحفظ', 'error'); document.getElementById('p-ded-reason').focus(); return; }
  const record = {
    company_id: session.company_id, employee_id: emp.dbId || emp.id,
    month: (document.getElementById('p-month').value || cairoYMD().slice(0, 7)) + '-01',
    basic_salary: basic, allowances: allow, overtime, overtime_hours: hours,
    deductions: ded, deductions_reason: reason || null,
    net_salary: basic + allow + overtime - ded, status: document.getElementById('p-status').value,
  };
  let error;
  if (recordId) ({ error } = await supabaseClient.from('payroll_records').update(record).eq('id', recordId));
  else ({ error } = await supabaseClient.from('payroll_records').insert(record));
  if (error) { toast('تعذر حفظ الراتب: ' + error.message, 'error'); return; }
  await notifyEmployeeProfile(emp.dbId || emp.id, recordId ? 'تم تحديث الراتب' : 'تم إصدار كشف راتب', recordId ? 'تم تعديل كشف راتبك بواسطة الإدارة.' : 'تم إصدار كشف راتب جديد لك ويمكنك مراجعته من صفحة راتبي.', 'payroll', recordId);
  closeModal(); await loadPayrollLive();
  toast(recordId ? 'تم تحديث الراتب وإشعار الموظف' : 'تم إضافة الراتب وإشعار الموظف — سيظهر في صفحة راتبه');
}
async function deletePayrollRecord(id) {
  if (!confirm('هل تريد حذف سجل الراتب هذا؟')) return;
  const old=await supabaseClient.from('payroll_records').select('employee_id,month').eq('id',id).maybeSingle();
  let { error } = await supabaseClient.from('payroll_records').delete().eq('id', id);
  if (error) {
    toast('تعذر حذف السجل: ' + error.message, 'error');
    return
  }
  if(old.data?.employee_id) await notifyEmployeeProfile(old.data.employee_id,'تم حذف كشف راتب','تم حذف كشف الراتب الخاص بك بواسطة الإدارة.','payroll',id);
  await loadPayrollLive();
  toast('تم حذف سجل الراتب وإشعار الموظف')
}
// ==========================================================
// Rules, reports & profile
// ==========================================================
function rulesView() {
 return pageHead('اللائحة الداخلية','قواعد ثابتة للعرض فقط — لا يملك المدير أو الموظف تعديلها')+`<div class="card"><div class="card-head"><h3><i class="fa-solid fa-lock"></i> قواعد العمل المعتمدة</h3><span class="badge info">ثابتة</span></div><div class="grid-2"><div><h4>الدوام</h4><p>بداية العمل: <b>09:00 صباحًا</b></p><p>نهاية العمل: <b>05:00 مساءً</b></p><p>السماح بالتأخير: <b>30 دقيقة</b> (حتى 09:30)</p><p>ساعات العمل: <b>8 ساعات يوميًا</b></p><p>أيام العمل: <b>الأحد إلى الخميس</b></p></div><div><h4>الأجر والخصومات</h4><p>أجر الساعة: <b>الراتب ÷ 30 ÷ 8</b></p><p>أجر ساعة الإضافي: <b>أجر الساعة × 1.5</b></p><p>بعد 09:30 وقبل 10:00: <b>خصم أجر ساعة</b></p><p>من 10:00: <b>خصم نصف يوم</b> (ولا يجتمع الخصمان)</p><p>الغياب المؤهل يستهلك رصيد الإجازات تلقائيًا.</p><p>غياب بعد نفاد الرصيد مع طلب معتمد: <b>خصم يوم عادي</b></p><p>غياب بلا طلب إجازة: <b>يحدد المدير عدد أيام الخصم</b></p></div></div><div class="info-tile">رصيد الإجازة يُحدّد لكل موظف من ملفه. الراتب وأسعار الساعة معروضة للموظف، ولا يملك تعديل الراتب أو قرار الخصم.</div></div>`;
}
async function loadRulesFromCompany() { return getCompanyRules(); }
function saveRules(){ toast('اللائحة ثابتة ولا يمكن تعديلها','warning'); }
let appLang=localStorage.getItem('workflow_hr_lang')||'ar';
const EN={"الإعدادات":"Settings","تحكم في تفضيلات النظام":"Control system preferences","اللغة":"Language","المظهر":"Appearance","الوضع الداكن":"Dark mode","حفظ الاختيار تلقائيًا":"Saved automatically","مركز الإشعارات":"Notifications","لا توجد إشعارات":"No notifications","إدارة المأموريات":"Mission management","مأمورياتي":"My missions","المأموريات":"Missions","الحضور والانصراف":"Attendance","الإجازات":"Leaves","لوحة التحكم":"Dashboard","لوحة الموظف":"Employee dashboard","الموظفون":"Employees","الرواتب Payroll":"Payroll","تسجيل حضور المأمورية":"Mission check-in","صورة سيلفي من الكاميرا":"Selfie from camera","فتح الكاميرا":"Open camera","التقاط الصورة":"Take photo","إرسال التسجيل":"Submit check-in","حفظ وإرسال للموظف":"Save and notify employee","لا توجد مأموريات":"No missions","قيد التنفيذ":"In progress","مجدولة":"Scheduled","مكتملة":"Completed"};
function t(x){return appLang==='en'?(EN[x]||x):x}
function setLanguage(lang){appLang=lang;localStorage.setItem('workflow_hr_lang',lang);document.documentElement.lang=lang;document.documentElement.dir=lang==='en'?'ltr':'rtl';applyLanguage();renderNav();openPage(currentPage);toast(lang==='en'?'English mode enabled':'تم تفعيل اللغة العربية')}
function applyLanguage(){document.documentElement.lang=appLang;document.documentElement.dir=appLang==='en'?'ltr':'rtl';document.body.classList.toggle('english-mode',appLang==='en');}
// ==========================================================
// Settings & allowances
// ==========================================================
function settingsView() {
  let geoCard = session.role === 'manager' ? `<div class="card"><div class="card-head"><h3>مواقع الشركة للحضور</h3><span class="muted">يمكن تسجيل الحضور من أي موقع محفوظ</span></div><div class="form-grid">${[1,2].map(i=>`<div class="form-group full"><label>اسم الموقع ${i}</label><input id="companySiteName${i}" class="form-control" placeholder="مثال: الفرع الرئيسي"></div><div class="form-group"><label>رابط خرائط Google للموقع ${i}</label><input id="companyMapUrl${i}" class="form-control ltr" placeholder="https://maps.google.com/..."></div><div class="form-group"><label>النطاق بالمتر</label><input id="companyRadius${i}" type="number" class="form-control ltr" value="200" min="20" max="5000"></div>`).join('')}</div><small class="muted">استخدم رابطًا كاملًا من خرائط Google يحتوي على الإحداثيات حتى يعمل التحقق الجغرافي.</small><br><button class="primary-btn" onclick="saveCompanyGeo()">حفظ مواقع الشركة والنطاق</button></div>` : '';
  return pageHead(t('الإعدادات'), t('تحكم في تفضيلات النظام')) + geoCard + `<div class="card"><div class="card-head"><h3>${t('اللغة')}</h3></div><div class="quick-grid"><button class="primary-btn" onclick="setLanguage('ar')">العربية</button><button class="ghost-btn" onclick="setLanguage('en')">English</button></div></div><div class="card"><div class="card-head"><h3>${t('المظهر')}</h3></div><div class="quick" onclick="toggleDark()"><i class="fa-solid fa-moon"></i><div><b>${t('الوضع الداكن')}</b><small class="muted">${t('حفظ الاختيار تلقائيًا')}</small></div><span style="margin-right:auto">${currentTheme()==='dark'?'مفعّل':'معطّل'}</span></div></div>`
}

// ==========================================================
// Directory module
// ==========================================================
function directoryView() {
  const departments = [...new Set([...depts, ...(window.__directoryRows || []).map(e => e.dept).filter(d => d && d !== '—')])];
  return pageHead('دليل الموظفين', 'ابحث عن زملائك وتواصل معهم بسهولة') + `<div class="card"><div class="toolbar"><input id="dirSearch" class="form-control" placeholder="ابحث بالاسم أو القسم..." oninput="filterDirectory()"><select id="dirDeptFilter" class="form-control" onchange="filterDirectory()"><option value="">كل الأقسام</option>${departments.map(d=>`<option>${esc(d)}</option>`).join('')}</select></div><div id="directoryGrid" class="grid-3"><div class="empty"><i class="fa-solid fa-spinner fa-spin"></i><p>جاري تحميل الموظفين...</p></div></div></div><div class="card"><div class="card-head"><h3>الهيكل التنظيمي</h3><span class="badge info" id="orgDeptCount">${departments.length} أقسام</span></div><div id="orgStructure" class="quick-grid">${departments.map(d=>`<div class="quick"><span class="avatar">${esc(d[0])}</span><div><b>${esc(d)}</b><small class="muted" style="display:block">—</small></div></div>`).join('')}</div></div>`
}

function directoryCards(rows) {
  return rows.map(e => `<div class="card" style="margin:0"><div class="person"><span class="avatar" style="width:45px;height:45px">${esc((e.name || 'م')[0])}</span><div><b>${esc(e.name || '—')}</b><small class="muted" style="display:block">${esc(e.job || '—')}</small></div></div><hr style="border:0;border-top:1px solid var(--line);margin:15px 0"><small class="muted"><i class="fa-solid fa-building"></i> ${esc(e.dept || '—')}<br><i class="fa-solid fa-envelope"></i> ${esc(e.email || '—')}<br><i class="fa-solid fa-phone"></i> ${esc(e.phone || '—')}</small>${session.role === 'manager' ? `<button class="ghost-btn" style="width:100%;margin-top:14px" onclick="viewEmployeeProfile('${e.dbId}')"><i class="fa-regular fa-address-card"></i> عرض الملف</button>` : ''}</div>`).join('') || emptyBlock('fa-users', 'لا توجد زملاء مطابقون للبحث');
}

async function loadDirectoryLive() {
  const { data: rows, error } = await supabaseClient.rpc('employee_directory');
  if (error) { toast('تعذر تحميل دليل الموظفين: ' + error.message, 'error'); return; }
  const mapped = (rows || []).map(e => ({ id: e.employee_code || e.id, dbId: e.id, name: e.full_name || '—', dept: e.department || '—', job: e.job_title || '—', phone: e.phone || '—', email: e.email || '—', status: e.status || 'active' }));
  window.__directoryRows = mapped;
  const departmentFilter = document.getElementById('dirDeptFilter');
  if (departmentFilter) { const selected = departmentFilter.value; const departments = [...new Set([...depts, ...mapped.map(e => e.dept).filter(d => d && d !== '—')])]; departmentFilter.innerHTML = `<option value="">كل الأقسام</option>${departments.map(d => `<option>${esc(d)}</option>`).join('')}`; if (departments.includes(selected)) departmentFilter.value = selected; }
  if (document.getElementById('directoryGrid')) document.getElementById('directoryGrid').innerHTML = directoryCards(mapped);
  if (document.getElementById('orgStructure')) {
    const counts = {}; mapped.forEach(e => { counts[e.dept] = (counts[e.dept] || 0) + 1; });
    const departments = [...new Set([...depts, ...Object.keys(counts)])];
    document.getElementById('orgStructure').innerHTML = departments.map(d => `<div class="quick"><span class="avatar">${esc(d[0] || '—')}</span><div><b>${esc(d)}</b><small class="muted" style="display:block">${counts[d] || 0} موظفين</small></div></div>`).join('');
    const count = document.getElementById('orgDeptCount'); if (count) count.textContent = `${departments.length} أقسام`;
  }
}

function filterDirectory(q) {
  const query = String(q ?? document.getElementById('dirSearch')?.value ?? '').trim().toLowerCase();
  const dept = document.getElementById('dirDeptFilter')?.value || '';
  const source = session.role === 'manager' ? (data.employees || []) : (window.__directoryRows || []);
  const rows = source.filter(e => (!query || `${e.name} ${e.email} ${e.phone} ${e.dept} ${e.job}`.toLowerCase().includes(query)) && (!dept || e.dept === dept));
  const grid = document.getElementById('directoryGrid'); if (grid) grid.innerHTML = directoryCards(rows);
}


// ==========================================================
// Route table
// ==========================================================
var views = {
  employees: employeesView,
  attendance: attendanceView,
  missions: missionsView,
  payroll: payrollView,
  rules: rulesView,
  settings: settingsView,
  directory: directoryView
};


// ==========================================================
// Modal open/close helpers
// ==========================================================
function openModal(html) {
  document.getElementById('modal').innerHTML = html;
  document.getElementById('modalBackdrop').classList.add('show')
}

function closeModal() {
  document.getElementById('modalBackdrop').classList.remove('show');
  let v = document.querySelector('video');
  if (v && v.srcObject) v.srcObject.getTracks().forEach(t => t.stop())
}


// ==========================================================
// Employee modal & CRUD
// ==========================================================
function openEmployeeModal(dbId = null) {
  let e = dbId ? data.employees.find(x => String(x.dbId) === String(dbId)) : {};
  openModal(`<div class="modal-head"><h3>${dbId?'تعديل بيانات الموظف':'إضافة موظف جديد'}</h3><button class="close" onclick="closeModal()">×</button></div><div class="modal-body"><div class="form-grid"><div class="form-group"><label>الاسم الكامل</label><input id="m-name" class="form-control" value="${esc(e.name||'')}" placeholder="مثال: فاطمة علي"></div><div class="form-group"><label>البريد الإلكتروني</label><input id="m-email" class="form-control ltr" value="${esc(e.email||'')}"></div><div class="form-group"><label>الهاتف</label><input id="m-phone" class="form-control ltr" value="${esc(e.phone||'')}"></div><div class="form-group"><label>القسم</label><select id="m-dept" class="form-control">${depts.map(d=>`<option ${esc(d===e.dept?'selected':'')}>${d}</option>`).join('')}</select></div><div class="form-group"><label>المسمى الوظيفي</label><input id="m-job" class="form-control" value="${esc(e.job||'')}"></div><div class="form-group"><label>الراتب</label><input id="m-salary" type="number" class="form-control ltr" value="${e.salary||''}"></div><div class="form-group"><label>رصيد الإجازات (أيام سنويًا)</label><input id="m-leave-balance" type="number" min="0" step="1" class="form-control ltr" value="${e.leaveBalanceDays ?? 21}"></div><div class="form-group"><label>تاريخ الانضمام</label><input id="m-join" type="date" class="form-control ltr" value="${e.join||''}"></div>${session.role==='manager'?`<div class="form-group full"><div class="perm-box"><label class="switch"><input id="m-mission-permission" type="checkbox" ${e.canCreateMissions?'checked':''}><span class="track"></span></label><div><b>صلاحية المأموريات</b><small>السماح لهذا الموظف بإنشاء المأموريات واعتمادها. مغلقة افتراضيًا ويمكنك تفعيلها لأي موظف.</small></div></div></div>`:''}</div></div><div class="modal-foot"><button class="primary-btn" onclick="saveEmployee(${dbId?`'${dbId}'`:'null'})">حفظ الموظف</button>${session.role==='manager'&&dbId?`<button class="ghost-btn" onclick="resetEmployeePassword('${dbId}')"><i class="fa-solid fa-key"></i> إعادة تعيين كلمة المرور</button>`:''}<button class="ghost-btn" onclick="closeModal()">إلغاء</button></div>`)
}
async function createEmployeeRequest(employee){
  const duplicate=await supabaseClient.from('employees').select('id,full_name,email').eq('company_id',session.company_id).ilike('email',employee.email).maybeSingle();
  if(duplicate.data) return {duplicate:true};
  let lastError=null;
  for(let attempt=0;attempt<2;attempt++){
    const result=await supabaseClient.functions.invoke('create-employee',{body:employee});
    if(result.data?.ok) return result;
    lastError=result.error||new Error(result.data?.error||'تعذر إنشاء الموظف');
    const status=lastError?.context?.status||lastError?.status;
    await new Promise(resolve=>setTimeout(resolve,attempt===0?900:0));
    const created=await supabaseClient.from('employees').select('id,full_name,email').eq('company_id',session.company_id).ilike('email',employee.email).maybeSingle();
    if(created.data) return {alreadyCreated:true,data:{ok:true}};
    if(status&&status<500) break;
  }
  return {error:lastError};
}
async function saveEmployee(idx) {
  if(saveEmployee.busy)return;
  saveEmployee.busy=true;
  const button=document.querySelector('#modal button[onclick^="saveEmployee"]');if(button){button.disabled=true;button.dataset.oldText=button.innerHTML;button.innerHTML='<i class="fa-solid fa-spinner fa-spin"></i> جارٍ الحفظ...';}
  try{
    let employee = {
      full_name: document.getElementById('m-name').value.trim() || 'موظف جديد',
      email: document.getElementById('m-email').value.trim().toLowerCase(),
      phone: document.getElementById('m-phone').value.replace(/[\u0660-\u0669]/g,c=>String(c.charCodeAt(0)-0x0660)).trim(),
      department: document.getElementById('m-dept').value,
      job_title: document.getElementById('m-job').value,
      salary: +document.getElementById('m-salary').value || 0,
      leave_balance_days: Math.max(0, parseInt(document.getElementById('m-leave-balance').value,10)||0),
      join_date: document.getElementById('m-join').value || null,
can_create_missions: session.role==='manager' && !!document.getElementById('m-mission-permission')?.checked
};
    if (idx === null) {
      if (!employee.email) { toast('البريد الإلكتروني مطلوب لإنشاء حساب الموظف', 'error'); return; }
if (!employee.phone) { toast('رقم الموبايل مطلوب لإرسال بيانات الدخول للموظف عبر واتساب', 'error'); return; }
      const result=await createEmployeeRequest(employee);
      if(result.duplicate){toast('يوجد موظف مسجل بهذا البريد الإلكتروني بالفعل','error');return;}
      if(result.alreadyCreated){closeModal();await loadEmployeesLive();const created=data.employees.find(x=>String(x.email).toLowerCase()===employee.email);if(created?.dbId)await supabaseClient.from('employees').update({leave_balance_days:employee.leave_balance_days}).eq('id',created.dbId);toast('تم إنشاء الموظف بالفعل. أُعيد حفظ رصيد الإجازات؛ أعد تحميل القائمة إذا لم يظهر التحديث.','warning');return;}
      if(result.error){
        const detail=result.error?.context?.body?.error||result.error?.message||'خطأ غير معروف';
        toast('تعذر إنشاء الموظف: '+detail+' — جرّب مرة أخرى بعد لحظات.','error');return;
      }
      closeModal();await loadEmployeesLive();const created=data.employees.find(x=>String(x.email).toLowerCase()===employee.email);if(created?.dbId){const quotaSave=await supabaseClient.from('employees').update({leave_balance_days:employee.leave_balance_days}).eq('id',created.dbId);if(quotaSave.error)toast('تم إنشاء الحساب لكن تعذر حفظ رصيد الإجازة: '+quotaSave.error.message,'error');}
      showEmployeeCredentials('تم إنشاء الموظف',{...result.data,phone:result.data?.employee?.phone||employee.phone,name:result.data?.employee?.full_name||employee.full_name});
    } else {
      let result = await supabaseClient.from('employees').update(employee).eq('id', idx);
      if (result.error) { toast('تعذر حفظ الموظف: ' + result.error.message, 'error'); return; }
      closeModal();await loadEmployeesLive();toast('تم تحديث بيانات الموظف');
    }
  } finally {
    saveEmployee.busy=false;
    const button=document.querySelector('#modal button[onclick^="saveEmployee"]');if(button){button.disabled=false;button.innerHTML=button.dataset.oldText||'حفظ الموظف';}
  }
}
saveEmployee.busy=false;
function showEmployeeCredentials(title,d){
lastCredentials={name:d.name||'',phone:d.phone||'',email:d.login_email||'',temp:d.temporary_password||'',reset:!!d.reset};
openModal(`<div class="modal-head"><h3>${esc(title)}</h3><button class="close" onclick="closeModal()">×</button></div><div class="modal-body"><div class="form-group"><label>البريد الإلكتروني (اسم الدخول)</label><input class="form-control ltr" value="${esc(d.login_email||'')}" readonly></div><div class="form-group"><label>كلمة المرور المؤقتة</label><div class="password-copy-row"><input id="tempPasswordValue" class="form-control ltr" value="${esc(d.temporary_password||'')}" readonly><button class="primary-btn" onclick="copyTemporaryPassword()"><i class="fa-solid fa-copy"></i> نسخ</button></div></div><small class="muted">يُطلب من الموظف تغيير كلمة المرور عند أول دخول.</small></div><div class="modal-foot"><button class="primary-btn" style="background:#25D366;border-color:#25D366" onclick="sendCredentialsWhatsApp()"><i class="fa-brands fa-whatsapp"></i> إرسال عبر واتساب</button><button class="ghost-btn" onclick="closeModal()">إغلاق</button></div>`);
}
function whatsappNumber(raw){
let d=String(raw||'').replace(/[\u0660-\u0669]/g,c=>String(c.charCodeAt(0)-0x0660)).replace(/[^\d+]/g,'');
const intl=d.startsWith('+')||d.startsWith('00');
d=d.replace(/^\+/,'').replace(/^00/,'');
if(/^0(10|11|12|15)\d{8}$/.test(d))return '2'+d;
if(/^(10|11|12|15)\d{8}$/.test(d))return '20'+d;
if(/^20(10|11|12|15)\d{8}$/.test(d))return d;
return intl&&/^\d{8,15}$/.test(d)?d:'';
}
function sendCredentialsWhatsApp(){
const c=lastCredentials;if(!c)return;
const url=location.origin+location.pathname.replace(/index\.html$/,'');
const msg=['مرحبًا'+(c.name?' '+c.name:'')+'،',c.reset?'تم إعادة تعيين كلمة المرور الخاصة بك على نظام الحضور.':'تم إنشاء حسابك على نظام الحضور.','الرابط: '+url,'البريد: '+c.email,'كلمة المرور المؤقتة: '+c.temp,'سيُطلب منك تغييرها عند أول دخول.'].join('\n');
const num=whatsappNumber(c.phone);
window.open('https://wa.me/'+num+'?text='+encodeURIComponent(msg),'_blank','noopener');
}
async function resetEmployeePassword(dbId){
if(!confirm('سيتم إنشاء كلمة مرور مؤقتة جديدة وستتوقف كلمة مروره الحالية، وتقدر تبعتها له بعدها عبر واتساب. متابعة؟'))return;
const nameBeforeReset=document.getElementById('m-name')?.value||'';
const r=await supabaseClient.functions.invoke('reset-employee-password',{body:{employee_id:dbId}});
if(r.error||r.data?.ok===false){toast('تعذر إعادة التعيين: '+(r.data?.error||r.error?.message),'error');return}
showEmployeeCredentials('تمت إعادة تعيين كلمة المرور',{...r.data,reset:true,name:nameBeforeReset});
}
async function copyTemporaryPassword(){const el=document.getElementById('tempPasswordValue');if(!el)return;try{await navigator.clipboard.writeText(el.value);toast('تم نسخ كلمة المرور المؤقتة ✓');}catch(e){el.select();document.execCommand('copy');toast('تم نسخ كلمة المرور المؤقتة ✓');}}
async function deleteEmployee(dbId) {
  if (!confirm('هل تريد حذف هذا الموظف؟ سيتم حذف حسابه وكل بياناته وملفاته (الحضور والإجازات والمرتبات والمأموريات والصور والإشعارات) نهائيًا ولا يمكن استرجاعها.')) return;
let result = await supabaseClient.functions.invoke('delete-employee', { body: { employee_id: dbId } });
if (result.error || result.data?.ok === false) {
toast('تعذر حذف الموظف: ' + (result.data?.error || result.error?.message), 'error');
return
}
  await loadEmployeesLive();
if (result.data?.files_failed || result.data?.auth_deleted === false) toast('تم حذف بيانات الموظف لكن تعذر حذف جزء من الملفات/الحساب. أعد المحاولة أو راجع الدعم الفني.', 'error');
else toast('تم حذف الموظف وكل بياناته نهائيًا')
}


// ==========================================================
// Leave modal & approvals
// ==========================================================
async function notifyManagersAboutEmployeeAction(title,message,page='dashboard',targetId=null){
  if(session?.role!=='employee')return;
  const q=await supabaseClient.from('profiles').select('id').eq('company_id',session.company_id).eq('role','manager');
  if(q.data?.length) await supabaseClient.from('notifications').insert(q.data.map(m=>({user_id:m.id,title,message,target_page:page,target_id:targetId})));
}
// ==========================================================
// Mission modal
// ==========================================================
async function openMissionModal(missionId=null) {
  let r=null;
  if(missionId){ const q=await supabaseClient.from('missions').select('*').eq('id',missionId).maybeSingle(); r=q.data; if(q.error||!r){toast('تعذر تحميل المأمورية للتعديل','error');return;} }
  const missionEmps=[...await loadMissionEmployeeOptions()];
  if(r&&!missionEmps.some(e=>String(e.dbId)===String(r.employee_id))) missionEmps.unshift({id:r.employee_id,dbId:r.employee_id,name:(window.__missionRows||[]).find(x=>String(x.id)===String(r.id))?.employees?.full_name||'الموظف الحالي'});
  if(!missionEmps.length){toast('لا يوجد موظفون متاحون لإسناد المأموريات','error');return;}
  openModal(`<div class="modal-head"><h3>${missionId?'تعديل المأمورية':'إضافة مأمورية'}</h3><button class="close" onclick="closeModal()">×</button></div><div class="modal-body"><div class="form-grid"><div class="form-group full"><label>عنوان المأمورية</label><input id="mi-title" class="form-control" value="${esc(r?.title||'')}"></div><div class="form-group"><label>الموظف</label><select id="mi-emp" class="form-control">${missionEmps.map(e=>`<option value="${esc(e.dbId||e.id)}" ${r&&String(r.employee_id)===String(e.dbId||e.id)?'selected':''}>${esc(e.name)}</option>`).join('')}</select></div><div class="form-group"><label>الوجهة</label><input id="mi-dest" class="form-control" value="${esc(r?.destination||'')}"></div><div class="form-group full"><label>الغرض / المطلوب</label><input id="mi-purpose" class="form-control" value="${esc(r?.purpose||'')}"></div><div class="form-group"><label>من تاريخ</label><input id="mi-start" type="date" class="form-control ltr" value="${r?.start_date||''}"></div><div class="form-group"><label>إلى تاريخ</label><input id="mi-end" type="date" class="form-control ltr" value="${r?.end_date||''}"></div><div class="form-group"><label>وسيلة النقل</label><input id="mi-trans" class="form-control" value="${esc(r?.transportation||'')}"></div><div class="form-group"><label>الحالة</label><select id="mi-status" class="form-control"><option value="scheduled" ${esc(!r||r.status==='scheduled'?'selected':'')}>مجدولة</option><option value="in_progress" ${esc(r?.status==='in_progress'?'selected':'')}>قيد التنفيذ</option><option value="completed" ${esc(r?.status==='completed'?'selected':'')}>مكتملة</option></select></div><div class="form-group"><label>المصروفات</label><input id="mi-exp" type="number" class="form-control ltr" value="${r?.expenses||0}"></div><div class="form-group full"><div class="card" style="margin:0;background:var(--bg);box-shadow:none"><b>الموقع</b><p class="muted" style="margin:6px 0 0">لن يحدد المدير إحداثيات. عند الوصول، يرسل الموظف موقعه الحالي ووقت التسجيل مع السيلفي.</p></div></div></div></div><div class="modal-foot"><button class="primary-btn" onclick="saveMission(${missionId?`'${missionId}'`:'null'})">${missionId?'حفظ التعديل':'حفظ وإرسال للموظف'}</button><button class="ghost-btn" onclick="closeModal()">إلغاء</button></div>`)
}
async function notifyMissionEmployee(employeeId,title,message,targetId){
  const profileId=await employeeProfileId(employeeId);
  if(profileId) await supabaseClient.from('notifications').insert({user_id:profileId,title,message,target_page:'missions',target_id:targetId});
}
async function notifyEmployeeProfile(employeeId,title,message,targetPage,targetId){
try{
const profileId=await employeeProfileId(employeeId);
if(profileId) await supabaseClient.from('notifications').insert({user_id:profileId,title,message,target_page:targetPage||null,target_id:targetId||null});
}catch(err){console.warn('notification failed',err)}
}
async function saveMission(missionId=null) {
  if(!canManageMissions()){toast('ليس لديك صلاحية إدارة المأموريات','error');return;}
  const empPick=document.getElementById('mi-emp').value; let emp=(await loadMissionEmployeeOptions()).find(e=>String(e.id)===String(empPick)); if(!emp&&missionId){const cur=(window.__missionRows||[]).find(x=>String(x.id)===String(missionId)); if(cur&&String(cur.employee_id)===String(empPick)) emp={id:empPick};}
  if(!emp?.id || companyManagerEmployeeIds.includes(String(emp.id))){toast('لا يمكن إسناد مأمورية إلى مدير الشركة','error');return;}
  const mission={company_id:session.company_id,employee_id:emp.id,title:document.getElementById('mi-title').value||'مأمورية جديدة',destination:document.getElementById('mi-dest').value||'—',purpose:document.getElementById('mi-purpose').value||'—',start_date:document.getElementById('mi-start').value||null,end_date:document.getElementById('mi-end').value||null,start_time:null,end_time:null,transportation:document.getElementById('mi-trans').value||'—',expenses:+document.getElementById('mi-exp').value||0,status:document.getElementById('mi-status').value};
  const result=missionId?await supabaseClient.from('missions').update(mission).eq('id',missionId).select('id').single():await supabaseClient.from('missions').insert(mission).select('id').single();
  if(result.error){toast('تعذر حفظ المأمورية: '+result.error.message,'error');return;}
  const savedId=result.data?.id||missionId; if(missionId) await notifyMissionEmployee(emp.id,'تم تعديل مأمورية',`تم تعديل المأمورية «${mission.title}» بواسطة الإدارة.`,savedId);
  closeModal();openPage('missions');toast(missionId?'تم تعديل المأمورية وإشعار الموظف':'تم حفظ المأمورية وإرسالها للموظف');
}
async function deleteMission(id){
  if(!canManageMissions())return;
  if(!confirm('حذف المأمورية سيحذف تسجيل تنفيذها المرتبط بها. هل تريد المتابعة؟'))return;
  const q=await supabaseClient.from('missions').select('employee_id,title').eq('id',id).maybeSingle();
  if(q.data?.employee_id) await notifyMissionEmployee(q.data.employee_id,'تم حذف مأمورية',`تم حذف المأمورية «${q.data.title||''}» بواسطة الإدارة.`,id);
  const ph=await supabaseClient.from('mission_attendance').select('photo_path').eq('mission_id',id);
const photoPaths=(ph.data||[]).map(x=>x.photo_path).filter(Boolean);
const r=await supabaseClient.from('missions').delete().eq('id',id);
if(r.error){toast('تعذر حذف المأمورية: '+r.error.message,'error');return;}
if(photoPaths.length) await supabaseClient.storage.from('mission-photos').remove(photoPaths);
  openPage('missions');toast('تم حذف المأمورية');
}
function openMissionCheckIn(id) {
  const m=(window.__missionRows||[]).find(x=>String(x.id)===String(id)); if(!m)return;
  const now=new Date(), start=m.start_date?new Date(`${m.start_date}T00:00`):null, end=m.end_date?new Date(`${m.end_date}T23:59:59`):null;
  if((start&&now<start)||(end&&now>end)){toast('التسجيل غير متاح الآن؛ المأمورية خارج الوقت المحدد من المدير','error');return;}
  window.__activeMission=m;window.__missionPhoto=null;window.__missionCameraStream=null;window.__missionCoords=null;
  openModal(`<div class="modal-head"><h3>تسجيل حضور المأمورية</h3><button class="close" onclick="stopMissionCamera();closeModal()">×</button></div><div class="modal-body"><p><b>${esc(m.title)}</b> — ${esc(m.destination||'—')}</p><div class="card" style="margin:0 0 14px;background:var(--bg);box-shadow:none"><b id="missionLocStatus">جاري تحديد موقعك الحالي...</b><small id="missionLocDetails" class="muted"></small></div><div class="form-group"><label>صورة سيلفي من الكاميرا</label><video id="missionCamera" autoplay playsinline style="display:none;width:100%;max-height:320px;object-fit:cover;border-radius:14px;background:#111"></video><canvas id="missionCanvas" style="display:none"></canvas><img id="missionPhotoPreview" style="display:none;width:100%;max-height:320px;object-fit:cover;border-radius:14px"><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button type="button" class="primary-btn" onclick="startMissionCamera()"><i class="fa-solid fa-camera"></i> فتح الكاميرا</button><button type="button" id="missionCaptureBtn" class="ghost-btn" style="display:none" onclick="captureMissionPhoto()"><i class="fa-solid fa-circle"></i> التقاط الصورة</button></div><small class="muted">سيتم إرسال موقعك الحالي ووقت التسجيل والدقة مع السيلفي إلى المدير.</small></div></div><div class="modal-foot"><button id="missionCheckBtn" class="primary-btn" disabled onclick="submitMissionCheckIn()"><i class="fa-solid fa-paper-plane"></i> إرسال التسجيل</button><button class="ghost-btn" onclick="stopMissionCamera();closeModal()">إلغاء</button></div>`);
  navigator.geolocation?.getCurrentPosition(pos=>{window.__missionCoords=pos.coords;document.getElementById('missionLocStatus').textContent='تم تحديد موقعك الحالي ✓';document.getElementById('missionLocStatus').style.color='var(--success)';document.getElementById('missionLocDetails').innerHTML=`الموقع: ${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}<br>وقت القراءة: ${new Date().toLocaleString('ar-EG-u-nu-latn')} · دقة GPS: ${Math.round(pos.coords.accuracy||0)}م`;document.getElementById('missionCheckBtn').disabled=!window.__missionPhoto;},()=>{document.getElementById('missionLocStatus').textContent='يجب السماح بالموقع للتسجيل';document.getElementById('missionLocStatus').style.color='var(--danger)'},{enableHighAccuracy:true,timeout:20000,maximumAge:0});
}
async function startMissionCamera() {
  const video=document.getElementById('missionCamera');
  if (!navigator.mediaDevices?.getUserMedia) { toast('الكاميرا المباشرة غير مدعومة على هذا المتصفح', 'error'); return; }
  try { window.__missionCameraStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'user'},width:{ideal:1280},height:{ideal:720}},audio:false}); video.srcObject=window.__missionCameraStream; video.style.display='block'; document.getElementById('missionCaptureBtn').style.display='inline-flex'; }
  catch(e) { toast('تعذر فتح الكاميرا؛ اسمح بصلاحية الكاميرا ثم جرّب مرة أخرى', 'error'); }
}
function captureMissionPhoto() {
  const video=document.getElementById('missionCamera'), canvas=document.getElementById('missionCanvas'), preview=document.getElementById('missionPhotoPreview');
  if (!video?.videoWidth) { toast('انتظر فتح الكاميرا أولًا', 'error'); return; }
  canvas.width=video.videoWidth; canvas.height=video.videoHeight; canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
  canvas.toBlob(blob => { window.__missionPhoto=new File([blob],`mission-${Date.now()}.jpg`,{type:'image/jpeg'}); preview.src=URL.createObjectURL(blob); preview.style.display='block'; stopMissionCamera(); const btn=document.getElementById('missionCheckBtn'); if(btn) btn.disabled=!window.__missionCoords; toast('تم التقاط الصورة، اضغط إرسال التسجيل'); },'image/jpeg',.88);
}
function stopMissionCamera() { if (window.__missionCameraStream) { window.__missionCameraStream.getTracks().forEach(t=>t.stop()); window.__missionCameraStream=null; } }
async function submitMissionCheckIn() {
  const m=window.__activeMission,file=window.__missionPhoto,c=window.__missionCoords,checkTime=new Date().toISOString(),checkTimeLabel=new Date(checkTime).toLocaleString('ar-EG-u-nu-latn');
  if(!m||!c||!file){toast('الموقع الحالي والسيلفي مطلوبان','error');return;}
  if(file.size>8*1024*1024){toast('حجم الصورة يجب ألا يتجاوز 8 ميجابايت','error');return;}
  const e=await getCurrentEmployee();if(!e)return;
  const path=`${session.company_id}/${m.id}/${session.id}-${Date.now()}.${(file.name.split('.').pop()||'jpg').toLowerCase()}`;
  const upload=await supabaseClient.storage.from('mission-photos').upload(path,file,{upsert:false,contentType:file.type||'image/jpeg'});
  if(upload.error){toast('تعذر رفع الصورة: '+upload.error.message,'error');return;}
  const locationUrl=`https://www.google.com/maps?q=${encodeURIComponent(c.latitude+','+c.longitude)}`; const missionResult=await supabaseClient.from('mission_attendance').insert({mission_id:m.id,company_id:session.company_id,employee_id:e.id,employee_profile_id:session.id,check_in:checkTime,latitude:c.latitude,longitude:c.longitude,location_url:locationUrl,accuracy:c.accuracy,photo_path:path});
  if(missionResult.error){toast('تعذر حفظ تسجيل المأمورية: '+missionResult.error.message,'error');return;}
  await supabaseClient.from('missions').update({status:'pending_approval'}).eq('id',m.id);
  const {data:managers}=await supabaseClient.from('profiles').select('id').eq('company_id',session.company_id).eq('role','manager');
  if(managers?.length)await supabaseClient.from('notifications').insert(managers.map(x=>({user_id:x.id,title:'مأمورية بانتظار اعتمادك',message:`تم تنفيذ المأمورية «${m.title}» الساعة ${checkTimeLabel} وإرسال الموقع والسيلفي. اضغط اعتماد لتسجيل الحضور العادي.`,target_page:'missions',target_id:m.id})));
  stopMissionCamera();closeModal();openPage('missions');toast('تم تسجيل حضورك تلقائيًا بوقت تنفيذ المأمورية، وإرسالها للمدير للمراجعة ✓');
}
async function approveMission(id){
  if(!canManageMissions())return;
  const r=await supabaseClient.from('mission_attendance').select('*').eq('mission_id',id).order('created_at',{ascending:false}).limit(1).maybeSingle();
  if(r.error||!r.data){toast('لا يوجد تنفيذ لاعتماده','error');return;}
  if(session.role!=='manager'&&String(r.data.employee_id)===String(data.currentEmployee?.id)){toast('مأموريتك يعتمدها المدير','error');return;}
  const e={data:{id:r.data.employee_id,profile_id:r.data.employee_profile_id||await employeeProfileId(r.data.employee_id)}};
  if(!e.data.profile_id){toast('تعذر العثور على الموظف','error');return;}
  const checkTime=r.data.check_in,c={latitude:r.data.latitude,longitude:r.data.longitude,accuracy:r.data.accuracy};
  const approvalRules=await getCompanyRules(),officeApprovalStatus=attendanceStatusFor(checkTime,approvalRules);
  const dayRange=cairoDayRange(checkTime);
  const exists=await supabaseClient.from('attendance').select('id,status,source,late_minutes_override').eq('company_id',session.company_id).eq('employee_id',e.data.id).gte('check_in',dayRange.start).lt('check_in',dayRange.end).limit(1).maybeSingle();
  const missionApprovalStatus=exists.data?.source==='mission'?(exists.data.status==='completed'?'completed':Number(exists.data.late_minutes_override||0)>0?'late':'present'):officeApprovalStatus;
  let result;
  if(exists.data?.id) result=await supabaseClient.from('attendance').update({status:missionApprovalStatus,latitude:c.latitude,longitude:c.longitude,accuracy:c.accuracy}).eq('id',exists.data.id);
  else result=await supabaseClient.from('attendance').insert({company_id:session.company_id,employee_id:e.data.id,employee_profile_id:e.data.profile_id,check_in:checkTime,latitude:c.latitude,longitude:c.longitude,accuracy:c.accuracy,status:officeApprovalStatus});
  if(result.error){toast('تعذر تسجيل الحضور بعد الاعتماد: '+result.error.message,'error');return;}
  const up=await supabaseClient.from('missions').update({status:'completed',approved_at:new Date().toISOString(),approved_by:session.id}).eq('id',id);
  if(up.error){toast('تم تسجيل الحضور لكن تعذر اعتماد المأمورية: '+up.error.message,'error');return;}
  await notifyEmployeeProfile(e.data.id,'تم اعتماد المأمورية','تم اعتماد تنفيذ المأمورية وتسجيل حضورك العادي لهذا اليوم.','attendance',id);
  openPage('missions');toast('تم اعتماد المأمورية وتسجيل الحضور العادي ✓');
}
async function openMissionReport(id) {
  const r=await supabaseClient.from('mission_attendance').select('*').eq('mission_id',id).order('created_at',{ascending:false}).limit(1).maybeSingle();
  if(r.error||!r.data){toast('لا يوجد تسجيل تنفيذ لهذه المأمورية','error');return;}
  const m=(window.__missionRows||[]).find(x=>String(x.id)===String(id)), signed=await supabaseClient.storage.from('mission-photos').createSignedUrl(r.data.photo_path,600), mapUrl=r.data.location_url||`https://www.google.com/maps?q=${encodeURIComponent(r.data.latitude+','+r.data.longitude)}`;
  openModal(`<div class="modal-head"><h3>تفاصيل تنفيذ المأمورية</h3><button class="close" onclick="closeModal()">×</button></div><div class="modal-body"><p><b>${esc(m?.title||'مأمورية')}</b></p><p class="muted">وقت التسجيل: ${new Date(r.data.check_in).toLocaleString('ar-EG-u-nu-latn')}<br>الدقة: ${Math.round(r.data.accuracy||0)} متر</p><a class="primary-btn" href="${esc(safeUrl(mapUrl))}" target="_blank" rel="noopener"><i class="fa-solid fa-map-location-dot"></i> فتح موقع التسجيل في خرائط Google</a>${signed.data?.signedUrl?`<img src="${signed.data.signedUrl}" alt="صورة تنفيذ المأمورية" style="max-width:100%;margin-top:16px;border-radius:14px">`:'<p class="muted">تعذر عرض الصورة</p>'}</div>`);
}
// ==========================================================
// Calculate distance between two GPS points in meters (Haversine formula).
function geoDistance(lat1,lng1,lat2,lng2){
  const R=6371000,toRad=x=>Number(x)*Math.PI/180;
  const a1=toRad(lat1),a2=toRad(lat2),dLat=toRad(Number(lat2)-Number(lat1)),dLng=toRad(Number(lng2)-Number(lng1));
  const h=Math.sin(dLat/2)**2+Math.cos(a1)*Math.cos(a2)*Math.sin(dLng/2)**2;
  return 2*R*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))));
}
// Check-in/out modal (GPS geofence verification)
// ==========================================================
// Check-in/out modal (GPS geofence verification)
// ==========================================================
function openAttendanceModal() {
  locationOk=false; attendanceBusy=false;
  openModal(`<div class="modal-head"><h3>تسجيل الحضور</h3><button class="close" onclick="closeModal()">×</button></div><div class="modal-body"><div class="card" style="margin:0;background:var(--bg);box-shadow:none"><div style="display:flex;justify-content:space-between"><span>GPS Location</span><b id="locStatus">جاري التحقق...</b></div><small id="locDetails" class="muted">يرجى السماح بالوصول إلى موقعك</small></div></div><div class="modal-foot"><button id="checkBtn" class="primary-btn" disabled onclick="completeCheckIn()">تأكيد تسجيل الحضور</button><button class="ghost-btn" onclick="closeModal()">إلغاء</button></div>`);
  getLocation()
}
let locationOk = false;
let attendanceBusy = false;

function getLocation() {
  const status=document.getElementById('locStatus'),details=document.getElementById('locDetails');
  if(status)status.textContent='جاري تحديد موقعك...';
  if(details)details.textContent='انتظر لحظات، لا تغلق نافذة التسجيل.';
  locationOk=false;enableCheck();
  if(!navigator.geolocation){locationDenied('المتصفح لا يدعم تحديد الموقع');return;}
  navigator.geolocation.getCurrentPosition(p=>{
    window.lastAttendanceCoords={latitude:p.coords.latitude,longitude:p.coords.longitude,accuracy:p.coords.accuracy};locationOk=true;
    if(status)status.innerHTML='<span style="color:var(--success)">تم التحقق ✓</span>';
    if(details)details.textContent=`Latitude: ${p.coords.latitude.toFixed(5)} · Longitude: ${p.coords.longitude.toFixed(5)} · Accuracy: ${Math.round(p.coords.accuracy)}m`;
    enableCheck();
  },err=>{const msg=err?.code===1?'اسمح للموقع من إعدادات المتصفح ثم اضغط إعادة المحاولة':err?.code===3?'استغرق تحديد الموقع وقتًا طويلًا؛ اضغط إعادة المحاولة':'تعذر تحديد الموقع؛ تأكد من تشغيل GPS ثم أعد المحاولة';locationDenied(msg);},{enableHighAccuracy:true,timeout:20000,maximumAge:10000});
}
function locationDenied(message='يجب السماح بالوصول إلى الموقع لتسجيل الحضور.') {
  locationOk=false;const status=document.getElementById('locStatus'),details=document.getElementById('locDetails');
  if(status)status.innerHTML='<span style="color:var(--danger)">غير متاح</span>';
  if(details)details.innerHTML=`${message} <button type="button" class="ghost-btn" style="margin-top:8px" onclick="getLocation()">إعادة المحاولة</button>`;
  enableCheck();
}
function enableCheck(){const b=document.getElementById('checkBtn');if(b)b.disabled=!locationOk||attendanceBusy;}
async function getCurrentEmployee(withPermission=false) {
  let {
    data: e,
    error
  } = await supabaseClient.from('employees').select(withPermission?'id,full_name,can_create_missions':'id').eq('company_id', session.company_id).eq('profile_id', session.id).single();
  if (error || !e) {
    toast('لم يتم ربط حسابك بسجل موظف في Supabase', 'error');
    return null
  }
  return e
}
async function completeCheckIn(){
  if(attendanceBusy)return;
  if(!locationOk){toast('انتظر تحديد الموقع أو اضغط إعادة المحاولة','error');return;}
  attendanceBusy=true;const button=document.getElementById('checkBtn');if(button){button.disabled=true;button.dataset.oldText=button.innerHTML;button.innerHTML='<i class="fa-solid fa-spinner fa-spin"></i> جارٍ تسجيل الحضور...';}
  try{
    const e=await getCurrentEmployee();if(!e)return;
    let coords=window.lastAttendanceCoords;
    try{coords=await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(p=>resolve({latitude:p.coords.latitude,longitude:p.coords.longitude,accuracy:p.coords.accuracy}),reject,{enableHighAccuracy:true,timeout:15000,maximumAge:5000}));window.lastAttendanceCoords=coords;}catch(_){if(!coords){toast('تعذر تحديث موقعك الحالي؛ اضغط إعادة المحاولة','error');return;}}
    const locationsRes=await supabaseClient.from('company_locations').select('name,latitude,longitude,radius').eq('company_id',session.company_id).eq('active',true),locations=locationsRes.data||[];
    if(locationsRes.error){toast('تعذر قراءة مواقع الشركة: '+locationsRes.error.message,'error');return;}
    if(!locations.length){toast('لم يحدد المدير مواقع الشركة بعد','error');return;}
    const distances=locations.map(x=>({name:x.name,meters:geoDistance(Number(x.latitude),Number(x.longitude),coords.latitude,coords.longitude),radius:Number(x.radius)||200})),matched=distances.find(x=>x.meters<=x.radius);
    if(!matched){const nearest=distances.sort((a,b)=>a.meters-b.meters)[0];toast(`أنت خارج نطاق مواقع الشركة. أقرب موقع: ${Math.round(nearest.meters)} متر`,'error');return;}
    const todayRange=cairoDayRange();
    const existing=await supabaseClient.from('attendance').select('id,check_in').eq('company_id',session.company_id).eq('employee_id',e.id).gte('check_in',todayRange.start).lt('check_in',todayRange.end).limit(1).maybeSingle();
    if(existing.error){toast('تعذر التحقق من حضور اليوم: '+existing.error.message,'error');return;}
    if(existing.data){toast(`الحضور مسجل بالفعل اليوم الساعة ${new Date(existing.data.check_in).toLocaleTimeString('ar-EG-u-nu-latn',{hour:'2-digit',minute:'2-digit'})}`,'warning');return;}
    const now=new Date(),rules=await getCompanyRules(),status=attendanceStatusFor(now,rules),payload={company_id:session.company_id,employee_id:e.id,employee_profile_id:session.id,check_in:now.toISOString(),latitude:coords.latitude,longitude:coords.longitude,accuracy:coords.accuracy,status},result=await supabaseClient.from('attendance').insert(payload);
    if(result.error){toast('تعذر حفظ الحضور: '+result.error.message,'error');return;}
    data.notifications.unshift('تم تسجيل حضورك بالموقع.');save();closeModal();openPage('attendance');toast('تم تسجيل الحضور بالموقع ✓');
  }catch(error){
    console.error('completeCheckIn failed',error);
    toast('حدث خطأ أثناء تسجيل الحضور: '+(error?.message||'حاول مرة أخرى'),'error');
  }finally{attendanceBusy=false;const b=document.getElementById('checkBtn');if(b){b.disabled=!locationOk;b.innerHTML=b.dataset.oldText||'تأكيد تسجيل الحضور';}}
}
async function openCheckoutModal() {
  let e = await getCurrentEmployee();
  if (!e) return;
  let {
    data: row,
    error
  } = await supabaseClient.from('attendance').select('id,check_in').eq('employee_id', e.id).is('check_out', null).order('created_at', {
    ascending: false
  }).limit(1).maybeSingle();
  if (error) {
    toast('تعذر التحقق من حالة الحضور: ' + error.message, 'error');
    return
  }
  if (!row) {
    toast('يجب تسجيل الحضور أولًا قبل الانصراف', 'error');
    return
  }
  let inTime = new Date(row.check_in).toLocaleTimeString('ar-EG-u-nu-latn', {
    hour: '2-digit',
    minute: '2-digit'
  });
  locationOk=false;attendanceBusy=false;
  openModal(`<div class="modal-head"><h3>تسجيل الانصراف</h3><button class="close" onclick="closeModal()">×</button></div><div class="modal-body"><div class="card" style="background:var(--bg);box-shadow:none"><div style="display:flex;justify-content:space-between;margin-bottom:12px"><span>وقت الحضور</span><b>${inTime}</b></div><div style="display:flex;justify-content:space-between;margin-bottom:12px"><span>وقت الانصراف المتوقع</span><b id="checkoutTime">جاري الحساب...</b></div><div style="display:flex;justify-content:space-between"><span>حالة الموقع</span><b id="locStatus">جاري التحقق...</b></div><small id="locDetails" class="muted">يرجى السماح بالوصول إلى موقعك الحالي.</small></div><p class="muted"><i class="fa-solid fa-circle-info"></i> يجب تسجيل الانصراف من داخل نطاق مواقع الشركة؛ سيتم التحقق من GPS الآن.</p></div><div class="modal-foot"><button id="checkBtn" class="primary-btn" disabled onclick="completeCheckOut()"><i class="fa-solid fa-check"></i> تأكيد الانصراف</button><button class="ghost-btn" onclick="closeModal()">إلغاء</button></div>`);
  getLocation();
  document.getElementById('checkoutTime').textContent = new Date().toLocaleTimeString('ar-EG-u-nu-latn', {
    hour: '2-digit',
    minute: '2-digit'
  })
}
async function completeCheckOut() {
  if(attendanceBusy)return;
  if(!locationOk){toast('يلزم تحديد الموقع الحالي قبل الانصراف','error');return;}
  attendanceBusy=true;const button=document.getElementById('checkBtn');if(button){button.disabled=true;button.dataset.oldText=button.innerHTML;button.innerHTML='<i class="fa-solid fa-spinner fa-spin"></i> جارٍ التحقق والتسجيل...';}
  try{
    let e=await getCurrentEmployee();if(!e)return;
    let coords=window.lastAttendanceCoords;
    try{coords=await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(p=>resolve({latitude:p.coords.latitude,longitude:p.coords.longitude,accuracy:p.coords.accuracy}),reject,{enableHighAccuracy:true,timeout:15000,maximumAge:0}));window.lastAttendanceCoords=coords;}catch(_){toast('تعذر تحديث موقعك الحالي؛ أعد المحاولة','error');return;}
    const locationsRes=await supabaseClient.from('company_locations').select('name,latitude,longitude,radius').eq('company_id',session.company_id).eq('active',true),locations=locationsRes.data||[];
    if(locationsRes.error){toast('تعذر قراءة مواقع الشركة: '+locationsRes.error.message,'error');return;}
    if(!locations.length){toast('لم يحدد المدير مواقع الشركة بعد','error');return;}
    const distances=locations.map(x=>({name:x.name,meters:geoDistance(Number(x.latitude),Number(x.longitude),coords.latitude,coords.longitude),radius:Number(x.radius)||200})),matched=distances.find(x=>x.meters<=x.radius);
    if(!matched){const nearest=distances.sort((a,b)=>a.meters-b.meters)[0];toast(`أنت خارج نطاق مواقع الشركة. أقرب موقع: ${Math.round(nearest.meters)} متر`,'error');return;}
    const {data:row,error:findError}=await supabaseClient.from('attendance').select('id,check_in').eq('employee_id',e.id).is('check_out',null).order('created_at',{ascending:false}).limit(1).maybeSingle();
    if(findError||!row){toast('لا يوجد حضور مفتوح لتسجيل الانصراف','error');return;}
    const now=new Date(),hours=Math.max(0,Math.round(((now-new Date(row.check_in))/36e5)*100)/100);
    const {error}=await supabaseClient.from('attendance').update({check_out:now.toISOString(),work_hours:hours,check_out_latitude:coords.latitude,check_out_longitude:coords.longitude,check_out_accuracy:coords.accuracy}).eq('id',row.id);
    if(error){toast('تعذر حفظ الانصراف: '+error.message,'error');return;}
    data.notifications.unshift('تم تسجيل انصرافك بعد التحقق من موقعك.');save();closeModal();openPage('attendance');toast('تم التحقق من الموقع وتسجيل الانصراف ✓');
  }catch(error){console.error('completeCheckOut failed',error);toast('حدث خطأ أثناء تسجيل الانصراف: '+(error?.message||'حاول مرة أخرى'),'error');}
  finally{attendanceBusy=false;const b=document.getElementById('checkBtn');if(b){b.disabled=!locationOk;b.innerHTML=b.dataset.oldText||'<i class="fa-solid fa-check"></i> تأكيد الانصراف';}}
}


// ==========================================================
// Payroll slip
// ==========================================================
function openSlip(name, id, basic, net, allowances=0, overtime=0, deductions=0, month='—', status='draft') {
  openModal(`<div class="modal-head"><h3>كشف راتب — ${month}</h3><button class="close" onclick="closeModal()">×</button></div><div class="modal-body" id="slip"><div class="card" style="background:var(--bg);box-shadow:none"><div class="form-grid"><p><small class="muted">الموظف</small><br><b>${esc(name)}</b></p><p><small class="muted">الرقم الوظيفي</small><br><b>${esc(id)}</b></p><p><small class="muted">الراتب الأساسي</small><br><b>${basic.toLocaleString('ar-EG-u-nu-latn')} ج.م</b></p><p><small class="muted">البدلات</small><br><b>${allowances.toLocaleString('ar-EG-u-nu-latn')} ج.م</b></p><p><small class="muted">الوقت الإضافي</small><br><b>${overtime.toLocaleString('ar-EG-u-nu-latn')} ج.م</b></p><p><small class="muted">الاستقطاعات</small><br><b>${deductions.toLocaleString('ar-EG-u-nu-latn')} ج.م</b></p></div><div style="display:flex;justify-content:space-between;margin-top:20px"><span>الحالة</span><b>${status==='paid'?'مدفوع':'مسودة'}</b></div><div style="background:var(--bg);border-radius:14px;padding:18px;display:flex;justify-content:space-between;margin-top:20px"><span>صافي الراتب</span><strong style="font-size:22px;color:var(--primary)">${net.toLocaleString('ar-EG-u-nu-latn')} ج.م</strong></div></div></div><div class="modal-foot"><button class="primary-btn" onclick="window.print()"><i class="fa-solid fa-print"></i> طباعة كشف الراتب</button><button class="ghost-btn" onclick="closeModal()">إغلاق</button></div>`)
}
// ==========================================================
// Company geofencing rules
// ==========================================================
async function loadCompanyGeo() {
  const q=await supabaseClient.from('company_locations').select('id,name,map_url,latitude,longitude,radius,active').eq('company_id',session.company_id).order('created_at',{ascending:true}).limit(2);
  if(q.error){toast('تعذر قراءة مواقع الشركة — شغّل migration المواقع المتعددة','error');return;}
  (q.data||[]).forEach((x,i)=>{const n=document.getElementById(`companySiteName${i+1}`),u=document.getElementById(`companyMapUrl${i+1}`),r=document.getElementById(`companyRadius${i+1}`);if(n)n.value=x.name||'';if(u)u.value=x.map_url||'';if(r)r.value=x.radius||200;});
}
function coordinatesFromMapUrl(url){const text=decodeURIComponent(String(url||''));let m=text.match(/@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/)||text.match(/[?&](?:query|q|ll)=(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)/);return m?{lat:Number(m[1]),lng:Number(m[2])}:null;}
async function saveCompanyGeo(){
  if(session.role!=='manager'){toast('غير مصرح','error');return;}
  const sites=[];
  for(let i=1;i<=2;i++){
    const name=document.getElementById(`companySiteName${i}`).value.trim(),mapUrl=document.getElementById(`companyMapUrl${i}`).value.trim(),radius=Number(document.getElementById(`companyRadius${i}`).value)||200;
    if(!name&&!mapUrl)continue;
    let parsed;try{parsed=new URL(mapUrl);}catch(e){toast(`أدخل رابطًا صحيحًا للموقع ${i}`,'error');return;}
    const isGoogle=/google\.com$/.test(parsed.hostname)||/maps\.app\.goo\.gl$/.test(parsed.hostname)||/goo\.gl$/.test(parsed.hostname);const coords=coordinatesFromMapUrl(mapUrl);
    if(!isGoogle||!coords||coords.lat<-90||coords.lat>90||coords.lng<-180||coords.lng>180){toast(`رابط الموقع ${i} يجب أن يكون رابط Google Maps كاملًا يحتوي على الإحداثيات`,'error');return;}
    sites.push({company_id:session.company_id,name,map_url:mapUrl,latitude:coords.lat,longitude:coords.lng,radius,active:true});
  }
  const old=await supabaseClient.from('company_locations').select('id').eq('company_id',session.company_id).order('created_at',{ascending:true});if(old.error){toast('تعذر قراءة المواقع القديمة: '+old.error.message,'error');return;}
  const del=await supabaseClient.from('company_locations').delete().eq('company_id',session.company_id);if(del.error){toast('تعذر تحديث المواقع: '+del.error.message,'error');return;}
  if(sites.length){const ins=await supabaseClient.from('company_locations').insert(sites);if(ins.error){toast('تعذر حفظ المواقع: '+ins.error.message,'error');return;}}
  toast(sites.length?`تم حفظ ${sites.length} موقع/مواقع للحضور ✓`:'تم حذف مواقع الحضور');
}
// ==========================================================
// Notifications, dark mode & misc utilities
// ==========================================================
// ==========================================================
// Chart.js dashboards
// ==========================================================
// File & attendance detail helpers
// ==========================================================
function checkFileSize(input) {
  let f = input.files && input.files[0];
  if (!f) return;
  if (f.size > 2 * 1024 * 1024) {
    toast('حجم الملف أكبر من 2MB، اختر ملفًا أصغر', 'error');
    input.value = ''
  }
}

function showAttendanceDetails(employee, inTime, outTime, location) {
  openModal(`<div class="modal-head"><h3>تفاصيل الحضور</h3><button class="close" onclick="closeModal()">×</button></div><div class="modal-body"><div class="card" style="background:var(--bg);box-shadow:none"><div style="display:flex;justify-content:space-between;margin-bottom:12px"><span>الموظف</span><b>${esc(employee)}</b></div><div style="display:flex;justify-content:space-between;margin-bottom:12px"><span>وقت الدخول</span><b class="ltr">${inTime}</b></div><div style="display:flex;justify-content:space-between;margin-bottom:12px"><span>وقت الخروج</span><b class="ltr">${outTime}</b></div><div style="display:flex;justify-content:space-between"><span>الموقع</span><b>${esc(location)}</b></div></div></div><div class="modal-foot"><button class="ghost-btn" onclick="closeModal()">إغلاق</button></div>`)
}

function requestMissingPunch(employee) {
  openModal(`<div class="modal-head"><h3>طلب تصحيح بصمة</h3><button class="close" onclick="closeModal()">×</button></div><div class="modal-body"><p class="muted">طلب تصحيح حضور/انصراف للموظف <b>${esc(employee)}</b></p><div class="form-group"><label>سبب الطلب</label><textarea id="punch-reason" class="form-control" rows="3" placeholder="مثال: نسيت تسجيل الانصراف أمس"></textarea></div></div><div class="modal-foot"><button class="primary-btn" onclick="submitMissingPunch('${jsq(employee)}')"><i class="fa-solid fa-paper-plane"></i> إرسال الطلب</button><button class="ghost-btn" onclick="closeModal()">إلغاء</button></div>`)
}
async function submitMissingPunch(employee){let reason=document.getElementById('punch-reason').value.trim();if(!reason){toast('اكتب سبب الطلب','error');return}let {data:managers,error:managerError}=await supabaseClient.from('profiles').select('id').eq('company_id',session.company_id).eq('role','manager');if(managerError||!managers?.length){toast('تعذر العثور على مدير لإرسال الطلب','error');return}let {error}=await supabaseClient.from('notifications').insert(managers.map(m=>({user_id:m.id,title:'طلب تصحيح بصمة',message:`طلب تصحيح بصمة لـ ${employee}: ${reason}`})));if(error){toast('تعذر إرسال الطلب: '+error.message,'error');return}closeModal();toast('تم إرسال طلب التصحيح للمدير')}
// ==========================================================
// Password reset
// ==========================================================
// ==========================================================
// Boot
// ==========================================================
restoreAuth();
// PWA installation support (Chrome / Edge on HTTPS or localhost).
