/* Role-aware Milestones HR assistant. The Edge Function is the authority for data access and actions. */
(() => {
  const endpoint = () => `${SUPABASE_URL}/functions/v1/attendance-assistant`;
  const MAX_HISTORY = 8;
  let history = [];
  let sending = false;
  let opened = false;
  let actionSerial = 0;
  const proposals = new Map();

  const root = () => document.getElementById('attendanceAssistantRoot');
  const isReady = () => !!session && ['manager', 'employee'].includes(session.role);
  const roleLabel = () => session?.role === 'manager' ? 'مساعد المدير' : 'مساعد الموظف';
  const firstName = () => String(session?.name || '').trim().split(/\s+/)[0] || 'صديقي';
  const suggestions = () => session?.role === 'manager'
    ? ['اعرض الموظفين ورواتبهم', 'إيه الطلبات المعلّقة؟', 'افتح كشف الرواتب', 'افتح المأموريات']
    : ['كام رصيد إجازاتي؟', 'اعرض دليل زملائي', 'إيه قواعد التأخير؟', 'إزاي أسجل الانصراف؟'];

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function assistantBotImage(pose = 'mascot') {
    const waving = pose === 'wave';
    const src = waving ? 'assets/assistant-bot-wave-laughing-512.png' : 'assets/assistant-bot-mascot.png';
    return `<img class="assistant-bot-image${waving ? ' assistant-bot-wave-image' : ''}" src="${src}" alt="" aria-hidden="true" draggable="false" decoding="async">`;
  }

  function createWidget() {
    const el = root();
    if (!el || !isReady()) return;
    el.classList.remove('hidden');
    const welcomeName = escapeHtml(firstName());
    const launchWelcome = `أهلًا يا ${welcomeName}، نورت الموقع! جاهز أساعدك.`;
    el.innerHTML = `
      <section class="assistant-panel" id="assistantPanel" aria-label="${roleLabel()}" aria-hidden="true">
        <header class="assistant-head">
          <div class="assistant-brand"><span class="assistant-mark assistant-mark-bot">${assistantBotImage()}</span><div><b>Assistant</b><small>${roleLabel()} • Milestones HR</small></div></div>
          <div class="assistant-head-actions"><button type="button" class="assistant-head-btn" id="assistantNew" title="محادثة جديدة" aria-label="محادثة جديدة"><i class="fa-solid fa-rotate-right"></i></button><button type="button" class="assistant-head-btn" id="assistantClose" title="إغلاق" aria-label="إغلاق المساعد"><i class="fa-solid fa-minus"></i></button></div>
        </header>
        <div class="assistant-trust"><i class="fa-solid fa-shield-halved"></i><span>إجابات وصلاحيات مناسبة لحسابك</span><span class="assistant-live-dot"></span></div>
        <div class="assistant-messages" id="assistantMessages" role="log" aria-live="polite" aria-relevant="additions text"></div>
        <div class="assistant-suggestions" id="assistantSuggestions"></div>
        <div class="assistant-composer-mode"><i class="fa-solid fa-keyboard" aria-hidden="true"></i><span>محادثة نصية فقط — لا صور أو تسجيلات صوتية</span></div>
        <form class="assistant-composer" id="assistantForm">
          <textarea id="assistantInput" rows="1" maxlength="1200" placeholder="اكتب رسالتك للمساعد…" aria-label="اكتب رسالتك" dir="auto"></textarea>
          <button type="submit" id="assistantSend" aria-label="إرسال" title="إرسال"><i class="fa-solid fa-arrow-up"></i></button>
        </form>
        <div class="assistant-footnote">لن ينفّذ أي إجراء على النظام إلا بعد تأكيدك</div>
      </section>
      <button type="button" class="assistant-launch" id="assistantLaunch" aria-label="افتح Assistant — ${roleLabel()}، ترحيب ${welcomeName}" title="Assistant" aria-expanded="false">
        <span class="assistant-launch-greeting" id="assistantLaunchGreeting"><i class="fa-solid fa-sparkles" aria-hidden="true"></i><span>${launchWelcome}</span></span>
        <span class="assistant-mascot-motion">${assistantBotImage('wave')}</span>
      </button>`;

    const greeting = el.querySelector('#assistantLaunchGreeting');
    const greetingTimer = window.setTimeout(() => greeting?.classList.add('is-hidden'), 12000);
    el.querySelector('#assistantLaunch').addEventListener('click', () => { window.clearTimeout(greetingTimer); greeting?.classList.add('is-hidden'); togglePanel(); });
    el.querySelector('#assistantClose').addEventListener('click', togglePanel);
    el.querySelector('#assistantNew').addEventListener('click', newConversation);
    el.querySelector('#assistantForm').addEventListener('submit', onSubmit);
    el.querySelector('#assistantInput').addEventListener('keydown', onKeyDown);
    renderSuggestions();
    renderMessages();
    if (opened) setPanel(true);
  }

  function setPanel(value) {
    opened = !!value;
    const panel = document.getElementById('assistantPanel');
    const launch = document.getElementById('assistantLaunch');
    if (!panel || !launch) return;
    panel.classList.toggle('open', opened);
    panel.setAttribute('aria-hidden', opened ? 'false' : 'true');
    launch.classList.toggle('active', opened);
    launch.setAttribute('aria-expanded', opened ? 'true' : 'false');
    if (opened) setTimeout(() => document.getElementById('assistantInput')?.focus(), 120);
  }

  function togglePanel() { setPanel(!opened); }

  function newConversation() {
    history = [];
    proposals.clear();
    renderMessages();
    renderSuggestions();
    document.getElementById('assistantInput')?.focus();
  }

  function renderSuggestions() {
    const box = document.getElementById('assistantSuggestions');
    if (!box) return;
    box.innerHTML = suggestions().map((text) => `<button type="button" class="assistant-suggestion">${escapeHtml(text)}</button>`).join('');
    box.querySelectorAll('button').forEach((button) => button.addEventListener('click', () => sendMessage(button.textContent.trim())));
  }

  function addMessage(role, text, proposal = null) {
    const box = document.getElementById('assistantMessages');
    if (!box) return;
    const row = document.createElement('div');
    row.className = `assistant-message ${role === 'user' ? 'from-user' : 'from-assistant'}`;
    const avatar = document.createElement('span');
    avatar.className = 'assistant-msg-avatar';
    avatar.innerHTML = role === 'user' ? '<i class="fa-solid fa-user"></i>' : '<i class="fa-solid fa-sparkles"></i>';
    const content = document.createElement('div');
    content.className = 'assistant-bubble-wrap';
    const bubble = document.createElement('div');
    bubble.className = 'assistant-bubble';
    bubble.textContent = text;
    content.appendChild(bubble);
    if (proposal) content.appendChild(createProposalCard(proposal));
    row.append(avatar, content);
    box.appendChild(row);
    box.scrollTop = box.scrollHeight;
  }

  function renderMessages() {
    const box = document.getElementById('assistantMessages');
    if (!box) return;
    box.replaceChildren();
    if (!history.length) {
      const welcome = document.createElement('div');
      welcome.className = 'assistant-welcome';
      const kicker = document.createElement('span');
      kicker.className = 'assistant-welcome-kicker';
      const statusDot = document.createElement('span');
      statusDot.className = 'assistant-welcome-dot';
      statusDot.setAttribute('aria-hidden', 'true');
      kicker.append(statusDot, document.createTextNode('جاهز لمساعدتك'));
      const badge = document.createElement('span');
      badge.className = 'assistant-welcome-mark';
      badge.innerHTML = '<i class="fa-solid fa-sparkles"></i>';
      const title = document.createElement('b');
      title.textContent = session?.role === 'manager' ? `أهلًا ${firstName()}، أساعدك في إدارة الفريق` : `أهلًا ${firstName()}، أنا هنا لمساعدتك`;
      const desc = document.createElement('p');
      desc.textContent = session?.role === 'manager'
        ? 'اسأل عن طلبات الإجازة أو الحضور أو الرواتب، أو اطلب فتح صفحة.'
        : 'اسأل عن حضورك أو إجازاتك أو راتبك، أو اطلب فتح صفحة.';
      welcome.append(kicker, badge, title, desc);
      box.appendChild(welcome);
      return;
    }
    history.forEach((item) => addMessage(item.role, item.content, item.proposal || null));
  }

  function createProposalCard(proposal) {
    const card = document.createElement('div');
    card.className = 'assistant-action-card';
    const id = `assistant-action-${++actionSerial}`;
    card.dataset.actionId = id;
    proposals.set(id, structuredClone(proposal));

    if (proposal.type === 'manager_action') {
      const labels = { employee_create: 'إضافة موظف', employee_update: 'تعديل بيانات موظف', payroll_upsert: 'حفظ كشف راتب', absence_decision: 'تسجيل خصم غياب', mission_save: 'حفظ مأمورية', knowledge_save: 'حفظ معلومة في ذاكرة المساعد' };
      const pretty = { employee_name: 'الموظف', employee_code: 'كود الموظف', full_name: 'الاسم', email: 'البريد', phone: 'الهاتف', department: 'القسم', job_title: 'المسمى الوظيفي', salary: 'الراتب', leave_balance_days: 'رصيد الإجازة (يوم)', month: 'الشهر', basic_salary: 'الراتب الأساسي', allowances: 'البدلات', overtime_hours: 'ساعات الإضافي', deductions: 'الخصم', deductions_reason: 'سبب الخصم', payroll_status: 'حالة الكشف', absence_date: 'تاريخ الغياب', deduction_days: 'أيام الخصم', manager_note: 'ملاحظة المدير', title: 'عنوان المأمورية', destination: 'الوجهة', purpose: 'الغرض', start_date: 'من تاريخ', end_date: 'إلى تاريخ', transportation: 'وسيلة النقل', expenses: 'المصروفات', mission_status: 'حالة المأمورية', can_create_missions: 'صلاحية إنشاء المأموريات', knowledge_title: 'عنوان المعلومة', knowledge_content: 'المعلومة المحفوظة', knowledge_audience: 'من يمكنه رؤيتها' };
      const fields = Object.entries(proposal).filter(([key, value]) => key !== 'type' && key !== 'action' && key !== 'employee_id' && key !== 'mission_id' && value !== undefined && value !== null && value !== '').map(([key, value]) => `<div><small>${escapeHtml(pretty[key] || key)}</small><b>${escapeHtml(key === 'knowledge_audience' ? (value === 'all_staff' ? 'كل موظفي الشركة' : 'المديرون فقط') : typeof value === 'boolean' ? (value ? 'نعم' : 'لا') : value)}</b></div>`).join('');
      const warning = proposal.action === 'knowledge_save' ? 'ستُحفظ المعلومة بعد تأكيدك فقط. الوضع الافتراضي يجعلها متاحة للمديرين فقط.' : 'سيُتحقق من دورك وشركتك مجددًا عند التنفيذ. لا يمكن التراجع عن بعض التغييرات بعد الحفظ.';
      card.innerHTML = `<div class="assistant-action-title"><i class="fa-solid fa-shield-halved"></i><b>مراجعة ${escapeHtml(labels[proposal.action] || 'الإجراء')}</b></div><div class="assistant-action-details">${fields || '<div><b>راجع الطلب قبل التأكيد</b></div>'}</div><p class="assistant-action-note">${warning}</p><div class="assistant-action-buttons"><button type="button" class="assistant-confirm" data-confirm>تأكيد وحفظ</button><button type="button" class="assistant-cancel" data-cancel>إلغاء</button></div>`;
    } else if (proposal.type === 'submit_leave') {
      card.innerHTML = `
        <div class="assistant-action-title"><i class="fa-solid fa-umbrella-beach"></i><b>مراجعة طلب إجازة</b></div>
        <p class="assistant-action-note">لن يُرسل الطلب إلا بعد ضغطك على «تأكيد الإرسال».</p>
        <div class="assistant-action-fields">
          <label>من تاريخ<input type="date" class="assistant-action-date" data-field="start_date" value="${escapeHtml(proposal.start_date)}"></label>
          <label>إلى تاريخ<input type="date" class="assistant-action-date" data-field="end_date" value="${escapeHtml(proposal.end_date)}"></label>
        <label class="assistant-action-full">السبب<textarea maxlength="400" data-field="reason">${escapeHtml(proposal.reason || '')}</textarea></label>
        </div>
        <div class="assistant-action-buttons"><button type="button" class="assistant-confirm" data-confirm>تأكيد الإرسال</button><button type="button" class="assistant-cancel" data-cancel>إلغاء</button></div>`;
    } else if (proposal.type === 'employee_leave_change') {
      const deleting = proposal.operation === 'delete';
      card.innerHTML = `<div class="assistant-action-title"><i class="fa-solid ${deleting ? 'fa-trash' : 'fa-pen'}"></i><b>${deleting ? 'إلغاء طلب إجازة' : 'تعديل طلب إجازة معلّق'}</b></div><p class="assistant-action-note">${deleting ? 'سيُحذف طلب الإجازة المعلّق بعد التأكيد.' : 'يمكنك تعديل الفترة والسبب. سيُعاد فحص التداخل والحالة عند الحفظ.'}</p>${deleting ? `<div class="assistant-action-details"><div><small>الفترة الحالية</small><b dir="ltr">${escapeHtml(proposal.start_date)} — ${escapeHtml(proposal.end_date)}</b></div></div>` : `<div class="assistant-action-fields"><label>من تاريخ<input type="date" class="assistant-action-date" data-field="start_date" value="${escapeHtml(proposal.start_date)}"></label><label>إلى تاريخ<input type="date" class="assistant-action-date" data-field="end_date" value="${escapeHtml(proposal.end_date)}"></label><label class="assistant-action-full">السبب<textarea maxlength="400" data-field="reason">${escapeHtml(proposal.reason || '')}</textarea></label></div>`}<div class="assistant-action-buttons"><button type="button" class="assistant-confirm ${deleting ? 'is-danger' : ''}" data-confirm>${deleting ? 'تأكيد الإلغاء' : 'تأكيد التعديل'}</button><button type="button" class="assistant-cancel" data-cancel>إلغاء</button></div>`;
    } else {
      const approve = proposal.decision === 'approved';
      card.innerHTML = `
        <div class="assistant-action-title"><i class="fa-solid ${approve ? 'fa-circle-check' : 'fa-circle-xmark'}"></i><b>مراجعة قرار طلب إجازة</b></div>
        <div class="assistant-action-details"><div><small>الموظف</small><b>${escapeHtml(proposal.employee_name || '—')} ${proposal.employee_code ? `(${escapeHtml(proposal.employee_code)})` : ''}</b></div><div><small>الفترة</small><b dir="ltr">${escapeHtml(proposal.start_date)} — ${escapeHtml(proposal.end_date)}</b></div><div><small>أيام العمل</small><b>${escapeHtml(proposal.days ?? '—')}</b></div><div><small>القرار المقترح</small><b class="${approve ? 'is-approved' : 'is-rejected'}">${approve ? 'موافقة' : 'رفض'}</b></div></div>
        ${approve ? '' : `<label class="assistant-action-full assistant-reason-label">سبب الرفض (اختياري)<textarea maxlength="240" data-field="rejection_reason">${escapeHtml(proposal.rejection_reason || '')}</textarea></label>`}
        <p class="assistant-action-note">القرار سيُحفظ في النظام فور تأكيدك، ولا يمكن التراجع عنه من هذه البطاقة.</p>
        <div class="assistant-action-buttons"><button type="button" class="assistant-confirm ${approve ? '' : 'is-danger'}" data-confirm>${approve ? 'تأكيد الموافقة' : 'تأكيد الرفض'}</button><button type="button" class="assistant-cancel" data-cancel>إلغاء</button></div>`;
    }
    card.querySelector('[data-confirm]').addEventListener('click', () => confirmProposal(id, card));
    card.querySelector('[data-cancel]').addEventListener('click', () => cancelProposal(id, card));
    return card;
  }

  function cancelProposal(id, card) {
    proposals.delete(id);
    card.classList.add('is-cancelled');
    card.querySelectorAll('button,input,textarea').forEach((el) => { el.disabled = true; });
    const note = card.querySelector('.assistant-action-note');
    if (note) note.textContent = 'تم إلغاء الإجراء؛ لم يتغير شيء في النظام.';
  }

  async function confirmProposal(id, card) {
    const action = proposals.get(id);
    if (!action || sending) return;
    const confirm = card.querySelector('[data-confirm]');
    const original = confirm.textContent;
    confirm.disabled = true;
    confirm.textContent = 'جارٍ الحفظ…';
    let payload = { ...action };
      if (action.type === 'manager_action') {
        payload = { type: 'manager_action', ...action };
      } else if (action.type === 'submit_leave') {
      payload.start_date = card.querySelector('[data-field="start_date"]').value;
      payload.end_date = card.querySelector('[data-field="end_date"]').value;
      payload.reason = card.querySelector('[data-field="reason"]').value.trim();
    } else if (action.type === 'employee_leave_change' && action.operation === 'edit') {
      payload.start_date = card.querySelector('[data-field="start_date"]').value;
      payload.end_date = card.querySelector('[data-field="end_date"]').value;
      payload.reason = card.querySelector('[data-field="reason"]').value.trim();
    } else if (action.type === 'leave_decision' && action.decision === 'rejected') {
      payload.rejection_reason = card.querySelector('[data-field="rejection_reason"]')?.value.trim() || '';
    }
    try {
      const auth = await supabaseClient.auth.getSession();
      const token = auth.data?.session?.access_token;
      if (!token) throw new Error('انتهت الجلسة؛ سجّل الدخول مجددًا.');
      const response = await fetch(endpoint(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, apikey: SUPABASE_PUBLISHABLE_KEY },
        body: JSON.stringify({ mode: 'confirm', action: payload }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'تعذر تنفيذ الإجراء.');
      proposals.delete(id);
      card.classList.add('is-complete');
      card.querySelectorAll('button,input,textarea').forEach((el) => { el.disabled = true; });
      const note = card.querySelector('.assistant-action-note');
      if (note) note.textContent = 'تم التأكيد بنجاح.';
      addMessage('assistant', result.answer || 'تم تنفيذ الإجراء.');
      history.push({ role: 'assistant', content: result.answer || 'تم تنفيذ الإجراء.' });
      history = history.slice(-MAX_HISTORY);
      if (typeof toast === 'function') toast('تم تحديث الطلب بنجاح');
      if (result.credentials && typeof window.showAssistantCredentials === 'function') window.showAssistantCredentials(result.credentials);
      if (typeof openPage === 'function') openPage(action.type === 'leave_decision' || action.type === 'submit_leave' || action.type === 'employee_leave_change' ? 'leaves' : ({ employee_update: 'employees', employee_create: 'employees', payroll_upsert: 'payroll', absence_decision: 'payroll', mission_save: 'missions' }[action.action] || 'dashboard'));
    } catch (error) {
      confirm.disabled = false;
      confirm.textContent = original;
      addMessage('assistant', error?.message || 'تعذر تنفيذ الإجراء. حاول مرة أخرى.');
    }
  }

  function onKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      document.getElementById('assistantForm')?.requestSubmit();
    }
  }

  function onSubmit(event) {
    event.preventDefault();
    const input = document.getElementById('assistantInput');
    const text = input?.value.trim();
    if (text) sendMessage(text);
  }

  async function sendMessage(text) {
    if (!isReady() || sending || !text) return;
    const input = document.getElementById('assistantInput');
    if (input) input.value = '';
    addMessage('user', text);
    history.push({ role: 'user', content: text });
    history = history.slice(-MAX_HISTORY);
    document.getElementById('assistantSuggestions')?.classList.add('hidden');
    const box = document.getElementById('assistantMessages');
    const typing = document.createElement('div');
    typing.className = 'assistant-typing';
    typing.innerHTML = '<span></span><span></span><span></span><small>بيفكر…</small>';
    box?.appendChild(typing);
    box && (box.scrollTop = box.scrollHeight);
    sending = true;
    const sendButton = document.getElementById('assistantSend');
    if (sendButton) sendButton.disabled = true;
    try {
      const auth = await supabaseClient.auth.getSession();
      const token = auth.data?.session?.access_token;
      if (!token) throw new Error('سجّل الدخول أولًا لاستخدام المساعد.');
      const response = await fetch(endpoint(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, apikey: SUPABASE_PUBLISHABLE_KEY },
        body: JSON.stringify({ message: text.slice(0, 1200), history: history.slice(0, -1) }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'تعذر الحصول على رد. حاول مرة أخرى.');
      typing.remove();
      addMessage('assistant', result.answer || 'مش قادر أجاوب على ده دلوقتي.', result.proposal || null);
      if (result.navigation && typeof openPage === 'function') openPage(result.navigation);
      history.push({ role: 'assistant', content: result.answer || '' });
      history = history.slice(-MAX_HISTORY);
    } catch (error) {
      typing.remove();
      addMessage('assistant', error?.message || 'فيه مشكلة في الاتصال. حاول مرة أخرى.');
    } finally {
      sending = false;
      if (sendButton) sendButton.disabled = false;
      input?.focus();
    }
  }

  function initAssistant() {
    if (!isReady()) return destroyAssistant();
    if (!root()?.innerHTML) createWidget();
    else { root().classList.remove('hidden'); renderSuggestions(); }
  }

  function destroyAssistant() {
    history = [];
    proposals.clear();
    opened = false;
    sending = false;
    const el = root();
    if (el) { el.classList.add('hidden'); el.replaceChildren(); }
  }

  window.initAssistant = initAssistant;
  window.destroyAssistant = destroyAssistant;
})();

// Credentials are rendered only in this manager-only modal; never append them to assistant history.
window.showAssistantCredentials = function (data) {
  if (session?.role !== 'manager' || !data?.temporary_password) return;
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  openModal(`<div class="modal-head"><h3>بيانات دخول الموظف — تظهر مرة واحدة</h3><button class="close" onclick="window.clearAssistantCredentials();closeModal()">×</button></div><div class="modal-body"><p>تم إنشاء الحساب. انسخ كلمة المرور وسلّمها للموظف بطريقة آمنة؛ لن تُحفظ في سجل المحادثة.</p><div class="form-group"><label>اسم الموظف</label><input class="form-control" readonly value="${esc(data.name)}"></div><div class="form-group"><label>البريد الإلكتروني</label><input class="form-control ltr" readonly value="${esc(data.email)}"></div><div class="form-group"><label>كلمة المرور المؤقتة</label><div class="password-copy-row"><input id="assistantTempPassword" type="password" class="form-control ltr" readonly value="${esc(data.temporary_password)}"><button id="assistantCopyPassword" type="button" class="primary-btn">نسخ</button></div></div><small class="muted">يُطلب من الموظف تغييرها عند أول دخول.</small></div><div class="modal-foot"><button class="primary-btn" onclick="window.clearAssistantCredentials();closeModal()">تم</button></div>`);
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
