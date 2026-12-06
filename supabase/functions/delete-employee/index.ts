import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.119.0'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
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

    const { data: employee, error: empError } = await admin.from('employees').select('id,company_id,profile_id').eq('id', employeeId).maybeSingle()
    if (empError) throw new Error(empError.message)
    if (!employee || employee.company_id !== manager.company_id) return json({ ok: false, error: 'Employee not found' }, 404)
    if (employee.profile_id === manager.id) return json({ ok: false, error: 'You cannot delete your own account' }, 400)

    if (employee.profile_id) {
      const { data: target } = await admin.from('profiles').select('role').eq('id', employee.profile_id).maybeSingle()
      if (target?.role === 'manager') return json({ ok: false, error: 'Managers cannot be deleted from here' }, 403)
    }

    // 1) database: attendance, leaves, payroll, missions, tasks, documents, recognitions, notifications, employee row ...
    const { data: purged, error: purgeError } = await admin.rpc('purge_employee', { p_employee: employee.id, p_profile: employee.profile_id })
    if (purgeError) throw new Error(purgeError.message)

    // 2) storage files (profile photo, leave attachments, mission photos) - only the Storage API can delete files
    const files = ((purged as { files?: { bucket: string; name: string }[] } | null)?.files || [])
    const byBucket: Record<string, string[]> = {}
    for (const f of files) (byBucket[f.bucket] ||= []).push(f.name)
    let filesFailed = 0
    for (const [bucket, names] of Object.entries(byBucket)) {
      const { error } = await admin.storage.from(bucket).remove(names)
      if (error) { filesFailed += names.length; console.error('storage remove failed', bucket, error.message) }
    }

    // 3) the login account itself (also removes the profile row)
    let authDeleted = true
    if (employee.profile_id) {
      const { error: delUserError } = await admin.auth.admin.deleteUser(employee.profile_id)
      if (delUserError && !/not found/i.test(delUserError.message)) { authDeleted = false; console.error('deleteUser error', delUserError.message) }
    }

    return json({ ok: true, files_removed: files.length - filesFailed, files_failed: filesFailed, auth_deleted: authDeleted })
  } catch (error) {
    console.error('delete-employee error', error)
    return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, 500)
  }
})
