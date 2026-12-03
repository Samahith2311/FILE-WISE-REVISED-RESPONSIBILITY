import type { Role } from '../types'

/** viewer < admin < super_admin: a super admin can do everything an admin can. */
export function isAdmin(role: Role | undefined): boolean {
  return role === 'admin' || role === 'super_admin'
}

export function isSuperAdmin(role: Role | undefined): boolean {
  return role === 'super_admin'
}

/** A role read from the database. Anything unknown gets the least access. */
export function toRole(value: unknown): Role {
  return value === 'admin' || value === 'super_admin' ? value : 'viewer'
}
