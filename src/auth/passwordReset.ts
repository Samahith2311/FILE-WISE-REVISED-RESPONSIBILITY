/** "Forgot password" against Supabase Auth. Nothing here logs or stores a token or a password. */
import { OFFLINE_MESSAGE, resetReply } from '../lib/reset'
import { getSupabase } from '../lib/supabase'

/** Asks for a reset email and returns the message to show. */
export async function sendResetLink(email: string): Promise<string> {
  try {
    const { error } = await getSupabase().auth.resetPasswordForEmail(email.trim())
    return resetReply(error)
  } catch {
    return OFFLINE_MESSAGE
  }
}
