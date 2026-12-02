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
  const suggestions = () => session?.role === 'manager'
    ? ['إيه الطلبات المعلّقة؟', 'افتح كشف الرواتب', 'إيه قواعد التأخير؟', 'افتح الحضور']
    : ['كام رصيد إجازاتي؟', 'إيه قواعد التأخير؟', 'افتح إجازاتي', 'إزاي أسجل الانصراف؟'];

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function assistantBotSvg() {
    return `<svg class="assistant-bot-svg" viewBox="0 0 64 64" fill="none" aria-hidden="true" focusable="false">
      <path d="M32 9v6" stroke="#BED73B" stroke-width="3" stroke-linecap="round"/><circle cx="32" cy="7" r="3.5" fill="#BED73B"/>
      <path d="M12 29H8m48 0h-4" stroke="#A9A5E7" stroke-width="3" stroke-linecap="round"/>
      <rect x="12" y="15" width="40" height="35" rx="13" fill="#F7F7FF" stroke="#C9C6F3" stroke-width="1.5"/>
      <rect x="17" y="21" width="30" height="21" rx="9" fill="#29235F"/>
      <circle class="assistant-bot-eye" cx="25.5" cy="31" r="3" fill="#D7F15F"/><circle class="assistant-bot-eye" cx="38.5" cy="31" r="3" fill="#D7F15F"/>
      <path d="M27.5 37.5q4.5 4.2 9 0" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round"/>
      <rect x="23" y="47" width="18" height="5" rx="2.5" fill="#BED73B"/><circle cx="27" cy="49.5" r="1" fill="#29235F"/><circle cx="37" cy="49.5" r="1" fill="#29235F"/>
    </svg>`;
  }

  function createWidget() {
    const el = root();
    if (!el || !isReady()) return;
    el.classList.remove('hidden');
    el.innerHTML = `
      <section class="assistant-panel" id="assistantPanel" aria-label="${roleLabel()}" aria-hidden="true">
        <header class="assistant-head">
          <div class="assistant-brand"><span class="assistant-mark assistant-mark-bot">${assistantBotSvg()}</span><div><b>Assistant</b><small>${roleLabel()} • Milestones HR</small></div></div>
          <div class="assistant-head-actions"><button type="button" class="assistant-head-btn" id="assistantNew" title="محادثة جديدة" aria-label="محادثة جديدة"><i class="fa-solid fa-rotate-right"></i></button><button type="button" class="assistant-head-btn" id="assistantClose" title="إغلاق" aria-label="إغلاق المساعد"><i class="fa-solid fa-minus"></i></button></div>
        </header>
        <div class="assistant-trust"><i class="fa-solid fa-shield-halved"></i><span>إجابات وصلاحيات مناسبة لحسابك</span><span class="assistant-live-dot"></span></div>
        <div class="assistant-messages" id="assistantMessages" role="log" aria-live="polite" aria-relevant="additions text"></div>
        <div class="assistant-suggestions" id="assistantSuggestions"></div>
        <form class="assistant-composer" id="assistantForm">
          <textarea id="assistantInput" rows="1" maxlength="1200" placeholder="اكتب سؤالك هنا…" aria-label="اكتب سؤالك"></textarea>
          <button type="submit" id="assistantSend" aria-label="إرسال" title="إرسال"><i class="fa-solid fa-arrow-up"></i></button>
        </form>
        <div class="assistant-footnote">قدّم المساعد المهام كتأكيد قبل تنفيذها</div>
      </section>
      <button type="button" class="assistant-launch" id="assistantLaunch" aria-label="افتح Assistant — ${roleLabel()}" title="Assistant" aria-expanded="false">
        <span class="assistant-bot-orbit" aria-hidden="true"><span class="assistant-bot-frame">${assistantBotSvg()}</span><span class="assistant-bot-spark"></span></span>
        <span class="assistant-launch-copy"><b>Assistant</b><small>${roleLabel()}</small></span><span class="assistant-launch-pulse" aria-hidden="true"></span>
      </button>`;

    el.querySelector('#assistantLaunch').addEventListener('click', togglePanel);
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
      const badge = document.createElement('span');
      badge.className = 'assistant-welcome-mark';
      badge.innerHTML = '<i class="fa-solid fa-sparkles"></i>';
      const title = document.createElement('b');
      title.textContent = session?.role === 'manager' ? `أهلًا ${session?.name || ''}، أساعدك في إدارة الفريق` : `أهلًا ${session?.name || ''}، أنا هنا لمساعدتك`;
      const desc = document.createElement('p');
      desc.textContent = session?.role === 'manager'
        ? 'اسأل عن طلبات الإجازة أو الحضور أو الرواتب، أو اطلب فتح صفحة.'
        : 'اسأل عن حضورك أو إجازاتك أو راتبك، أو اطلب فتح صفحة.';
      welcome.append(badge, title, desc);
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

    if (proposal.type === 'submit_leave') {
      card.innerHTML = `
        <div class="assistant-action-title"><i class="fa-solid fa-umbrella-beach"></i><b>مراجعة طلب إجازة</b></div>
        <p class="assistant-action-note">لن يُرسل الطلب إلا بعد ضغطك على «تأكيد الإرسال».</p>
        <div class="assistant-action-fields">
          <label>من تاريخ<input type="date" class="assistant-action-date" data-field="start_date" value="${escapeHtml(proposal.start_date)}"></label>
          <label>إلى تاريخ<input type="date" class="assistant-action-date" data-field="end_date" value="${escapeHtml(proposal.end_date)}"></label>
          <label class="assistant-action-full">السبب<textarea maxlength="400" data-field="reason">${escapeHtml(proposal.reason || '')}</textarea></label>
        </div>
        <div class="assistant-action-buttons"><button type="button" class="assistant-confirm" data-confirm>تأكيد الإرسال</button><button type="button" class="assistant-cancel" data-cancel>إلغاء</button></div>`;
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
    if (action.type === 'submit_leave') {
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
      if (typeof openPage === 'function') openPage('leaves');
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
