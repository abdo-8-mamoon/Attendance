/* Role-scoped selected-day calendar. The database RPC is the authority for visibility. */
const DAY_STATUS_LABEL = { present:'حاضر', late:'متأخر', absent:'غائب', leave:'إجازة', off:'عطلة', mission:'مأمورية', upcoming:'قادم' };
function dayCalendarCard() {
  return `<section class="card day-calendar" id="dayCalendar"><div class="card-head"><div><h3><i class="fa-solid fa-calendar-days" style="color:var(--brand-2)"></i> تقويم الحضور والأحداث</h3><p class="muted" style="margin:4px 0 0">اختر يومًا لعرض ما سُجّل فيه</p></div><div class="head-actions"><button class="ghost-btn sm" onclick="moveCalendarMonth(-1)" aria-label="الشهر السابق"><i class="fa-solid fa-chevron-right"></i></button><input id="calendarMonth" type="month" class="form-control ltr" onchange="calendarMonthChanged(this.value)"><button class="ghost-btn sm" onclick="moveCalendarMonth(1)" aria-label="الشهر التالي"><i class="fa-solid fa-chevron-left"></i></button></div></div><div id="calendarGrid" class="calendar-grid"></div><div class="calendar-day-detail" id="calendarDayDetail"><div class="skeleton" style="height:84px"></div></div></section>`;
}
let calendarSelectedDay='';
function calendarMonthChanged(v){if(!v)return;const day=calendarSelectedDay.slice(-2);calendarSelectedDay=`${v}-${day||'01'}`;const max=new Date(Number(v.slice(0,4)),Number(v.slice(5,7)),0).getDate();calendarSelectedDay=`${v}-${String(Math.min(Number(day||1),max)).padStart(2,'0')}`;renderDayCalendar();loadCalendarDay();}
function moveCalendarMonth(offset){const input=document.getElementById('calendarMonth');if(!input)return;const [y,m]=input.value.split('-').map(Number),d=new Date(y,m-1+offset,1);calendarMonthChanged(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`);}
function selectCalendarDay(day){calendarSelectedDay=day;renderDayCalendar();loadCalendarDay();}
function renderDayCalendar(){
  const grid=document.getElementById('calendarGrid'),month=document.getElementById('calendarMonth');if(!grid||!month)return;
  const [y,m]=month.value.split('-').map(Number),first=new Date(y,m-1,1),last=new Date(y,m,0).getDate(),today=cairoYMD();
  const heads=['أحد','إثنين','ثلاثاء','أربعاء','خميس','جمعة','سبت'].map(x=>`<div class="cal-head">${x}</div>`).join('');
  const cells=Array.from({length:first.getDay()},()=>'<div class="cal-cell muted"></div>');
  for(let d=1;d<=last;d++){const key=`${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;cells.push(`<button type="button" class="cal-cell ${key===today?'today':''} ${key===calendarSelectedDay?'selected':''}" aria-label="${key}" onclick="selectCalendarDay('${key}')">${d}</button>`);}
  grid.innerHTML=heads+cells.join('');
}
async function mountDayCalendar(role){
  const month=document.getElementById('calendarMonth');if(!month)return;
  const today=cairoYMD();calendarSelectedDay=today;month.value=today.slice(0,7);renderDayCalendar();
  window.__calendarRole=role;await loadCalendarDay();
}
function safeCalendarDate(s){return /^\d{4}-\d{2}-\d{2}$/.test(s||'')?s:'';}
async function loadCalendarDay(){
  const box=document.getElementById('calendarDayDetail'),day=safeCalendarDate(calendarSelectedDay);if(!box||!day)return;
  box.innerHTML='<div class="skeleton" style="height:72px"></div>';
  const manager=window.__calendarRole==='manager';
  const result=await supabaseClient.rpc(manager?'day_overview':'my_day_overview',{p_day:day});
  if(!document.getElementById('calendarDayDetail'))return;
  if(result.error){box.innerHTML=emptyBlock('fa-triangle-exclamation','تعذر تحميل اليوم',esc(result.error.message));return;}
  const rows=Array.isArray(result.data)?result.data:result.data?[result.data]:[];
  const dateLabel=fmtDateAr(day,{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  if(!manager){const x=rows[0];if(!x){box.innerHTML=emptyBlock('fa-calendar-xmark','لا توجد بيانات لهذا اليوم');return;}
    const missions=Array.isArray(x.missions)?x.missions:[];box.innerHTML=`<div class="calendar-detail-head"><b>${esc(dateLabel)}</b><span class="badge ${x.status==='present'?'success':x.status==='late'?'warning':x.status==='absent'?'danger':'info'}">${esc(DAY_STATUS_LABEL[x.status]||x.status||'—')}</span></div><div class="calendar-facts"><span>الحضور <b>${x.first_in?esc(fmtTimeAr(x.first_in)):'—'}</b></span><span>الانصراف <b>${x.last_out?esc(fmtTimeAr(x.last_out)):'—'}</b></span><span>ساعات العمل <b>${x.work_hours==null?'—':fmtNum(x.work_hours)+' س'}</b></span><span>التأخير <b>${x.late_minutes==null?'—':fmtNum(x.late_minutes)+' دقيقة'}</b></span><span>الموقع عند الحضور <b>${x.check_in_gps?'تم التحقق':'غير متاح'}</b></span><span>الموقع عند الانصراف <b>${x.check_out_gps?'تم التحقق':'غير متاح'}</b></span><span>الإجازة <b>${esc(x.leave_type?leaveTypeLabel(x.leave_type):'—')}${x.leave_status?' ('+esc(x.leave_status)+')':''}</b></span></div>${missions.length?`<div class="calendar-missions"><b>المأموريات</b>${missions.map(m=>`<div>${esc(m.title)}${m.destination?' — '+esc(m.destination):''} <span class="badge info">${esc(({scheduled:'مجدولة',in_progress:'قيد التنفيذ',pending_approval:'بانتظار الاعتماد',completed:'مكتملة',cancelled:'ملغاة'}[m.status]||m.status||'—'))}</span></div>`).join('')}</div>`:''}`;return;}
  box.innerHTML=`<div class="calendar-detail-head"><b>${esc(dateLabel)}</b><span>${fmtNum(rows.length)} موظفًا</span></div>${rows.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>الموظف</th><th>الحالة</th><th>الحضور</th><th>الانصراف</th><th>الساعات</th><th>التأخير</th><th>الإجازة / المأمورية</th></tr></thead><tbody>${rows.map(x=>`<tr><td>${esc(x.full_name||'—')}<small class="muted">${x.department?' · '+esc(x.department):''}</small></td><td><span class="badge ${x.status==='present'?'success':x.status==='late'?'warning':x.status==='absent'?'danger':'info'}">${esc(DAY_STATUS_LABEL[x.status]||x.status||'—')}</span></td><td>${x.first_in?esc(fmtTimeAr(x.first_in)):'—'}</td><td>${x.last_out?esc(fmtTimeAr(x.last_out)):'—'}</td><td>${x.work_hours==null?'—':fmtNum(x.work_hours)+' س'}</td><td>${x.late_minutes?fmtNum(x.late_minutes)+' د':'—'}</td><td>${esc(x.leave_type?leaveTypeLabel(x.leave_type):(x.mission_title||'—'))}</td></tr>`).join('')}</tbody></table></div>`:emptyBlock('fa-users-slash','لا توجد بيانات لهذا اليوم')}`;
}
