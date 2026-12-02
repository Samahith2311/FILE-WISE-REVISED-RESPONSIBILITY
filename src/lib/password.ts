export const MIN_PASSWORD = 8

/** Why `next` cannot be the new password, or null when it can. The server may still refuse it as weak. */
export function passwordProblem(next: string, current: string, name: string, email: string): string | null {
  if (next.length < MIN_PASSWORD) return `The new password needs at least ${MIN_PASSWORD} characters.`
  if (next === current) return 'The new password must differ from the current one.'
  const typed = next.trim().toLowerCase()
  if ([name, email.split('@')[0]!].some((s) => s.trim().toLowerCase() === typed)) {
    return 'The new password must not be your name or the first part of your email.'
  }
  return null
}
