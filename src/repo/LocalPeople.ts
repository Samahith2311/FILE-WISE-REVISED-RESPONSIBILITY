/**
 * "Manage people" for the local demo: the same rules as the Edge Function, on the demo
 * accounts in memory. A refresh brings the built-in accounts back.
 */
import { PeopleError, type PeopleBackend } from '../../supabase/functions/_shared/people.ts'
import { demoUsers } from '../auth/demoUsers'
import { PASSWORDS } from '../auth/mockAuth'
import type { User } from '../types'
import { repo } from './index'
import type { LocalRepo } from './LocalRepo'
import { sarRepo } from './sar'

const find = (id: string) => demoUsers.find((u) => u.id === id)

export function localPeople(actor: User): PeopleBackend {
  const faculty = async () => (await repo.load()).faculty
  return {
    async profile(id) {
      const user = find(id)
      return user ? { name: user.name, role: user.role } : null
    },
    async list() {
      const [accounts, people] = await Promise.all([sarRepo.listAccounts(actor), faculty()])
      return demoUsers.map((u) => {
        const facultyId = accounts.find((a) => a.userId === u.id)?.facultyId ?? null
        const facultyName = people.find((f) => f.id === facultyId)?.name ?? null
        return { id: u.id, name: u.name, email: u.email, role: u.role, facultyId, facultyName }
      })
    },
    async facultyName(id) {
      return (await faculty()).find((f) => f.id === id)?.name ?? null
    },
    async createUser(email, password) {
      if (demoUsers.some((u) => u.email === email)) throw new PeopleError('An account with this email already exists.', 409)
      const id = crypto.randomUUID()
      // The name and role arrive with createProfile.
      demoUsers.push({ id, username: email, email, name: '', role: 'viewer' })
      PASSWORDS[id] = password
      return id
    },
    async createFaculty(name) {
      return (await repo.addFaculty(name, '', actor)).id
    },
    // Only for rolling back a failed add. The demo keeps the entry: it has no faculty delete.
    async deleteFaculty() {},
    async createProfile(id, name, role, facultyId) {
      Object.assign(find(id)!, { name, role })
      await sarRepo.setAccountFaculty(id, facultyId, actor)
    },
    async setRole(id, role) {
      find(id)!.role = role
    },
    async setPassword(id, password) {
      PASSWORDS[id] = password
    },
    async deleteUser(id) {
      await sarRepo.setAccountFaculty(id, null, actor)
      const index = demoUsers.findIndex((u) => u.id === id)
      if (index >= 0) demoUsers.splice(index, 1)
      delete PASSWORDS[id]
    },
    async log(_who, what) {
      await (repo as LocalRepo).logAction(what, actor)
    },
  }
}
