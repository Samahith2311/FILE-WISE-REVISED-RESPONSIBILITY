/**
 * The rules of "Manage people", shared by the manage-users Edge Function and the local
 * demo, so both refuse the same things. No Deno or browser APIs here.
 */
export type PersonRole = 'viewer' | 'admin' | 'super_admin'
/** The roles the app can give. super_admin is set only by SQL. */
export type GivenRole = 'viewer' | 'admin'

export interface Person {
  id: string
  name: string
  email: string
  role: PersonRole
  facultyId: string | null
  facultyName: string | null
}

export type PeopleRequest =
  | { action: 'list' }
  /** facultyId null: create a faculty entry from the name. */
  | { action: 'add'; name: string; email: string; password: string; role: GivenRole; facultyId: string | null }
  | { action: 'setRole'; id: string; role: GivenRole }
  | { action: 'resetPassword'; id: string; password: string }
  | { action: 'remove'; id: string }

export interface PeopleResult {
  /** Set for "list". */
  people?: Person[]
  /** The change was made, but something after it was not. */
  warning?: string
}

export interface PeopleBackend {
  profile(id: string): Promise<{ name: string; role: PersonRole } | null>
  list(): Promise<Person[]>
  facultyName(id: string): Promise<string | null>
  /** Creates a confirmed sign-in account and returns its id. Refuses a used email. */
  createUser(email: string, password: string): Promise<string>
  createFaculty(name: string): Promise<string>
  deleteFaculty(id: string): Promise<void>
  createProfile(id: string, name: string, role: GivenRole, facultyId: string): Promise<void>
  setRole(id: string, role: GivenRole): Promise<void>
  setPassword(id: string, password: string): Promise<void>
  deleteUser(id: string): Promise<void>
  log(who: string, what: string): Promise<void>
}

export class PeopleError extends Error {
  readonly status: number
  constructor(message: string, status = 400) {
    super(message)
    this.name = 'PeopleError'
    this.status = status
  }
}

export const MIN_PERSON_PASSWORD = 8
/** bcrypt reads no further, and Supabase refuses longer ones. */
const MAX_PASSWORD = 72

export const ROLE_NAMES: Record<PersonRole, string> = { viewer: 'viewer', admin: 'admin', super_admin: 'SuperSan' }

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

function cleanName(value: unknown): string {
  const name = text(value).replace(/\s+/g, ' ').trim()
  if (!name) throw new PeopleError('Enter a name.')
  if (name.length > 100) throw new PeopleError('The name is too long (100 characters at most).')
  return name
}

function cleanEmail(value: unknown): string {
  const email = text(value).trim().toLowerCase()
  if (email.length > 254 || !/^[^\s@,<>"]+@[^\s@,<>"]+\.[^\s@,<>"]+$/.test(email)) {
    throw new PeopleError('Enter a valid email address.')
  }
  return email
}

function cleanPassword(value: unknown): string {
  const password = text(value)
  if (password.length < MIN_PERSON_PASSWORD) throw new PeopleError(`The password needs at least ${MIN_PERSON_PASSWORD} characters.`)
  if (password.length > MAX_PASSWORD) throw new PeopleError(`The password can be at most ${MAX_PASSWORD} characters.`)
  return password
}

function givenRole(value: unknown): GivenRole {
  if (value === 'viewer' || value === 'admin') return value
  throw new PeopleError('The role must be viewer or admin.')
}

/** Runs one request for the signed-in caller. `body` comes from the client and is not trusted. */
export async function managePeople(backend: PeopleBackend, callerId: string, body: unknown): Promise<PeopleResult> {
  const caller = await backend.profile(callerId)
  if (caller?.role !== 'super_admin') throw new PeopleError(`Only a ${ROLE_NAMES.super_admin} can manage people.`, 403)
  const request = (body ?? {}) as Record<string, unknown>

  /** The change is already made when this runs, so a failure is reported, not thrown. */
  const done = async (what: string): Promise<PeopleResult> => {
    try {
      await backend.log(caller.name, what)
      return {}
    } catch {
      return { warning: 'The change was made, but it could not be written to the activity log.' }
    }
  }

  /** The account a change is aimed at. Super admins are never a target, the caller included. */
  const target = async () => {
    const id = text(request.id)
    if (id === callerId) throw new PeopleError('You cannot change or remove your own account here.', 403)
    const person = id ? await backend.profile(id) : null
    if (!person) throw new PeopleError('Account not found.', 404)
    if (person.role === 'super_admin') throw new PeopleError(`${ROLE_NAMES.super_admin} accounts can only be changed in the database.`, 403)
    return { id, ...person }
  }

  switch (request.action) {
    case 'list':
      return { people: await backend.list() }

    case 'add': {
      const name = cleanName(request.name)
      const email = cleanEmail(request.email)
      const password = cleanPassword(request.password)
      const role = givenRole(request.role)
      const existing = text(request.facultyId) || null
      let linkedTo = ''
      if (existing) {
        const faculty = await backend.facultyName(existing)
        if (faculty === null) throw new PeopleError('That faculty member was not found.', 404)
        const holder = (await backend.list()).find((p) => p.facultyId === existing)
        if (holder) throw new PeopleError(`${faculty} is already linked to the account of ${holder.name}.`, 409)
        linkedTo = faculty
      }
      const id = await backend.createUser(email, password)
      let created: string | null = null
      try {
        if (!existing) created = await backend.createFaculty(name)
        await backend.createProfile(id, name, role, existing ?? created!)
      } catch (e) {
        // No half-made accounts: take back what was just created.
        if (created) await backend.deleteFaculty(created)
        await backend.deleteUser(id)
        throw e
      }
      return done(`Added account ${name} as ${role}, ${existing ? `linked to faculty ${linkedTo}` : 'with a new faculty entry'}`)
    }

    case 'setRole': {
      const role = givenRole(request.role)
      const person = await target()
      if (person.role === role) return {}
      await backend.setRole(person.id, role)
      return done(`Changed the role of ${person.name} from ${ROLE_NAMES[person.role]} to ${role}`)
    }

    case 'resetPassword': {
      const password = cleanPassword(request.password)
      const person = await target()
      await backend.setPassword(person.id, password)
      return done(`Reset the password of ${person.name}`)
    }

    case 'remove': {
      const person = await target()
      await backend.deleteUser(person.id)
      return done(`Removed account ${person.name}`)
    }

    default:
      throw new PeopleError('Unknown action.')
  }
}
