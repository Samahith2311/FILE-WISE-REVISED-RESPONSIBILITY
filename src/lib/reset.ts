/** Pure rules for "Forgot password". No Supabase import, so scripts/check_reset.ts can run them. */

export const NEUTRAL_MESSAGE = 'If this email has an account, a reset link has been sent. It is valid for 1 hour.'
export const WAIT_MESSAGE = 'Please wait a few minutes and try again.'
export const OFFLINE_MESSAGE = 'Could not reach the server. Check your connection and try again.'
export const INVALID_LINK_MESSAGE = 'This reset link is invalid or has expired'
export const UPDATED_MESSAGE = 'Password updated. Please log in with your new password.'
export const COOLDOWN_SECONDS = 60

/** The token of an emailed reset link, from a query string; null when it is not one. */
export function parseResetLink(search: string): { tokenHash: string } | null {
  const query = new URLSearchParams(search)
  const tokenHash = query.get('token_hash')
  return query.get('type') === 'recovery' && tokenHash ? { tokenHash } : null
}

export function isEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
}

/**
 * What to show after asking for a link. Every other server error gets the neutral message,
 * because some happen only for registered emails.
 */
export function resetReply(error: { status?: number; code?: string } | null): string {
  if (error?.status === 429 || error?.code?.endsWith('_rate_limit')) return WAIT_MESSAGE
  // Status 0: the request never got an answer.
  if (error?.status === 0) return OFFLINE_MESSAGE
  return NEUTRAL_MESSAGE
}

/** Whole seconds until another link may be asked for. */
export function cooldownLeft(sentAt: number | null, now: number): number {
  return sentAt === null ? 0 : Math.max(0, Math.ceil((sentAt + COOLDOWN_SECONDS * 1000 - now) / 1000))
}
