/* Notifications: only today's notifications are kept (older ones are deleted by the database every 20 minutes). */
let _notifChannel = null, _notifPoll = null, _notifs = [], _notifTab = 'all', _notifTick = null;

function cairoMidnightISO() {
  const now = new Date();
  const offsetMin = Math.round((new Date(now.toLocaleString('en-US', { timeZone: TZ })) - new Date(now.toLocaleString('en-US', { timeZone: 'UTC' }))) / 60000);
  const [y, m, d] = cairoYMD(now).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 0, 0, 0) - offsetMin * 60000).toISOString();
}

const NOTIF_ICON = { attendance: 'fa-fingerprint', late: 'fa-clock', leaves: 'fa-umbrella-beach', approved: 'fa-circle-check', rejected: 'fa-circle-xmark', missions: 'fa-route', payroll: 'fa-wallet', system: 'fa-bell' };
function notifKind(n) {
  const title = n.title || '', p = n.target_page;
  if (p === 'attendance') return /تأخير|مبكر/.test(title) ? 'late' : 'attendance';
  if (p === 'leaves') return /رفض/.test(title) ? 'rejected' : /الموافقة/.test(title) ? 'approved' : 'leaves';
  if (p === 'missions') return 'missions';
  if (p === 'payroll') return 'payroll';
  return 'system';
}

async function loadNotifications() {
  if (!session) return;
  const { data: rows, error } = await supabaseClient.from('notifications').select('*')
    .gte('created_at', cairoMidnightISO()).order('created_at', { ascending: false }).limit(100);
  if (error) return;
  _notifs = rows || []; data.notifications = _notifs;
  refreshNotificationBadge();
  if (document.getElementById('notifDrawer').classList.contains('open')) renderNotifications();
}

function refreshNotificationBadge() {
  const n = _notifs.filter((x) => !x.read_at).length;
  const dot = document.getElementById('notifDot'); if (!dot) return;
  dot.textContent = n > 99 ? '99+' : n; dot.classList.toggle('hidden', n === 0);
}

function initNotifications() {
  teardownNotifications();
  loadNotifications();
  _notifChannel = supabaseClient.channel('notifications-' + session.id)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: 'user_id=eq.' + session.id }, (payload) => {
      const n = payload.new;
      if (_notifs.some((x) => x.id === n.id)) return;
      _notifs = [n, ..._notifs]; data.notifications = _notifs;
      refreshNotificationBadge();
      if (document.getElementById('notifDrawer').classList.contains('open')) renderNotifications();
      toast(n.title || 'إشعار جديد');
      if (typeof playNotificationSound === 'function') playNotificationSound();
      if (typeof showBrowserNotification === 'function') showBrowserNotification(n);
      if (n.target_page === 'leaves') refreshNavBadges();
    })
    .subscribe();
  _notifPoll = setInterval(loadNotifications, 90000);
  document.addEventListener('visibilitychange', _notifVisible);
  if (typeof requestBrowserNotifications === 'function') requestBrowserNotifications();
}
function _notifVisible() { if (!document.hidden && session) { loadNotifications(); refreshNavBadges(); } }
function teardownNotifications() {
  if (_notifChannel) { supabaseClient.removeChannel(_notifChannel); _notifChannel = null; }
  clearInterval(_notifPoll); clearInterval(_notifTick); _notifs = [];
  document.removeEventListener('visibilitychange', _notifVisible);
  refreshNotificationBadge();
}

function renderNotifications() {
  const el = document.getElementById('notifDrawer');
  const unread = _notifs.filter((n) => !n.read_at).length;
  const list = _notifTab === 'unread' ? _notifs.filter((n) => !n.read_at) : _notifs;
  el.innerHTML = `
    <div class="drawer-head"><h3><i class="fa-regular fa-bell"></i> الإشعارات ${unread ? `<span class="badge danger">${unread} جديد</span>` : ''}</h3><button class="icon-btn" onclick="closeNotifications()" aria-label="إغلاق"><i class="fa-solid fa-xmark"></i></button></div>
    <div class="drawer-tools">
      <div class="tabs"><button class="tab ${_notifTab === 'all' ? 'active' : ''}" onclick="setNotifTab('all')">اليوم <span class="n">${_notifs.length}</span></button><button class="tab ${_notifTab === 'unread' ? 'active' : ''}" onclick="setNotifTab('unread')">غير المقروء <span class="n">${unread}</span></button></div>
      <div style="display:flex;gap:6px">${unread ? '<button class="action-btn ok" title="تحديد الكل كمقروء" onclick="markAllNotificationsRead()"><i class="fa-solid fa-check-double"></i></button>' : ''}${_notifs.length ? '<button class="action-btn danger" title="مسح الكل" onclick="clearNotifications()"><i class="fa-regular fa-trash-can"></i></button>' : ''}</div>
    </div>
    <div class="drawer-list">
      ${list.length ? `<div class="notif-group">اليوم — ${esc(fmtDateAr(cairoYMD(), { weekday: 'long', day: 'numeric', month: 'long' }))}</div>` + list.map((n, i) => `
        <div class="notif-item ${n.read_at ? '' : 'unread'}" style="animation-delay:${Math.min(i, 12) * 35}ms" onclick="openNotification('${n.id}')">
          <div class="notif-ico ${notifKind(n)}"><i class="fa-solid ${NOTIF_ICON[notifKind(n)]}"></i></div>
          <div class="notif-body"><b>${esc(n.title || 'إشعار')}</b><p>${esc(n.message || '')}</p><time>${esc(timeAgo(n.created_at))}</time></div>
        </div>`).join('') : emptyBlock('fa-bell-slash', _notifTab === 'unread' ? 'كل الإشعارات مقروءة' : 'لا توجد إشعارات اليوم', 'الإشعارات تظهر هنا يوم صدورها فقط ثم تُحذف تلقائيًا.')}
    </div>`;
}

function showNotifications() {
  renderNotifications();
  document.getElementById('notifDrawer').classList.add('open');
  document.getElementById('drawerBackdrop').classList.add('open');
  clearInterval(_notifTick); _notifTick = setInterval(() => { if (document.getElementById('notifDrawer').classList.contains('open')) renderNotifications(); }, 60000);
  loadNotifications();
}
function closeNotifications() {
  document.getElementById('notifDrawer').classList.remove('open');
  document.getElementById('drawerBackdrop').classList.remove('open');
  clearInterval(_notifTick);
}
function setNotifTab(t_) { _notifTab = t_; renderNotifications(); }

async function markNotificationRead(id) {
  const n = _notifs.find((x) => x.id === id); if (!n || n.read_at) return;
  n.read_at = new Date().toISOString(); refreshNotificationBadge();
  await supabaseClient.from('notifications').update({ read_at: n.read_at }).eq('id', id);
}
async function markAllNotificationsRead() {
  const ids = _notifs.filter((n) => !n.read_at).map((n) => n.id); if (!ids.length) return;
  const now = new Date().toISOString(); _notifs.forEach((n) => { if (!n.read_at) n.read_at = now; });
  refreshNotificationBadge(); renderNotifications();
  await supabaseClient.from('notifications').update({ read_at: now }).in('id', ids);
}
async function clearNotifications() {
  if (!_notifs.length) return;
  const ids = _notifs.map((n) => n.id); _notifs = []; data.notifications = [];
  refreshNotificationBadge(); renderNotifications();
  await supabaseClient.from('notifications').delete().in('id', ids);
}
async function openNotification(id) {
  const n = _notifs.find((x) => x.id === id); if (!n) return;
  markNotificationRead(id);
  closeNotifications();
  const page = n.target_page && PAGE_TITLES[n.target_page] ? n.target_page : null;
  if (page) openPage(page);
}
