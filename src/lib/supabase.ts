import { createClient, type SupabaseClient } from '@supabase/supabase-js'

/** Which data and auth backend the app uses. Set VITE_DATA_BACKEND in .env. */
export const BACKEND: 'local' | 'supabase' = import.meta.env.VITE_DATA_BACKEND === 'supabase' ? 'supabase' : 'local'

let client: SupabaseClient | null = null

function connect(auth: NonNullable<Parameters<typeof createClient>[2]>['auth']): SupabaseClient {
  const url = import.meta.env.VITE_SUPABASE_URL
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (!url || !key) {
    throw new Error('VITE_DATA_BACKEND=supabase needs VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.')
  }
  return createClient(url, key, { auth })
}

/** The shared Supabase client. Created on first use, so local mode never needs the keys. */
export function getSupabase(): SupabaseClient {
  return (client ??= connect({
    storage: typeof window !== 'undefined' ? window.sessionStorage : undefined,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  }))
}

/**
 * A throwaway client for a password-reset link. Its session is held in memory only and no other
 * client or tab hears of it, so a recovery session can never sign the app in.
 */
export function createRecoveryClient(): SupabaseClient {
  return connect({ storageKey: 'sb-recovery', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false })
}

/**
 * Remove old Supabase sessions stored in localStorage before the switch to
 * sessionStorage-only auth so returning visitors must sign in explicitly.
 */
export function clearLegacySupabaseSessions(): void {
  if (typeof window === 'undefined') return
  try {
    const keys: string[] = []
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i)
      if (key?.startsWith('sb-') && key.endsWith('-auth-token')) keys.push(key)
    }
    for (const key of keys) window.localStorage.removeItem(key)
  } catch {
    // Ignore storage access errors in restricted environments.
  }
}
