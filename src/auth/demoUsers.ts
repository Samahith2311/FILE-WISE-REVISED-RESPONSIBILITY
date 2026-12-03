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

// A plain literal: a helper call here would keep the list in the Supabase build.
export const demoUsers: DemoUser[] = [
  { id: 'u-super', username: 'superadmin', email: 'superadmin@example.test', name: 'Department head', role: 'super_admin' },
  { id: 'u-admin', username: 'admin', email: 'admin@example.test', name: 'Department admin', role: 'admin' },
  { id: 'u-viewer1', username: 'viewer1', email: 'viewer1@example.test', name: 'Viewer one', role: 'viewer' },
  { id: 'u-viewer2', username: 'viewer2', email: 'viewer2@example.test', name: 'Viewer two', role: 'viewer' },
]
