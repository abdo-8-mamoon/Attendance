/* Milo — the Milestones HR assistant (chat UI). The "milo" Edge Function is the authority for data access and actions. */
(() => {
  const endpoint = () => `${SUPABASE_URL}/functions/v1/milo`;
  const LS_LANG = 'milo_lang';
  const MAX_RECORD_SECONDS = 90;
  let lang = null;            // 'ar' | 'en' — chosen once, remembered
  let history = [];           // [{role, content, proposal?}]
  let sending = false, opened = false, loaded = false, actionSerial = 0;
  const proposals = new Map();
  const voice = { recorder: null, stream: null, chunks: [], timer: null, seconds: 0, busy: false, browserOnly: false, recognition: null, cancelled: false };

  const T = {
    ar: {
      dir: 'rtl', role_manager: 'مساعد المدير', role_employee: 'مساعدك الشخصي', trust: 'إجابات من بيانات النظام وبصلاحيات حسابك', placeholder: 'اكتب رسالتك لـ Milo…',
      send: 'إرسال', mic: 'كلّم Milo بصوتك', stop: 'دوس للإرسال', cancel: 'إلغاء التسجيل', newChat: 'محادثة جديدة', close: 'إغلاق', switchLang: 'English',
      footnote: 'Milo مش هينفّذ أي تغيير غير بعد ما تأكّد بنفسك', thinking: 'Milo بيفكر…', recording: 'بسمعك…', transcribing: 'بحوّل كلامك لنص…',
      welcome_m: (n) => `أهلًا ${n}، أنا Milo`, welcome_e: (n) => `أهلًا ${n}، أنا Milo`,
      welcome_desc_m: 'اسألني عن أي حاجة في الشركة: الحضور، الإجازات، المرتبات والخصومات، المأموريات، أو اطلب مني أنفّذ إجراء.',
      welcome_desc_e: 'اسألني عن حضورك، إجازاتك ورصيدك، مرتبك وخصوماتك، أو قدّم طلب إجازة — كتابة أو بصوتك.',
      sugg_m: ['مين اتأخر النهارده؟', 'إيه طلبات الإجازة المعلّقة؟', 'ملخص المرتبات الشهر ده', 'مين في مأمورية دلوقتي؟'],
      sugg_e: ['اتأخرت كام مرة الشهر ده؟', 'رصيد إجازاتي كام؟', 'ليه اتخصم من مرتبي؟', 'عاوز أطلب إجازة'],
      launch: (n) => `أهلًا يا ${n}! أنا Milo، اسألني أي حاجة.`, ready: 'جاهز', pickTitle: 'تحب نتكلم بأنهي لغة؟', pickSub: 'Which language do you prefer?',
      confirmDone: 'تم التنفيذ بنجاح.', cancelled: 'اتلغى، ومفيش أي حاجة اتغيرت.', saving: 'جارٍ التنفيذ…', confirm: 'تأكيد', confirmDanger: 'تأكيد الحذف', cancelBtn: 'إلغاء',
      noMic: 'المتصفح ده مش بيدعم التسجيل الصوتي. جرّب Chrome أو Safari حديث.', micDenied: 'لازم تسمح باستخدام المايك من إعدادات المتصفح.', tooShort: 'التسجيل قصير، اتكلم شوية أطول.',
      voiceFallback: 'التحويل الصوتي مش متاح دلوقتي، هستخدم التعرّف من المتصفح. دوس على المايك تاني.', netError: 'فيه مشكلة في الاتصال، جرّب تاني.', sessionEnded: 'سجّل الدخول تاني.',
      review: 'مراجعة', from: 'من', to: 'إلى', reason: 'السبب', period: 'الفترة', days: 'أيام العمل', employee: 'الموظف', rejectReason: 'سبب الرفض (اختياري)',
      leaveTitle: 'طلب إجازة', leaveEdit: 'تعديل طلب إجازة', leaveCancel: 'إلغاء طلب إجازة', punchTitle: 'طلب تصحيح بصمة', decisionTitle: 'قرار طلب إجازة',
      approve: 'موافقة', reject: 'رفض', danger: 'الإجراء ده نهائي ومينفعش يترجع.',
    },
    en: {
      dir: 'ltr', role_manager: 'Manager assistant', role_employee: 'Your personal assistant', trust: 'Answers from live system data, within your permissions', placeholder: 'Message Milo…',
      send: 'Send', mic: 'Talk to Milo', stop: 'Tap to send', cancel: 'Cancel recording', newChat: 'New chat', close: 'Close', switchLang: 'العربية',
      footnote: 'Milo never changes anything until you confirm it', thinking: 'Milo is thinking…', recording: 'Listening…', transcribing: 'Turning your voice into text…',
      welcome_m: (n) => `Hi ${n}, I'm Milo`, welcome_e: (n) => `Hi ${n}, I'm Milo`,
      welcome_desc_m: 'Ask me anything about the company: attendance, leave, payroll and deductions, missions — or ask me to take an action.',
      welcome_desc_e: 'Ask about your attendance, leave balance, salary and deductions, or request leave — by text or voice.',
      sugg_m: ['Who was late today?', 'Pending leave requests?', 'Payroll summary this month', 'Who is on a mission now?'],
      sugg_e: ['How many times was I late this month?', "What's my leave balance?", 'Why was my salary deducted?', 'I want to request leave'],
      launch: (n) => `Hi ${n}! I'm Milo — ask me anything.`, ready: 'Online', pickTitle: 'Which language do you prefer?', pickSub: 'تحب نتكلم بأنهي لغة؟',
      confirmDone: 'Done.', cancelled: 'Cancelled — nothing was changed.', saving: 'Working…', confirm: 'Confirm', confirmDanger: 'Confirm delete', cancelBtn: 'Cancel',
      noMic: "This browser can't record audio. Try a recent Chrome or Safari.", micDenied: 'Please allow microphone access in your browser settings.', tooShort: 'Too short — please speak a little longer.',
      voiceFallback: "Voice transcription isn't available right now; switching to the browser's recognizer. Tap the mic again.", netError: 'Connection problem, please try again.', sessionEnded: 'Please sign in again.',
      review: 'Review', from: 'From', to: 'To', reason: 'Reason', period: 'Period', days: 'Working days', employee: 'Employee', rejectReason: 'Rejection reason (optional)',
      leaveTitle: 'Leave request', leaveEdit: 'Edit leave request', leaveCancel: 'Cancel leave request', punchTitle: 'Punch correction request', decisionTitle: 'Leave decision',
      approve: 'Approve', reject: 'Reject', danger: 'This action is permanent and cannot be undone.',
    },
  };
  const tr = (k) => T[lang || 'ar'][k];

  const ACTION_LABELS = {
    ar: { employee_create: 'إضافة موظف', employee_update: 'تعديل بيانات موظف', employee_reset_password: 'إعادة تعيين كلمة المرور', employee_delete: 'حذف موظف نهائيًا', payroll_upsert: 'حفظ كشف راتب', absence_decision: 'قرار خصم غياب', attendance_fix: 'تسجيل / تعديل حضور', mission_save: 'حفظ مأمورية', mission_approve: 'اعتماد مأمورية', mission_delete: 'حذف مأمورية', task_create: 'إسناد مهمة', notify_employees: 'إرسال إشعار', knowledge_save: 'حفظ في ذاكرة Milo' },
    en: { employee_create: 'Add employee', employee_update: 'Update employee', employee_reset_password: 'Reset password', employee_delete: 'Delete employee permanently', payroll_upsert: 'Save payroll', absence_decision: 'Absence deduction', attendance_fix: 'Record / fix attendance', mission_save: 'Save mission', mission_approve: 'Approve mission', mission_delete: 'Delete mission', task_create: 'Assign task', notify_employees: 'Send notification', knowledge_save: "Save to Milo's memory" },
  };
  const FIELD_LABELS = {
    ar: { employee_name: 'الموظف', employee_code: 'الكود', mission_title: 'المأمورية', full_name: 'الاسم', email: 'البريد', phone: 'الهاتف', department: 'القسم', job_title: 'المسمى', salary: 'الراتب', leave_balance_days: 'رصيد الإجازة', join_date: 'تاريخ الانضمام', can_create_missions: 'صلاحية المأموريات', month: 'الشهر', allowances: 'البدلات', overtime_hours: 'ساعات إضافي', deductions: 'خصم إداري', deductions_reason: 'سبب الخصم', payroll_status: 'الحالة', absence_date: 'يوم الغياب', deduction_days: 'أيام الخصم', manager_note: 'ملاحظة', date: 'اليوم', check_in_time: 'الحضور', check_out_time: 'الانصراف', title: 'العنوان', destination: 'الوجهة', purpose: 'الغرض', start_date: 'من', end_date: 'إلى', transportation: 'الانتقال', expenses: 'المصروفات', mission_status: 'الحالة', description: 'الوصف', priority: 'الأولوية', due_date: 'الاستحقاق', message_title: 'عنوان الإشعار', message_body: 'نص الإشعار', knowledge_title: 'العنوان', knowledge_content: 'المعلومة', knowledge_audience: 'متاحة لـ' },
    en: { employee_name: 'Employee', employee_code: 'Code', mission_title: 'Mission', full_name: 'Name', email: 'Email', phone: 'Phone', department: 'Department', job_title: 'Job title', salary: 'Salary', leave_balance_days: 'Leave balance', join_date: 'Join date', can_create_missions: 'Mission permission', month: 'Month', allowances: 'Allowances', overtime_hours: 'Overtime hours', deductions: 'Admin deduction', deductions_reason: 'Deduction reason', payroll_status: 'Status', absence_date: 'Absence day', deduction_days: 'Deduction days', manager_note: 'Note', date: 'Date', check_in_time: 'Check-in', check_out_time: 'Check-out', title: 'Title', destination: 'Destination', purpose: 'Purpose', start_date: 'From', end_date: 'To', transportation: 'Transport', expenses: 'Expenses', mission_status: 'Status', description: 'Description', priority: 'Priority', due_date: 'Due', message_title: 'Title', message_body: 'Message', knowledge_title: 'Title', knowledge_content: 'Content', knowledge_audience: 'Visible to' },
  };
  const HIDDEN_FIELDS = new Set(['type', 'action', 'employee_id', 'mission_id', 'leave_id', 'request_id']);

  const root = () => document.getElementById('attendanceAssistantRoot');
  const isReady = () => !!session && ['manager', 'employee'].includes(session.role);
  const isManager = () => session?.role === 'manager';
  const firstName = () => String(session?.name || '').trim().split(/\s+/)[0] || (lang === 'en' ? 'there' : 'صديقي');
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const storedLang = () => { try { const v = localStorage.getItem(LS_LANG); return v === 'en' || v === 'ar' ? v : null; } catch { return null; } };

  /** Safe mini-markdown: **bold**, bullets (•, -, *), numbered lines, line breaks. */
  function rich(text) {
    const lines = esc(text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').split(/\n/);
    let html = '', list = null;
    for (const raw of lines) {
      const line = raw.trim();
      const bullet = line.match(/^(?:[•\-*]|\d+[.)])\s+(.*)$/);
      if (bullet) { if (!list) { html += '<ul class="milo-list">'; list = true; } html += `<li>${bullet[1]}</li>`; continue; }
      if (list) { html += '</ul>'; list = null; }
      html += line ? `<p>${line}</p>` : '';
    }
    if (list) html += '</ul>';
    return html || '<p></p>';
  }

  async function api(body) {
    const auth = await supabaseClient.auth.getSession();
    const token = auth.data?.session?.access_token;
    if (!token) throw new Error(tr('sessionEnded'));
    let res;
    try {
      res = await fetch(endpoint(), { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, apikey: SUPABASE_PUBLISHABLE_KEY }, body: JSON.stringify({ lang, ...body }) });
    } catch { throw new Error(tr('netError')); }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) { const err = new Error(json.error || tr('netError')); err.status = res.status; throw err; }
    return json;
  }

  function botImage(pose = 'mascot') {
    const wave = pose === 'wave';
    return `<img class="assistant-bot-image${wave ? ' assistant-bot-wave-image' : ''}" src="${wave ? 'assets/assistant-bot-wave-laughing-512.png' : 'assets/assistant-bot-mascot.png'}" alt="" aria-hidden="true" draggable="false" decoding="async">`;
  }

  function createWidget() {
    const el = root();
    if (!el || !isReady()) return;
    el.classList.remove('hidden');
    const L = lang || storedLang() || 'ar';
    const S = T[L];
    el.innerHTML = `
      <section class="assistant-panel" id="assistantPanel" dir="${S.dir}" lang="${L}" aria-label="Milo" aria-hidden="true">
        <header class="assistant-head">
          <div class="assistant-brand"><span class="assistant-mark assistant-mark-bot">${botImage()}</span><div><b>Milo</b><small>${isManager() ? S.role_manager : S.role_employee} • Milestones HR</small></div></div>
          <div class="assistant-head-actions">
            <button type="button" class="assistant-head-btn milo-lang-btn" id="miloLang" title="${S.switchLang}" aria-label="${S.switchLang}">${L === 'ar' ? 'EN' : 'ع'}</button>
            <button type="button" class="assistant-head-btn" id="assistantNew" title="${S.newChat}" aria-label="${S.newChat}"><i class="fa-solid fa-pen-to-square"></i></button>
            <button type="button" class="assistant-head-btn" id="assistantClose" title="${S.close}" aria-label="${S.close}"><i class="fa-solid fa-minus"></i></button>
          </div>
        </header>
        <div class="assistant-trust"><i class="fa-solid fa-shield-halved"></i><span>${S.trust}</span><span class="assistant-live-dot"></span></div>
        <div class="assistant-messages" id="assistantMessages" role="log" aria-live="polite"></div>
        <div class="assistant-suggestions" id="assistantSuggestions"></div>
        <div class="milo-voice-bar hidden" id="miloVoiceBar"><span class="milo-rec-dot"></span><span id="miloVoiceText">${S.recording}</span><b id="miloVoiceTime">0:00</b><button type="button" id="miloVoiceCancel" class="milo-voice-cancel" aria-label="${S.cancel}" title="${S.cancel}"><i class="fa-solid fa-xmark"></i></button></div>
        <form class="assistant-composer" id="assistantForm">
          <button type="button" class="milo-mic" id="miloMic" aria-label="${S.mic}" title="${S.mic}"><i class="fa-solid fa-microphone"></i></button>
          <textarea id="assistantInput" rows="1" maxlength="2000" placeholder="${S.placeholder}" aria-label="${S.placeholder}" dir="auto"></textarea>
          <button type="submit" id="assistantSend" aria-label="${S.send}" title="${S.send}"><i class="fa-solid fa-arrow-up"></i></button>
        </form>
        <div class="assistant-footnote">${S.footnote}</div>
      </section>
      <button type="button" class="assistant-launch" id="assistantLaunch" aria-label="Milo" title="Milo" aria-expanded="false">
        <span class="assistant-launch-greeting" id="assistantLaunchGreeting" dir="${S.dir}"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i><span>${esc(S.launch(firstName()))}</span></span>
        <span class="assistant-mascot-motion">${botImage('wave')}</span>
      </button>`;

    const greeting = el.querySelector('#assistantLaunchGreeting');
    const greetingTimer = window.setTimeout(() => greeting?.classList.add('is-hidden'), 12000);
    el.querySelector('#assistantLaunch').addEventListener('click', () => { window.clearTimeout(greetingTimer); greeting?.classList.add('is-hidden'); togglePanel(); });
    el.querySelector('#assistantClose').addEventListener('click', togglePanel);
    el.querySelector('#assistantNew').addEventListener('click', newConversation);
    el.querySelector('#miloLang').addEventListener('click', () => setLanguage(lang === 'en' ? 'ar' : 'en'));
    el.querySelector('#assistantForm').addEventListener('submit', onSubmit);
    el.querySelector('#miloMic').addEventListener('click', toggleVoice);
    el.querySelector('#miloVoiceCancel').addEventListener('click', cancelVoice);
    const input = el.querySelector('#assistantInput');
    input.addEventListener('keydown', onKeyDown);
    input.addEventListener('input', () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 120) + 'px'; });
    renderAll();
    if (opened) setPanel(true);
  }

  function renderAll() {
    renderMessages();
    renderSuggestions();
    const locked = !lang;
    ['assistantInput', 'assistantSend', 'miloMic'].forEach((id) => { const n = $(id); if (n) n.disabled = locked; });
  }

  function setPanel(value) {
    opened = !!value;
    const panel = $('assistantPanel'), launch = $('assistantLaunch');
    if (!panel || !launch) return;
    panel.classList.toggle('open', opened);
    panel.setAttribute('aria-hidden', opened ? 'false' : 'true');
    launch.classList.toggle('active', opened);
    launch.setAttribute('aria-expanded', opened ? 'true' : 'false');
    if (opened) { loadOnce(); setTimeout(() => $('assistantInput')?.focus(), 120); }
    else if (voice.recorder || voice.recognition) cancelVoice();
  }
  function togglePanel() { setPanel(!opened); }

  async function loadOnce() {
    if (loaded) return;
    loaded = true;
    try {
      const res = await api({ mode: 'init', lang: lang || storedLang() || undefined });
      const serverLang = res.language === 'en' || res.language === 'ar' ? res.language : null;
      const chosen = serverLang || storedLang();
      if (Array.isArray(res.messages)) history = res.messages.map((m) => ({ role: m.role, content: m.content }));
      if (chosen && chosen !== lang) { lang = chosen; try { localStorage.setItem(LS_LANG, chosen); } catch {} if (!serverLang) api({ mode: 'language', lang: chosen }).catch(() => {}); createWidget(); return; }
      renderAll();
    } catch (e) {
      loaded = false;
      lang = lang || storedLang();
      renderAll();
    }
  }

  async function setLanguage(next) {
    if (next !== 'ar' && next !== 'en') return;
    lang = next;
    try { localStorage.setItem(LS_LANG, next); } catch {}
    createWidget();
    setPanel(true);
    api({ mode: 'language', lang: next }).catch(() => {});
  }

  async function newConversation() {
    if (sending) return;
    history = [];
    proposals.clear();
    renderAll();
    $('assistantInput')?.focus();
    api({ mode: 'reset' }).catch(() => {});
  }

  function renderSuggestions() {
    const box = $('assistantSuggestions');
    if (!box) return;
    if (!lang || history.length) { box.classList.add('hidden'); box.replaceChildren(); return; }
    box.classList.remove('hidden');
    box.innerHTML = tr(isManager() ? 'sugg_m' : 'sugg_e').map((s) => `<button type="button" class="assistant-suggestion">${esc(s)}</button>`).join('');
    box.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => sendMessage(b.textContent.trim())));
  }

  function renderMessages() {
    const box = $('assistantMessages');
    if (!box) return;
    box.replaceChildren();
    if (!lang) {
      const pick = document.createElement('div');
      pick.className = 'assistant-welcome milo-lang-pick';
      pick.innerHTML = `<span class="assistant-welcome-mark"><i class="fa-solid fa-language"></i></span><b dir="rtl">تحب نتكلم بأنهي لغة؟</b><p dir="ltr">Which language do you prefer?</p>
        <div class="milo-lang-options"><button type="button" data-lang="ar"><span>ع</span>العربية</button><button type="button" data-lang="en"><span>En</span>English</button></div>`;
      pick.querySelectorAll('[data-lang]').forEach((b) => b.addEventListener('click', () => setLanguage(b.dataset.lang)));
      box.appendChild(pick);
      return;
    }
    if (!history.length) {
      const w = document.createElement('div');
      w.className = 'assistant-welcome';
      w.innerHTML = `<span class="assistant-welcome-kicker"><span class="assistant-welcome-dot" aria-hidden="true"></span>${esc(tr('ready'))}</span>
        <span class="assistant-welcome-mark milo-welcome-bot">${botImage()}</span>
        <b>${esc(tr(isManager() ? 'welcome_m' : 'welcome_e')(firstName()))}</b>
        <p>${esc(tr(isManager() ? 'welcome_desc_m' : 'welcome_desc_e'))}</p>`;
      box.appendChild(w);
      return;
    }
    history.forEach((m) => addMessage(m.role, m.content, m.proposal || null, false));
    box.scrollTop = box.scrollHeight;
  }

  function addMessage(role, text, proposal = null, scroll = true) {
    const box = $('assistantMessages');
    if (!box) return;
    box.querySelector('.assistant-welcome')?.remove();
    const row = document.createElement('div');
    row.className = `assistant-message ${role === 'user' ? 'from-user' : 'from-assistant'}`;
    const avatar = document.createElement('span');
    avatar.className = 'assistant-msg-avatar';
    avatar.innerHTML = role === 'user' ? '<i class="fa-solid fa-user"></i>' : '<img src="assets/assistant-bot-mascot.png" alt="" draggable="false">';
    if (role !== 'user') avatar.classList.add('milo-avatar');
    const wrap = document.createElement('div');
    wrap.className = 'assistant-bubble-wrap';
    const bubble = document.createElement('div');
    bubble.className = 'assistant-bubble';
    bubble.setAttribute('dir', 'auto');
    if (role === 'user') bubble.textContent = text; else bubble.innerHTML = rich(text);
    wrap.appendChild(bubble);
    if (proposal) wrap.appendChild(createProposalCard(proposal));
    row.append(avatar, wrap);
    box.appendChild(row);
    if (scroll) box.scrollTop = box.scrollHeight;
  }

  // ---------------- confirmation cards ----------------
  function fieldValue(key, value) {
    if (key === 'knowledge_audience') return value === 'all_staff' ? (lang === 'en' ? 'All employees' : 'كل الموظفين') : (lang === 'en' ? 'Managers only' : 'المديرين فقط');
    if (typeof value === 'boolean') return value ? (lang === 'en' ? 'Yes' : 'نعم') : (lang === 'en' ? 'No' : 'لا');
    return String(value);
  }
  function detailsHtml(obj, keys) {
    const labels = FIELD_LABELS[lang || 'ar'];
    return keys.filter((k) => obj[k] !== undefined && obj[k] !== null && obj[k] !== '' && !HIDDEN_FIELDS.has(k))
      .map((k) => `<div><small>${esc(labels[k] || k)}</small><b dir="auto">${esc(fieldValue(k, obj[k]))}</b></div>`).join('');
  }
  function dateFields(p) {
    return `<div class="assistant-action-fields">
      <label>${esc(tr('from'))}<input type="date" data-field="start_date" value="${esc(p.start_date)}"></label>
      <label>${esc(tr('to'))}<input type="date" data-field="end_date" value="${esc(p.end_date)}"></label>
      <label class="assistant-action-full">${esc(tr('reason'))}<textarea maxlength="400" data-field="reason">${esc(p.reason || '')}</textarea></label></div>`;
  }

  function createProposalCard(p) {
    const card = document.createElement('div');
    card.className = 'assistant-action-card';
    const id = `milo-action-${++actionSerial}`;
    proposals.set(id, structuredClone(p));
    let icon = 'fa-shield-halved', title = tr('review'), body = '', danger = false;
    if (p.type === 'manager_action') {
      title = `${tr('review')}: ${ACTION_LABELS[lang || 'ar'][p.action] || p.action}`;
      danger = p.action === 'employee_delete' || p.action === 'mission_delete';
      icon = danger ? 'fa-triangle-exclamation' : 'fa-shield-halved';
      const order = ['employee_name', 'employee_code', 'mission_title', ...Object.keys(p).filter((k) => !['employee_name', 'employee_code', 'mission_title'].includes(k))];
      body = `<div class="assistant-action-details">${detailsHtml(p, order)}</div>`;
    } else if (p.type === 'submit_leave') {
      icon = 'fa-umbrella-beach'; title = tr('leaveTitle'); body = dateFields(p);
    } else if (p.type === 'employee_leave_change') {
      danger = p.operation === 'delete';
      icon = danger ? 'fa-trash' : 'fa-pen'; title = danger ? tr('leaveCancel') : tr('leaveEdit');
      body = danger ? `<div class="assistant-action-details"><div><small>${esc(tr('period'))}</small><b dir="ltr">${esc(p.start_date)} — ${esc(p.end_date)}</b></div></div>` : dateFields(p);
    } else if (p.type === 'punch_correction') {
      icon = 'fa-fingerprint'; title = tr('punchTitle');
      body = `<div class="assistant-action-details">${detailsHtml(p, ['date', 'check_in_time', 'check_out_time'])}<div><small>${esc(tr('reason'))}</small><b dir="auto">${esc(p.reason)}</b></div></div>`;
    } else if (p.type === 'leave_decision') {
      const ok = p.decision === 'approved';
      icon = ok ? 'fa-circle-check' : 'fa-circle-xmark'; title = `${tr('decisionTitle')}: ${ok ? tr('approve') : tr('reject')}`;
      body = `<div class="assistant-action-details"><div><small>${esc(tr('employee'))}</small><b>${esc(p.employee_name || '—')}${p.employee_code ? ` (${esc(p.employee_code)})` : ''}</b></div><div><small>${esc(tr('period'))}</small><b dir="ltr">${esc(p.start_date)} — ${esc(p.end_date)}</b></div><div><small>${esc(tr('days'))}</small><b>${esc(p.days ?? '—')}</b></div>${p.reason ? `<div><small>${esc(tr('reason'))}</small><b dir="auto">${esc(p.reason)}</b></div>` : ''}</div>
        ${ok ? '' : `<label class="assistant-action-full assistant-reason-label">${esc(tr('rejectReason'))}<textarea maxlength="240" data-field="rejection_reason">${esc(p.rejection_reason || '')}</textarea></label>`}`;
      danger = !ok;
    }
    card.innerHTML = `<div class="assistant-action-title"><i class="fa-solid ${icon}"></i><b>${esc(title)}</b></div>${body}
      <p class="assistant-action-note">${danger ? esc(tr('danger')) : esc(tr('footnote'))}</p>
      <div class="assistant-action-buttons"><button type="button" class="assistant-confirm ${danger ? 'is-danger' : ''}" data-confirm>${esc(danger && p.type !== 'leave_decision' ? tr('confirmDanger') : tr('confirm'))}</button><button type="button" class="assistant-cancel" data-cancel>${esc(tr('cancelBtn'))}</button></div>`;
    card.querySelector('[data-confirm]').addEventListener('click', () => confirmProposal(id, card));
    card.querySelector('[data-cancel]').addEventListener('click', () => cancelProposal(id, card));
    return card;
  }

  function lockCard(card, note) {
    card.querySelectorAll('button,input,textarea').forEach((n) => { n.disabled = true; });
    const el = card.querySelector('.assistant-action-note');
    if (el) el.textContent = note;
  }
  function cancelProposal(id, card) { proposals.delete(id); card.classList.add('is-cancelled'); lockCard(card, tr('cancelled')); }

  async function confirmProposal(id, card) {
    const action = proposals.get(id);
    if (!action || sending) return;
    const btn = card.querySelector('[data-confirm]'), original = btn.textContent;
    btn.disabled = true; btn.textContent = tr('saving');
    const payload = { ...action };
    card.querySelectorAll('[data-field]').forEach((f) => { payload[f.dataset.field] = f.value.trim(); });
    try {
      const result = await api({ mode: 'confirm', action: payload });
      proposals.delete(id);
      card.classList.add('is-complete');
      lockCard(card, tr('confirmDone'));
      const answer = result.answer || tr('confirmDone');
      addMessage('assistant', answer);
      history.push({ role: 'assistant', content: answer });
      if (typeof toast === 'function') toast(answer.length > 80 ? tr('confirmDone') : answer);
      if (result.credentials && typeof window.showAssistantCredentials === 'function') window.showAssistantCredentials(result.credentials);
      const page = { submit_leave: 'leaves', employee_leave_change: 'leaves', leave_decision: 'leaves', punch_correction: null }[action.type]
        ?? { employee_create: 'employees', employee_update: 'employees', employee_delete: 'employees', payroll_upsert: 'payroll', absence_decision: 'payroll', attendance_fix: 'attendance', mission_save: 'missions', mission_approve: 'missions', mission_delete: 'missions' }[action.action];
      if (page && typeof openPage === 'function' && typeof currentPage !== 'undefined' && currentPage === page) openPage(page);
    } catch (e) {
      btn.disabled = false; btn.textContent = original;
      addMessage('assistant', e?.message || tr('netError'));
    }
  }

  // ---------------- chat ----------------
  function onKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('assistantForm')?.requestSubmit(); }
  }
  function onSubmit(e) {
    e.preventDefault();
    const text = $('assistantInput')?.value.trim();
    if (text) sendMessage(text);
  }

  function showTyping(label) {
    const box = $('assistantMessages');
    const typing = document.createElement('div');
    typing.className = 'assistant-typing';
    typing.innerHTML = `<span></span><span></span><span></span><small>${esc(label)}</small>`;
    box?.appendChild(typing);
    if (box) box.scrollTop = box.scrollHeight;
    return typing;
  }

  async function sendMessage(text) {
    if (!isReady() || sending || !text || !lang) return;
    const input = $('assistantInput');
    if (input) { input.value = ''; input.style.height = ''; }
    addMessage('user', text);
    history.push({ role: 'user', content: text });
    $('assistantSuggestions')?.classList.add('hidden');
    const typing = showTyping(tr('thinking'));
    sending = true;
    ['assistantSend', 'miloMic'].forEach((idn) => { const n = $(idn); if (n) n.disabled = true; });
    try {
      const result = await api({ message: text.slice(0, 2000) });
      typing.remove();
      const answer = result.answer || '';
      addMessage('assistant', answer, result.proposal || null);
      history.push({ role: 'assistant', content: answer, proposal: result.proposal || null });
      if (result.navigation && typeof openPage === 'function') openPage(result.navigation);
    } catch (e) {
      typing.remove();
      addMessage('assistant', e?.message || tr('netError'));
    } finally {
      sending = false;
      ['assistantSend', 'miloMic'].forEach((idn) => { const n = $(idn); if (n) n.disabled = false; });
      if (window.matchMedia?.('(pointer:fine)').matches) input?.focus();
    }
  }

  // ---------------- voice ----------------
  const SpeechRec = () => window.SpeechRecognition || window.webkitSpeechRecognition;
  function setVoiceUI(state, text) {
    const bar = $('miloVoiceBar'), mic = $('miloMic');
    bar?.classList.toggle('hidden', state === 'idle');
    mic?.classList.toggle('recording', state === 'recording');
    mic?.classList.toggle('working', state === 'working');
    if (mic) { mic.innerHTML = state === 'recording' ? '<i class="fa-solid fa-paper-plane"></i>' : state === 'working' ? '<i class="fa-solid fa-spinner fa-spin"></i>' : '<i class="fa-solid fa-microphone"></i>'; mic.title = state === 'recording' ? tr('stop') : tr('mic'); }
    const t = $('miloVoiceText'); if (t && text) t.textContent = text;
    const c = $('miloVoiceCancel'); if (c) c.style.display = state === 'recording' ? '' : 'none';
    const tm = $('miloVoiceTime'); if (tm) tm.style.display = state === 'recording' ? '' : 'none';
  }
  function tick() {
    voice.seconds++;
    const tm = $('miloVoiceTime');
    if (tm) tm.textContent = `${Math.floor(voice.seconds / 60)}:${String(voice.seconds % 60).padStart(2, '0')}`;
    if (voice.seconds >= MAX_RECORD_SECONDS) stopVoice();
  }

  function toggleVoice() {
    if (sending || voice.busy) return;
    if (voice.recorder || voice.recognition) return stopVoice();
    if (voice.browserOnly || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return startBrowserSpeech();
    startRecording();
  }

  async function startRecording() {
    try {
      voice.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch { addMessage('assistant', tr('micDenied')); return; }
    const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find((m) => MediaRecorder.isTypeSupported?.(m)) || '';
    voice.recorder = new MediaRecorder(voice.stream, mime ? { mimeType: mime } : undefined);
    voice.chunks = []; voice.cancelled = false; voice.seconds = 0;
    voice.recorder.ondataavailable = (e) => { if (e.data?.size) voice.chunks.push(e.data); };
    voice.recorder.onstop = onRecordingStop;
    voice.recorder.start(250);
    $('miloVoiceTime').textContent = '0:00';
    setVoiceUI('recording', tr('recording'));
    voice.timer = setInterval(tick, 1000);
  }

  function stopVoice() {
    clearInterval(voice.timer);
    if (voice.recognition) { try { voice.recognition.stop(); } catch {} return; }
    if (voice.recorder && voice.recorder.state !== 'inactive') voice.recorder.stop();
  }
  function cancelVoice() {
    voice.cancelled = true;
    stopVoice();
    if (voice.recognition) { try { voice.recognition.abort(); } catch {} voice.recognition = null; }
    setVoiceUI('idle');
  }

  async function onRecordingStop() {
    const recorder = voice.recorder;
    voice.recorder = null;
    voice.stream?.getTracks().forEach((t) => t.stop());
    voice.stream = null;
    if (voice.cancelled) { setVoiceUI('idle'); return; }
    const blob = new Blob(voice.chunks, { type: recorder?.mimeType || 'audio/webm' });
    if (blob.size < 2000 || voice.seconds < 1) { setVoiceUI('idle'); addMessage('assistant', tr('tooShort')); return; }
    voice.busy = true;
    setVoiceUI('working', tr('transcribing'));
    try {
      const b64 = await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1] || ''); r.onerror = reject; r.readAsDataURL(blob); });
      const res = await api({ mode: 'transcribe', audio: b64, mime: blob.type });
      setVoiceUI('idle');
      const text = String(res.text || '').trim();
      if (text) sendMessage(text); else addMessage('assistant', tr('tooShort'));
    } catch (e) {
      setVoiceUI('idle');
      if (e?.status === 400) addMessage('assistant', e.message || tr('tooShort'));
      else if (SpeechRec()) { voice.browserOnly = true; addMessage('assistant', tr('voiceFallback')); }
      else addMessage('assistant', e?.message || tr('netError'));
    } finally { voice.busy = false; }
  }

  function startBrowserSpeech() {
    const SR = SpeechRec();
    if (!SR) { addMessage('assistant', tr('noMic')); return; }
    const r = new SR();
    r.lang = lang === 'en' ? 'en-US' : 'ar-EG';
    r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
    let finalText = '';
    voice.cancelled = false; voice.seconds = 0;
    r.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) { const s = e.results[i][0].transcript; if (e.results[i].isFinal) finalText += s; else interim += s; }
      const input = $('assistantInput'); if (input) input.value = (finalText + interim).trim();
    };
    r.onerror = (e) => { if (e.error === 'not-allowed') addMessage('assistant', tr('micDenied')); };
    r.onend = () => {
      clearInterval(voice.timer);
      voice.recognition = null;
      setVoiceUI('idle');
      const text = ($('assistantInput')?.value || finalText).trim();
      if (!voice.cancelled && text) sendMessage(text);
    };
    voice.recognition = r;
    try { r.start(); } catch { voice.recognition = null; addMessage('assistant', tr('noMic')); return; }
    $('miloVoiceTime').textContent = '0:00';
    setVoiceUI('recording', tr('recording'));
    voice.timer = setInterval(tick, 1000);
  }

  // ---------------- lifecycle ----------------
  function initAssistant() {
    if (!isReady()) return destroyAssistant();
    if (!lang) lang = storedLang();
    if (!root()?.innerHTML) createWidget();
    else { root().classList.remove('hidden'); renderSuggestions(); }
  }
  function destroyAssistant() {
    cancelVoice();
    history = []; proposals.clear(); opened = false; sending = false; loaded = false; lang = null;
    const el = root();
    if (el) { el.classList.add('hidden'); el.replaceChildren(); }
  }

  window.initAssistant = initAssistant;
  window.destroyAssistant = destroyAssistant;
})();

// Credentials are rendered only in this manager-only modal; never append them to the chat history.
window.showAssistantCredentials = function (data) {
  if (session?.role !== 'manager' || !data?.temporary_password) return;
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  openModal(`<div class="modal-head"><h3>بيانات دخول الموظف — تظهر مرة واحدة</h3><button class="close" onclick="window.clearAssistantCredentials();closeModal()">×</button></div><div class="modal-body"><p>انسخ كلمة المرور وسلّمها للموظف بطريقة آمنة؛ لن تُحفظ في سجل المحادثة.</p><div class="info-grid"><div class="info-tile"><small>الاسم</small><b>${esc(data.name)}</b></div><div class="info-tile"><small>البريد</small><b class="ltr">${esc(data.email)}</b></div>${data.employee_code ? `<div class="info-tile"><small>الكود</small><b class="ltr">${esc(data.employee_code)}</b></div>` : ''}</div><div class="form-group" style="margin-top:14px"><label>كلمة المرور المؤقتة</label><div style="display:flex;gap:8px"><input id="assistantTempPassword" class="form-control ltr" readonly value="${esc(data.temporary_password)}"><button type="button" class="primary-btn" id="assistantCopyPassword"><i class="fa-regular fa-copy"></i> نسخ</button></div></div></div>`);
  const backdrop = document.getElementById('modalBackdrop');
  backdrop?.addEventListener('click', (event) => { if (event.target === backdrop) window.clearAssistantCredentials(); }, { once: true, capture: true });
  document.getElementById('assistantCopyPassword')?.addEventListener('click', async () => {
    const field = document.getElementById('assistantTempPassword');
    try { await navigator.clipboard.writeText(field.value); toast('تم نسخ كلمة المرور المؤقتة'); }
    catch { field.select(); document.execCommand('copy'); toast('تم نسخ كلمة المرور المؤقتة'); }
  });
};
window.clearAssistantCredentials = function () {
  const field = document.getElementById('assistantTempPassword');
  if (field) field.value = '';
};
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') window.clearAssistantCredentials?.(); }, true);
