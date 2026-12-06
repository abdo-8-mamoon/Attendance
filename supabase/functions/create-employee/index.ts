import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.119.0'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
}

function temporaryPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#'
  const bytes = new Uint8Array(12)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => chars[b % chars.length]).join('')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ ok: false, error: 'POST only' }, 405)

  let createdUserId: string | null = null
  let profileCreated = false
  const url = Deno.env.get('SUPABASE_URL')
  const service = Deno.env.get('sUPABASE_SERVICE_ROLE_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

  try {
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim()
    const anon = Deno.env.get('SUPABASE_ANON_KEY')
    if (!token || !url || !anon || !service) return json({ ok: false, error: 'إعدادات Supabase غير مكتملة داخل Edge Function' }, 500)

    const caller = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } } })
    const admin = createClient(url, service)
    const { data: authData, error: authError } = await caller.auth.getUser(token)
    if (authError || !authData.user) return json({ ok: false, error: 'يجب تسجيل الدخول' }, 401)

    const { data: manager, error: managerError } = await admin.from('profiles').select('id,company_id,role,full_name').eq('id', authData.user.id).maybeSingle()
    if (managerError) throw new Error(`تعذر قراءة بيانات المدير: ${managerError.message}`)
    if (!manager || manager.role !== 'manager') return json({ ok: false, error: 'المدير فقط يستطيع إضافة الموظفين' }, 403)
    if (!manager.company_id) throw new Error('حساب المدير غير مرتبط بشركة')

    let body: Record<string, unknown>
    try { body = await req.json() } catch { return json({ ok: false, error: 'بيانات الطلب غير صالحة' }, 400) }

    const email = String(body.email || '').trim().toLowerCase()
    const fullName = String(body.full_name || '').trim()
    if (!email || !fullName) return json({ ok: false, error: 'اسم الموظف والبريد الإلكتروني مطلوبان' }, 400)
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ ok: false, error: 'صيغة البريد الإلكتروني غير صحيحة' }, 400)

    const salary = Number(body.salary || 0)
    if (!Number.isFinite(salary) || salary < 0) return json({ ok: false, error: 'قيمة الراتب غير صالحة' }, 400)

    const { data: existing, error: existingError } = await admin.from('employees').select('id').eq('company_id', manager.company_id).ilike('email', email).maybeSingle()
    if (existingError) throw new Error(`تعذر فحص البريد الحالي: ${existingError.message}`)
    if (existing) return json({ ok: false, error: 'يوجد موظف مسجل بهذا البريد بالفعل' }, 409)

    const password = temporaryPassword()
    const code = `WF-${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 90 + 10)}`
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email, password, email_confirm: true,
      user_metadata: { full_name: fullName, company_id: manager.company_id, must_change_password: true },
    })
    if (createError || !created.user) {
      const msg = createError?.message || 'تعذر إنشاء حساب Authentication'
      const duplicate = /already|exist|registered|unique|duplicate/i.test(msg)
      return json({ ok: false, error: duplicate ? 'هذا البريد مستخدم بالفعل' : msg }, duplicate ? 409 : 500)
    }
    createdUserId = created.user.id

    const { error: profileError } = await admin.from('profiles').insert({ id: createdUserId, company_id: manager.company_id, full_name: fullName, email, role: 'employee' })
    if (profileError) throw new Error(`تعذر حفظ profile: ${profileError.message}`)
    profileCreated = true

    const { data: employee, error: employeeError } = await admin.from('employees').insert({
      company_id: manager.company_id, profile_id: createdUserId, employee_code: code, full_name: fullName, email,
      phone: body.phone || null, department: body.department || null, job_title: body.job_title || null,
      salary, join_date: body.join_date || null, status: 'active',
      can_create_missions: body.can_create_missions === true,
    }).select().single()
    if (employeeError) throw new Error(`تعذر حفظ الموظف: ${employeeError.message}`)

    // The temporary password is shown to the manager once in this response; it is never stored.
    return json({ ok: true, employee, login_email: email, temporary_password: password, employee_code: code })
  } catch (error) {
    if (createdUserId && url && service) {
      try {
        const admin = createClient(url, service)
        if (profileCreated) { await admin.from('employees').delete().eq('profile_id', createdUserId); await admin.from('profiles').delete().eq('id', createdUserId) }
        await admin.auth.admin.deleteUser(createdUserId)
      } catch (cleanupError) { console.error('cleanup error', cleanupError) }
    }
    console.error('create-employee error', error)
    return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, 500)
  }
})
