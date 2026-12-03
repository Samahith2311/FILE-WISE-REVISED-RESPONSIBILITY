/** The page behind an emailed reset link. The passwords live only in this component's state. */
import { useEffect, useState, type FormEvent } from 'react'
import type { Recovery } from '../auth/passwordReset'
import { MIN_PASSWORD, passwordProblem } from '../lib/password'
import { AuthCard, fieldClass, FormError, linkClass, submitClass } from './LoginScreen'

export type ResetExit = 'login' | 'forgot' | 'updated'

export function ResetPassword({ recovery, onExit }: { recovery: Recovery; onExit: (to: ResetExit) => void }) {
  const [link, setLink] = useState<Awaited<Recovery['ready']> | null>(null)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    void recovery.ready.then(setLink)
  }, [recovery])

  if (!link) {
    return (
      <AuthCard>
        <p role="status" className="mt-7 text-center text-sm">
          Checking your reset link
        </p>
      </AuthCard>
    )
  }

  if ('problem' in link) {
    return (
      <AuthCard>
        <div className="mt-7 space-y-4">
          <FormError>{link.problem}</FormError>
          <button type="button" className={submitClass} onClick={() => onExit('forgot')}>
            Back to Forgot password
          </button>
        </div>
      </AuthCard>
    )
  }

  const { email } = link

  async function submit(e: FormEvent) {
    e.preventDefault()
    // No current password or display name is known here; the length and email rules still apply.
    const problem = passwordProblem(password, '', '', email)
    if (problem) return setError(problem)
    if (password !== confirm) return setError('The new password and its confirmation do not match.')
    setBusy(true)
    setError('')
    try {
      await recovery.setPassword(password)
      onExit('updated')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The password could not be changed.')
      setBusy(false)
    }
  }

  const field = (label: string, value: string, set: (v: string) => void, hint?: string) => (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold">{label}</span>
      <input
        className={fieldClass}
        type={show ? 'text' : 'password'}
        value={value}
        onChange={(e) => set(e.target.value)}
        autoComplete="new-password"
        required
      />
      {hint && <span className="mt-1 block text-xs text-slate-ink">{hint}</span>}
    </label>
  )

  return (
    <AuthCard>
      <form onSubmit={submit} className="mt-7 space-y-4">
        <h2 className="text-lg font-semibold">Set a new password</h2>
        {/* Lets a password manager file the new password under the right account. */}
        <input type="email" autoComplete="username" value={email} readOnly hidden />
        {field('New password', password, setPassword, `At least ${MIN_PASSWORD} characters.`)}
        {field('Confirm new password', confirm, setConfirm)}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
          Show passwords
        </label>
        {error && <FormError>{error}</FormError>}
        <button type="submit" disabled={busy} className={submitClass}>
          {busy ? 'Saving' : 'Set password'}
        </button>
      </form>
      <button type="button" className={linkClass} disabled={busy} onClick={() => onExit('login')}>
        Back to login
      </button>
    </AuthCard>
  )
}
