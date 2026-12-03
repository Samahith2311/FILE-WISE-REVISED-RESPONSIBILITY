/**
 * The rules of "Manage people" (supabase/functions/_shared/people.ts), which the Edge
 * Function and the local demo share, on an in-memory backend.
 * Run: npm run check:people
 */
import assert from 'node:assert/strict'
import { managePeople, PeopleError, type PeopleBackend, type Person } from '../supabase/functions/_shared/people.ts'

const person = (id: string, name: string, role: Person['role'], facultyId: string | null = null): Person => ({
  id,
  name,
  role,
  email: `${id}@example.test`,
  facultyId,
  facultyName: null,
})

let people: Person[] = []
let faculty = new Map<string, string>()
let writes: string[] = []
let log: string[] = []
let failProfile = false

const reset = () => {
  people = [person('head', 'Head', 'super_admin'), person('head2', 'Head two', 'super_admin'), person('adm', 'Asha', 'admin'), person('tea', 'Tara', 'viewer', 'f1')]
  faculty = new Map([['f1', 'Tara'], ['f2', 'Ravi']])
  writes = []
  log = []
  failProfile = false
}

const backend: PeopleBackend = {
  profile: async (id) => people.find((p) => p.id === id) ?? null,
  list: async () => people,
  facultyName: async (id) => faculty.get(id) ?? null,
  createUser: async (email) => {
    if (people.some((p) => p.email === email)) throw new PeopleError('An account with this email already exists.', 409)
    writes.push('createUser')
    return 'new'
  },
  createFaculty: async (name) => {
    writes.push(`createFaculty ${name}`)
    return 'f3'
  },
  deleteFaculty: async (id) => void writes.push(`deleteFaculty ${id}`),
  createProfile: async (id, name, role, facultyId) => {
    if (failProfile) throw new Error('boom')
    writes.push(`createProfile ${id} ${name} ${role} ${facultyId}`)
  },
  setRole: async (id, role) => void writes.push(`setRole ${id} ${role}`),
  setPassword: async (id) => void writes.push(`setPassword ${id}`),
  deleteUser: async (id) => void writes.push(`deleteUser ${id}`),
  log: async (who, what) => void log.push(`${who}: ${what}`),
}

const run = (body: unknown, caller = 'head') => managePeople(backend, caller, body)
const refused = async (body: unknown, status: number, caller = 'head') => {
  await assert.rejects(run(body, caller), (e: unknown) => e instanceof PeopleError && e.status === status, JSON.stringify(body))
  assert.deepEqual([writes, log], [[], []], `nothing changes: ${JSON.stringify(body)}`)
}
const add = { action: 'add', name: ' New  Person ', email: 'New@Example.test', password: 'secret-123', role: 'viewer', facultyId: null }

reset()
for (const caller of ['adm', 'tea', 'nobody']) {
  for (const body of [{ action: 'list' }, add, { action: 'remove', id: 'tea' }]) await refused(body, 403, caller)
}
for (const id of ['head', 'head2']) {
  await refused({ action: 'setRole', id, role: 'viewer' }, 403)
  await refused({ action: 'remove', id }, 403)
  await refused({ action: 'resetPassword', id, password: 'secret-123' }, 403)
}
await refused({ ...add, role: 'super_admin' }, 400)
await refused({ action: 'setRole', id: 'tea', role: 'super_admin' }, 400)
await refused({ ...add, password: 'short12' }, 400)
await refused({ ...add, password: 'x'.repeat(73) }, 400)
await refused({ ...add, email: 'not-an-email' }, 400)
await refused({ ...add, name: '   ' }, 400)
await refused({ ...add, email: 'adm@example.test' }, 409)
await refused({ ...add, facultyId: 'f1' }, 409) // already linked to Tara
await refused({ ...add, facultyId: 'f9' }, 404)
await refused({ action: 'resetPassword', id: 'tea', password: '1234567' }, 400)
await refused({ action: 'remove', id: 'ghost' }, 404)
await refused({ action: 'promote' }, 400)
await refused(null, 400)

await run(add)
assert.deepEqual(writes, ['createUser', 'createFaculty New Person', 'createProfile new New Person viewer f3'])
assert.deepEqual(log, ['Head: Added account New Person as viewer, with a new faculty entry'])

reset()
await run({ ...add, role: 'admin', facultyId: 'f2' })
assert.deepEqual(writes, ['createUser', 'createProfile new New Person admin f2'])
assert.deepEqual(log, ['Head: Added account New Person as admin, linked to faculty Ravi'])

reset()
failProfile = true
await assert.rejects(run(add), /boom/)
assert.deepEqual(writes, ['createUser', 'createFaculty New Person', 'deleteFaculty f3', 'deleteUser new'])
assert.deepEqual(log, [])

reset()
await run({ action: 'setRole', id: 'tea', role: 'admin' })
await run({ action: 'setRole', id: 'adm', role: 'admin' }) // no change: not logged
await run({ action: 'resetPassword', id: 'tea', password: 'secret-123' })
await run({ action: 'remove', id: 'adm' })
assert.deepEqual(writes, ['setRole tea admin', 'setPassword tea', 'deleteUser adm'])
assert.deepEqual(log, ['Head: Changed the role of Tara from viewer to admin', 'Head: Reset the password of Tara', 'Head: Removed account Asha'])
assert.ok(!log.join().includes('secret-123'))
assert.equal((await run({ action: 'list' })).people?.length, 4)

console.log('All people-management checks passed.')
