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

  try {
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim()
    const url = Deno.env.get('SUPABASE_URL')
    const anon = Deno.env.get('SUPABASE_ANON_KEY')
    const service = Deno.env.get('sUPABASE_SERVICE_ROLE_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!token || !url || !anon || !service) return json({ ok: false, error: 'Supabase settings are incomplete in the Edge Function' }, 500)

    const caller = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } } })
    const admin = createClient(url, service)
    const { data: authData, error: authError } = await caller.auth.getUser(token)
    if (authError || !authData.user) return json({ ok: false, error: 'Login required' }, 401)

    const { data: manager, error: managerError } = await admin.from('profiles').select('id,company_id,role').eq('id', authData.user.id).maybeSingle()
    if (managerError) throw new Error(managerError.message)
    if (!manager || manager.role !== 'manager' || !manager.company_id) return json({ ok: false, error: 'Managers only' }, 403)

    let body: Record<string, unknown>
    try { body = await req.json() } catch { return json({ ok: false, error: 'Invalid request body' }, 400) }
    const employeeId = String(body.employee_id || '')
    if (!/^[0-9a-f-]{36}$/i.test(employeeId)) return json({ ok: false, error: 'employee_id is required' }, 400)

    const { data: employee, error: empError } = await admin.from('employees').select('id,company_id,profile_id,email,phone,full_name').eq('id', employeeId).maybeSingle()
    if (empError) throw new Error(empError.message)
    if (!employee || employee.company_id !== manager.company_id) return json({ ok: false, error: 'Employee not found' }, 404)
    if (!employee.profile_id) return json({ ok: false, error: 'This employee has no login account' }, 400)
    if (employee.profile_id === manager.id) return json({ ok: false, error: 'Use your own profile page to change your password' }, 400)

    const { data: target } = await admin.from('profiles').select('role,email').eq('id', employee.profile_id).maybeSingle()
    if (target?.role === 'manager') return json({ ok: false, error: 'Managers cannot be reset from here' }, 403)

    const { data: existingUser, error: getUserError } = await admin.auth.admin.getUserById(employee.profile_id)
    if (getUserError || !existingUser?.user) return json({ ok: false, error: 'Login account not found' }, 404)

    const password = temporaryPassword()
    const { error: updateError } = await admin.auth.admin.updateUserById(employee.profile_id, {
      password,
      user_metadata: { ...(existingUser.user.user_metadata || {}), must_change_password: true },
    })
    if (updateError) throw new Error(updateError.message)

    const loginEmail = existingUser.user.email || employee.email || target?.email || ''
    return json({ ok: true, login_email: loginEmail, temporary_password: password, phone: employee.phone || null, name: employee.full_name })
  } catch (error) {
    console.error('reset-employee-password error', error)
    return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, 500)
  }
})
