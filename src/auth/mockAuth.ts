/**
 * MOCK AUTH. NOT SECURE. FOR LOCAL DEVELOPMENT ONLY.
 *
 * Hardcoded accounts, checked in the browser. The deployed app uses Supabase Auth instead
 * (see src/auth/index.ts and README.md), with row-level security: signed-in users read,
 * admins write.
 *
 * The session is kept in sessionStorage, so each browser tab can sign in as a
 * different account (handy for watching viewer tabs update live).
 */
import type { User } from '../types'
import type { AuthService } from './AuthService'
import { demoUsers, type DemoUser } from './demoUsers'

/** By user id. "Manage people" adds, resets and removes entries, in memory only. */
export const PASSWORDS: Record<string, string> = {
  'u-super': 'super123',
  'u-admin': 'admin123',
  'u-viewer1': 'view123',
  'u-viewer2': 'view123',
}

/** Shown on the login screen in development builds only. */
export const DEMO_ACCOUNTS = /* @__PURE__ */ demoUsers.map(({ id, username }) => ({ username, password: PASSWORDS[id]! }))

const SESSION_KEY = 'dept-files:session'

function toUser({ id, name, role }: DemoUser): User {
  return { id, name, role }
}

export class MockAuth implements AuthService {
  private user: User | null = null
  private readonly listeners = new Set<(user: User | null) => void>()

  constructor() {
    try {
      const id = sessionStorage.getItem(SESSION_KEY)
      const account = demoUsers.find((a) => a.id === id)
      this.user = account ? toUser(account) : null
    } catch {
      this.user = null
    }
  }

  current(): User | null {
    return this.user
  }

  async signIn(username: string, password: string): Promise<User> {
    const typed = username.trim().toLowerCase()
    const account = demoUsers.find((a) => (a.username === typed || a.email === typed) && PASSWORDS[a.id] === password)
    if (!account) throw new Error('Wrong username or password.')
    this.user = toUser(account)
    sessionStorage.setItem(SESSION_KEY, account.id)
    this.emit()
    return this.user
  }

  async signOut(): Promise<void> {
    this.user = null
    sessionStorage.removeItem(SESSION_KEY)
    this.emit()
  }

  onChange(listener: (user: User | null) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private emit() {
    for (const l of this.listeners) l(this.user)
  }
}
