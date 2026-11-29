/* Profile page — same page for managers and employees. */
async function fnError(r) {
  try { if (r.data && r.data.error) return r.data.error; const j = r.error && r.error.context && (await r.error.context.json()); return (j && j.error) || (r.error && r.error.message) || 'حدث خطأ غير متوقع'; }
  catch (e) { return (r.error && r.error.message) || 'حدث خطأ غير متوقع'; }
}

let _pf = { profile: null, emp: null };

window.PAGES.profile = {
  render() {
    return `
    <div class="profile-hero">
      <div class="profile-cover"></div>
      <div class="profile-main">
        <div class="avatar-edit" id="pfAvatarBox"><div class="avatar lg" id="pfAvatar">${esc(initial(session.name))}</div>
          <label class="cam" title="تغيير الصورة"><i class="fa-solid fa-camera"></i><input id="pfPhoto" type="file" accept="image/*" hidden onchange="pfUploadPhoto(this)"></label></div>
        <div style="flex:1;min-width:200px;padding-bottom:6px"><h2 style="font-size:1.5rem;font-weight:800" id="pfTitle">${esc(session.name)}</h2>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px"><span class="badge purple">${session.role === 'manager' ? 'مدير الشركة' : 'موظف'}</span><span class="muted ltr" id="pfEmailLine">${esc(session.email || '')}</span></div></div>
      </div>
    </div>
    <div class="grid-2">
      <div class="card"><div class="card-head"><h3>بياناتي</h3></div>
        <div class="form-group"><label>الاسم الكامل</label><input id="pfName" class="form-control" maxlength="80" value="${esc(session.name)}"></div>
        <div class="form-group"><label>رقم الموبايل</label><input id="pfPhone" class="form-control ltr" inputmode="tel" placeholder="01012345678"></div>
        <div class="info-grid" id="pfInfo" style="margin:4px 0 16px"></div>
        <button class="primary-btn" id="pfSave" onclick="pfSaveInfo()"><i class="fa-solid fa-floppy-disk"></i> حفظ التغييرات</button>
      </div>
      <div class="card"><div class="card-head"><h3>الأمان وبيانات الدخول</h3></div>
        <div class="form-group"><label>البريد الإلكتروني الحالي</label><input class="form-control ltr" id="pfEmailCur" readonly value="${esc(session.email || '')}"></div>
        <button class="ghost-btn" onclick="pfOpenEmail()"><i class="fa-regular fa-envelope"></i> تغيير البريد الإلكتروني</button>
        <hr style="border:0;border-top:1px solid var(--line);margin:20px 0">
        <h4 style="margin-bottom:12px">تغيير كلمة المرور</h4>
        <div class="form-group"><label>كلمة المرور الحالية</label><input id="pfPassCur" type="password" class="form-control ltr" autocomplete="current-password"></div>
        <div class="form-group"><label>كلمة المرور الجديدة</label><input id="pfPassNew" type="password" class="form-control ltr" autocomplete="new-password" placeholder="8 أحرف على الأقل" oninput="pfStrength()"><div class="progress" style="margin-top:8px"><span id="pfStrengthBar" style="width:0"></span></div></div>
        <div class="form-group"><label>تأكيد كلمة المرور الجديدة</label><input id="pfPassConf" type="password" class="form-control ltr" autocomplete="new-password"></div>
        <button class="primary-btn" id="pfPassBtn" onclick="pfChangePassword()"><i class="fa-solid fa-key"></i> تحديث كلمة المرور</button>
      </div>
    </div>`;
  },
  async mount() {
    const [p, e] = await Promise.all([
      supabaseClient.from('profiles').select('*').eq('id', session.id).maybeSingle(),
      supabaseClient.from('employees').select('*').eq('profile_id', session.id).maybeSingle(),
    ]);
    _pf = { profile: p.data, emp: e.data };
    if (currentPage !== 'profile') return;
    const emp = e.data || {};
    document.getElementById('pfPhone').value = emp.phone || '';
    document.getElementById('pfInfo').innerHTML = [
      ['كود الموظف', emp.employee_code], ['القسم', emp.department], ['المسمى الوظيفي', emp.job_title], ['تاريخ الانضمام', emp.join_date ? fmtDateAr(emp.join_date) : null],
    ].filter((x) => x[1]).map((x) => `<div class="info-tile"><small>${x[0]}</small><b>${esc(x[1])}</b></div>`).join('');
    pfPaintAvatar();
  },
};

async function pfPaintAvatar() {
  const box = document.getElementById('pfAvatar'); if (!box) return;
  if (session.photo_path) { const url = await signedPhoto(session.photo_path); if (url && document.getElementById('pfAvatar')) box.innerHTML = `<img src="${esc(url)}" alt="">`; }
}

async function pfSaveInfo() {
  const btn = document.getElementById('pfSave'), name = document.getElementById('pfName').value.trim();
  const phone = document.getElementById('pfPhone').value.replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660)).trim();
  if (name.length < 3) { toast('اكتب اسمك الكامل (3 أحرف على الأقل)', 'error'); return; }
  btn.disabled = true;
  const a = await supabaseClient.from('profiles').update({ full_name: name }).eq('id', session.id);
  const b = await supabaseClient.from('employees').update({ full_name: name, phone: phone || null }).eq('profile_id', session.id);
  btn.disabled = false;
  if (a.error || b.error) { toast('تعذر الحفظ: ' + (a.error || b.error).message, 'error'); return; }
  session.name = name; _rulesCache = null;
  document.getElementById('pfTitle').textContent = name;
  refreshHeader(); toast('تم حفظ بياناتك');
}

/* shrink the photo in the browser before uploading (keeps storage small and pages fast) */
function resizeImage(file, max = 512) {
  return new Promise((resolve, reject) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('تعذر معالجة الصورة'))), 'image/jpeg', 0.85);
    };
    img.onerror = () => reject(new Error('الملف ليس صورة صالحة'));
    img.src = url;
  });
}
async function pfUploadPhoto(input) {
  const f = input.files[0]; if (!f) return;
  try {
    const blob = await resizeImage(f), path = `${session.id}/profile.jpg`;
    const u = await supabaseClient.storage.from('profile-photos').upload(path, blob, { upsert: true, contentType: 'image/jpeg' });
    if (u.error) throw u.error;
    const r = await supabaseClient.from('profiles').update({ photo_path: path }).eq('id', session.id);
    if (r.error) throw r.error;
    session.photo_path = path; _photoCache.clear();
    pfPaintAvatar(); refreshHeader(); toast('تم تحديث صورتك');
  } catch (e) { toast('تعذر رفع الصورة: ' + (e.message || e), 'error'); }
  input.value = '';
}

function pfStrength() {
  const v = document.getElementById('pfPassNew').value, bar = document.getElementById('pfStrengthBar');
  let s = 0; if (v.length >= 8) s++; if (/[A-Z]/.test(v) && /[a-z]/.test(v)) s++; if (/\d/.test(v)) s++; if (/[^A-Za-z0-9]/.test(v)) s++;
  bar.style.width = (s * 25) + '%'; bar.parentElement.className = 'progress ' + (s <= 1 ? 'bad' : s === 2 ? 'warn' : '');
}

async function pfChangePassword() {
  const cur = document.getElementById('pfPassCur').value, nw = document.getElementById('pfPassNew').value, cf = document.getElementById('pfPassConf').value, btn = document.getElementById('pfPassBtn');
  if (!cur) { toast('أدخل كلمة المرور الحالية', 'error'); return; }
  if (nw.length < 8) { toast('كلمة المرور الجديدة يجب ألا تقل عن 8 أحرف', 'error'); return; }
  if (nw !== cf) { toast('كلمتا المرور الجديدتان غير متطابقتين', 'error'); return; }
  btn.disabled = true;
  const r = await supabaseClient.functions.invoke('update-my-account', { body: { action: 'change_password', current_password: cur, new_password: nw } });
  btn.disabled = false;
  if (r.error || (r.data && r.data.ok === false)) { toast(await fnError(r), 'error'); return; }
  ['pfPassCur', 'pfPassNew', 'pfPassConf'].forEach((id) => { document.getElementById(id).value = ''; }); pfStrength();
  toast('تم تغيير كلمة المرور بنجاح');
}

function pfOpenEmail() {
  openModal(`<div class="modal-head"><h3>تغيير البريد الإلكتروني</h3><button class="close" onclick="closeModal()">×</button></div>
  <div class="modal-body"><p class="muted" style="margin-bottom:14px">سيتم تسجيل دخولك بالبريد الجديد من الآن.</p>
    <div class="form-group"><label>البريد الجديد</label><input id="pfNewEmail" type="email" class="form-control ltr" placeholder="name@company.com"></div>
    <div class="form-group"><label>كلمة المرور الحالية (للتأكيد)</label><input id="pfEmailPass" type="password" class="form-control ltr" autocomplete="current-password"></div>
    <p class="error-text hidden" id="pfEmailErr"></p></div>
  <div class="modal-foot"><button class="ghost-btn" onclick="closeModal()">إلغاء</button><button class="primary-btn" id="pfEmailBtn" onclick="pfChangeEmail()">تغيير البريد</button></div>`);
}
async function pfChangeEmail() {
  const email = document.getElementById('pfNewEmail').value.trim().toLowerCase(), pass = document.getElementById('pfEmailPass').value, err = document.getElementById('pfEmailErr'), btn = document.getElementById('pfEmailBtn');
  err.classList.add('hidden');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { err.textContent = 'صيغة البريد الإلكتروني غير صحيحة'; err.classList.remove('hidden'); return; }
  if (!pass) { err.textContent = 'أدخل كلمة المرور الحالية'; err.classList.remove('hidden'); return; }
  btn.disabled = true;
  const r = await supabaseClient.functions.invoke('update-my-account', { body: { action: 'change_email', current_password: pass, new_email: email } });
  btn.disabled = false;
  if (r.error || (r.data && r.data.ok === false)) { err.textContent = await fnError(r); err.classList.remove('hidden'); return; }
  session.email = email; await supabaseClient.auth.refreshSession();
  closeModal();
  ['pfEmailCur'].forEach((id) => { const el = document.getElementById(id); if (el) el.value = email; });
  const line = document.getElementById('pfEmailLine'); if (line) line.textContent = email;
  toast('تم تغيير البريد. استخدمه في تسجيل الدخول القادم');
}
