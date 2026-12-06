import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.119.0'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
}

// Lets a signed-in user change his own e-mail or password. The current password must be re-entered.
// No e-mail is sent, so it works without any SMTP provider.
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ ok: false, error: 'POST only' }, 405)

  try {
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim()
    const url = Deno.env.get('SUPABASE_URL')
    const anon = Deno.env.get('SUPABASE_ANON_KEY')
    const service = Deno.env.get('sUPABASE_SERVICE_ROLE_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!token || !url || !anon || !service) return json({ ok: false, error: 'إعدادات الخادم غير مكتملة' }, 500)

    const caller = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } } })
    const admin = createClient(url, service)
    const { data: authData, error: authError } = await caller.auth.getUser(token)
    const user = authData?.user
    if (authError || !user || !user.email) return json({ ok: false, error: 'يجب تسجيل الدخول' }, 401)

    let body: Record<string, unknown>
    try { body = await req.json() } catch { return json({ ok: false, error: 'بيانات الطلب غير صالحة' }, 400) }
    const action = String(body.action || '')
    const currentPassword = String(body.current_password || '')
    if (!currentPassword) return json({ ok: false, error: 'أدخل كلمة المرور الحالية' }, 400)

    // re-authenticate with the current password
    const verifier = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } })
    const { error: signInError } = await verifier.auth.signInWithPassword({ email: user.email, password: currentPassword })
    if (signInError) return json({ ok: false, error: 'كلمة المرور الحالية غير صحيحة' }, 403)

    if (action === 'change_email') {
      const newEmail = String(body.new_email || '').trim().toLowerCase()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) return json({ ok: false, error: 'صيغة البريد الإلكتروني غير صحيحة' }, 400)
      if (newEmail === user.email.toLowerCase()) return json({ ok: false, error: 'هذا هو بريدك الحالي بالفعل' }, 400)
      const { error: updateError } = await admin.auth.admin.updateUserById(user.id, { email: newEmail, email_confirm: true })
      if (updateError) {
        const dup = /already|exist|registered|unique|duplicate/i.test(updateError.message)
        return json({ ok: false, error: dup ? 'هذا البريد مستخدم من حساب آخر' : updateError.message }, dup ? 409 : 500)
      }
      await admin.from('profiles').update({ email: newEmail }).eq('id', user.id)
      await admin.from('employees').update({ email: newEmail }).eq('profile_id', user.id)
      return json({ ok: true, email: newEmail })
    }

    if (action === 'change_password') {
      const newPassword = String(body.new_password || '')
      if (newPassword.length < 8) return json({ ok: false, error: 'كلمة المرور الجديدة يجب ألا تقل عن 8 أحرف' }, 400)
      if (newPassword === currentPassword) return json({ ok: false, error: 'كلمة المرور الجديدة مطابقة للحالية' }, 400)
      const { error: updateError } = await admin.auth.admin.updateUserById(user.id, {
        password: newPassword,
        user_metadata: { ...(user.user_metadata || {}), must_change_password: false },
      })
      if (updateError) return json({ ok: false, error: updateError.message }, 500)
      return json({ ok: true })
    }

    return json({ ok: false, error: 'Unknown action' }, 400)
  } catch (error) {
    console.error('update-my-account error', error)
    return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, 500)
  }
})
