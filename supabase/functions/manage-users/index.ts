/**
 * "Manage people", for super admins only. The service-role key comes from the function's
 * own environment and never leaves it. Rules: ../_shared/people.ts.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.2'
import { managePeople, PeopleError, type PeopleBackend, type PersonRole } from '../_shared/people.ts'

/** The deployed site, and this computer for development. */
const ORIGINS = /^(https:\/\/file-tracking-dashboard\.vercel\.app|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
})

function check<T extends { error: { message: string; code?: string } | null }>(result: T): T {
  if (result.error) throw new Error(`${result.error.code ?? ''} ${result.error.message}`.trim())
  return result
}

const isUuid = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)

const backend: PeopleBackend = {
  async profile(id) {
    // Not a uuid: no such account, rather than a database error.
    if (!isUuid(id)) return null
    const { data } = check(await admin.from('profiles').select('display_name, role').eq('user_id', id).maybeSingle())
    return data ? { name: data.display_name as string, role: data.role as PersonRole } : null
  },

  async list() {
    const emails = new Map<string, string>()
    for (let page = 1; ; page++) {
      const { data } = check(await admin.auth.admin.listUsers({ page, perPage: 1000 }))
      for (const u of data.users) emails.set(u.id, u.email ?? '')
      if (data.users.length < 1000) break
    }
    const profiles = check(await admin.from('profiles').select('user_id, display_name, role, faculty_id').order('display_name'))
    const faculty = check(await admin.from('faculty').select('id, name'))
    const names = new Map((faculty.data ?? []).map((f) => [f.id as string, f.name as string]))
    return (profiles.data ?? []).map((p) => ({
      id: p.user_id as string,
      name: p.display_name as string,
      email: emails.get(p.user_id as string) ?? '',
      role: p.role as PersonRole,
      facultyId: p.faculty_id as string | null,
      facultyName: names.get(p.faculty_id as string) ?? null,
    }))
  },

  async facultyName(id) {
    if (!isUuid(id)) return null
    const { data } = check(await admin.from('faculty').select('name').eq('id', id).maybeSingle())
    return (data?.name as string | undefined) ?? null
  },

  async createUser(email, password) {
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
    if (error) {
      if (error.code === 'email_exists') throw new PeopleError('An account with this email already exists.', 409)
      if (error.code === 'weak_password') throw new PeopleError(`The password is too weak. ${error.message}`)
      throw new Error(`${error.code ?? ''} ${error.message}`)
    }
    return data.user.id
  },

  async createFaculty(name) {
    const { data, error } = await admin.from('faculty').insert({ name }).select('id').single()
    // The name_key index treats "Mr. Sharath" and "Sharath" as one person.
    if (error?.code === '23505') throw new PeopleError(`${name} is already in the faculty list. Choose that entry instead.`, 409)
    if (error) throw new Error(`${error.code} ${error.message}`)
    return data.id as string
  },

  async deleteFaculty(id) {
    check(await admin.from('faculty').delete().eq('id', id))
  },

  async createProfile(id, name, role, facultyId) {
    check(await admin.from('profiles').insert({ user_id: id, display_name: name, role, faculty_id: facultyId }))
  },

  async setRole(id, role) {
    // The filter repeats the rule, in case the account became a super admin just now.
    check(await admin.from('profiles').update({ role }).eq('user_id', id).neq('role', 'super_admin'))
  },

  async setPassword(id, password) {
    const { error } = await admin.auth.admin.updateUserById(id, { password })
    if (error?.code === 'weak_password') throw new PeopleError(`The password is too weak. ${error.message}`)
    if (error) throw new Error(`${error.code ?? ''} ${error.message}`)
  },

  async deleteUser(id) {
    const first = await admin.auth.admin.deleteUser(id)
    if (!first.error) return
    // Auth refuses while the account owns stored files: give up the ownership, then retry.
    check(await admin.rpc('release_storage_objects', { p_user_id: id }))
    check(await admin.auth.admin.deleteUser(id))
  },

  async log(who, what) {
    check(await admin.from('activity_log').insert({ who, what }))
  },
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin') ?? ''
  const headers: Record<string, string> = { 'content-type': 'application/json', vary: 'Origin' }
  if (ORIGINS.test(origin)) {
    headers['access-control-allow-origin'] = origin
    headers['access-control-allow-methods'] = 'POST, OPTIONS'
    headers['access-control-allow-headers'] = 'authorization, apikey, content-type, x-client-info'
  }
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers })

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (req.method !== 'POST') return reply({ error: 'Use POST.' }, 405)

  try {
    const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
    if (!token) return reply({ error: 'Sign in again.' }, 401)
    // Asks Auth, so a forged, expired or signed-out token is refused.
    const { data, error } = await admin.auth.getUser(token)
    if (error || !data.user) return reply({ error: 'Sign in again.' }, 401)
    const body: unknown = await req.json().catch(() => null)
    return reply(await managePeople(backend, data.user.id, body))
  } catch (e) {
    if (e instanceof PeopleError) return reply({ error: e.message }, e.status)
    // The message only: the request body holds a password.
    console.error('manage-users failed:', e instanceof Error ? e.message : String(e))
    return reply({ error: 'Something went wrong. Check the function logs.' }, 500)
  }
})
