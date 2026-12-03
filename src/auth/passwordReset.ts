/** "Forgot password" against Supabase Auth. Nothing here logs or stores a token or a password. */
import { INVALID_LINK_MESSAGE, OFFLINE_MESSAGE, resetReply, WAIT_MESSAGE } from '../lib/reset'
import { createRecoveryClient, getSupabase } from '../lib/supabase'

export interface Recovery {
  /** The account of a good link, or why the link cannot be used. */
  ready: Promise<{ email: string } | { problem: string }>
  /** Saves the password and ends the recovery session. Throws with a message to show. */
  setPassword(password: string): Promise<void>
}

/** Spends the one-time token. Call once per page load: a second call would find it used. */
export function startRecovery(tokenHash: string): Recovery {
  const sb = createRecoveryClient()
  const ready: Recovery['ready'] = sb.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' }).then(
    ({ data, error }) => {
      // No answer or too many tries says nothing about the link, which may still be good.
      if (error?.status === 0) return { problem: `${OFFLINE_MESSAGE} Then open the link from the email again.` }
      if (error?.status === 429) return { problem: `${WAIT_MESSAGE} Then open the link from the email again.` }
      if (error || !data.user) return { problem: INVALID_LINK_MESSAGE }
      return { email: data.user.email ?? '' }
    },
    () => ({ problem: INVALID_LINK_MESSAGE }),
  )
  return {
    ready,
    async setPassword(password) {
      const { error } = await sb.auth.updateUser({ password })
      if (error) {
        throw new Error(error.code === 'weak_password' ? `The new password is too weak. ${error.message}` : error.message)
      }
      // The password is saved, so a failed sign-out must not report failure.
      await sb.auth.signOut({ scope: 'local' }).catch(() => {})
    },
  }
}

/** Asks for a reset email and returns the message to show. */
export async function sendResetLink(email: string): Promise<string> {
  try {
    const { error } = await getSupabase().auth.resetPasswordForEmail(email.trim())
    return resetReply(error)
  } catch {
    return OFFLINE_MESSAGE
  }
}
