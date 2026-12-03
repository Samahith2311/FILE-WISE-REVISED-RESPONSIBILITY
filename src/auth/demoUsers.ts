/**
 * The demo accounts of local mode, without passwords (those stay in mockAuth.ts, which the
 * Supabase build leaves out). "Manage people" changes this list in memory, so a refresh
 * brings back these four.
 */
import type { User } from '../types'

export interface DemoUser extends User {
  /** What the built-in accounts sign in with. Added people sign in with their email. */
  username: string
  email: string
}

const demo = (id: string, username: string, name: string, role: User['role']): DemoUser => ({
  id,
  username,
  email: `${username}@example.test`,
  name,
  role,
})

export const demoUsers: DemoUser[] = [
  demo('u-super', 'superadmin', 'Department head', 'super_admin'),
  demo('u-admin', 'admin', 'Department admin', 'admin'),
  demo('u-viewer1', 'viewer1', 'Viewer one', 'viewer'),
  demo('u-viewer2', 'viewer2', 'Viewer two', 'viewer'),
]
