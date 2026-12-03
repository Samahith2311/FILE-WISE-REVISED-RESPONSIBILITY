import { useState, type FormEvent } from 'react'
import { DEMO_ACCOUNTS } from '../auth/mockAuth'
import { BACKEND } from '../lib/supabase'
import { useStore } from '../store'

const fieldClass =
  'block min-h-11 w-full rounded-xl border border-sand bg-white px-3.5 text-base text-midnight focus-ring-light'

export function LoginScreen() {
  const { signIn } = useStore()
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

  return (
    <main className="bg-night-glow flex min-h-screen items-center justify-center px-5 py-10">
      <div className="w-full max-w-[400px] rounded-[20px] bg-cream p-8 text-midnight shadow-2xl">
        <img src="/brand/dept-files-logo.svg" width={96} height={96} alt="" className="mx-auto size-24" />
        <h1 className="mt-4 text-center text-[28px] font-semibold leading-tight tracking-[-0.01em]">Department Files</h1>

        <form onSubmit={submit} className="mt-7 space-y-4">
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
          {error && (
            <p className="rounded-lg border border-band-red/30 bg-white px-3 py-2 text-sm font-medium text-band-red" role="alert">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={busy}
            className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-coral font-semibold text-midnight transition-opacity hover:opacity-85 focus-ring-light disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? 'Signing in' : 'Login'}
          </button>
        </form>

        {import.meta.env.DEV && BACKEND === 'local' && (
          <p className="mt-4 text-center font-mono text-xs text-slate-ink">
            {DEMO_ACCOUNTS.map((a) => `${a.username} / ${a.password}`).join(' · ')}
          </p>
        )}
      </div>
    </main>
  )
}
