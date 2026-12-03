import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { demoLogins } from '../auth/mockAuth'
import { sendResetLink } from '../auth/passwordReset'
import { cooldownLeft, isEmail } from '../lib/reset'
import { BACKEND } from '../lib/supabase'
import { useStore } from '../store'

export const fieldClass =
  'block min-h-11 w-full rounded-xl border border-sand bg-white px-3.5 text-base text-midnight focus-ring-light'
export const submitClass =
  'inline-flex min-h-12 w-full items-center justify-center rounded-full bg-coral font-semibold text-midnight transition-opacity hover:opacity-85 focus-ring-light disabled:cursor-not-allowed disabled:opacity-60'
export const linkClass = 'mx-auto mt-3 block min-h-10 rounded px-2 text-sm text-slate-ink underline hover:text-midnight focus-ring-light'

/** The card every signed-out screen sits in. */
export function AuthCard({ children }: { children: ReactNode }) {
  return (
    <main className="bg-night-glow flex min-h-dvh items-center justify-center px-5 py-5 sm:py-10">
      <div className="w-full max-w-[400px] rounded-[20px] bg-cream p-8 text-midnight shadow-2xl">
        <img src="/brand/dept-files-logo.svg" width={96} height={96} alt="" className="mx-auto size-24" />
        <h1 className="mt-4 text-center text-[28px] font-semibold leading-tight tracking-[-0.01em]">Department Files</h1>
        {children}
      </div>
    </main>
  )
}

export function FormError({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-lg border border-band-red/30 bg-white px-3 py-2 text-sm font-medium text-band-red" role="alert">
      {children}
    </p>
  )
}

export function FormNote({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-lg border border-sand-strong bg-white px-3 py-2 text-sm font-medium" role="status">
      {children}
    </p>
  )
}

/** `forgot` opens on the forgot-password step; `notice` is shown above the sign-in form. */
export function LoginScreen({ forgot: startForgot = false, notice }: { forgot?: boolean; notice?: string }) {
  const { signIn } = useStore()
  const [forgot, setForgot] = useState(startForgot)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await signIn(username, password)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.')
    } finally {
      setBusy(false)
    }
  }

  if (forgot) {
    return (
      <AuthCard>
        <ForgotPassword onBack={() => setForgot(false)} />
      </AuthCard>
    )
  }

  return (
    <AuthCard>
      <form onSubmit={submit} className="mt-7 space-y-4">
        {notice && <FormNote>{notice}</FormNote>}
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold">Email</span>
          <input
            className={fieldClass}
            // The demo accounts are plain names, not addresses.
            type={BACKEND === 'supabase' ? 'email' : 'text'}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            autoFocus
            required
          />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold">Password</span>
          <input
            className={fieldClass}
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </label>
        {error && <FormError>{error}</FormError>}
        <button type="submit" disabled={busy} className={submitClass}>
          {busy ? 'Signing in' : 'Login'}
        </button>
      </form>

      {BACKEND === 'supabase' && (
        <button
          type="button"
          className={linkClass}
          disabled={busy}
          onClick={() => {
            setError(null)
            setForgot(true)
          }}
        >
          Forgot password?
        </button>
      )}

      {import.meta.env.DEV && BACKEND === 'local' && (
        <p className="mt-4 text-center font-mono text-xs text-slate-ink">
          {demoLogins().join(' · ')}
        </p>
      )}
    </AuthCard>
  )
}

// Outside the component, so going back to login and returning does not restart the wait.
// shortcut: a page reload forgets it; Supabase's own rate limit still applies.
let lastSent: number | null = null

function ForgotPassword({ onBack }: { onBack: () => void }) {
  const [email, setEmail] = useState('')
  const [reply, setReply] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const wait = cooldownLeft(lastSent, now)

  useEffect(() => {
    if (!wait) return
    const timer = setTimeout(() => setNow(Date.now()), 1000)
    return () => clearTimeout(timer)
  }, [wait, now])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy || wait) return
    if (!isEmail(email)) return setError('Enter a valid email address.')
    setError('')
    setReply('')
    setBusy(true)
    lastSent = Date.now()
    setReply(await sendResetLink(email))
    setNow(Date.now())
    setBusy(false)
  }

  return (
    <>
      <form onSubmit={submit} className="mt-7 space-y-4">
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold">Email</span>
          <input
            className={fieldClass}
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="username"
            autoFocus
            required
          />
        </label>
        {error && <FormError>{error}</FormError>}
        {reply && <FormNote>{reply}</FormNote>}
        <button type="submit" disabled={busy || wait > 0} className={submitClass}>
          {busy ? 'Sending' : wait ? `Send again in ${wait}s` : 'Send reset link'}
        </button>
      </form>
      <button type="button" className={linkClass} onClick={onBack}>
        Back to login
      </button>
    </>
  )
}
