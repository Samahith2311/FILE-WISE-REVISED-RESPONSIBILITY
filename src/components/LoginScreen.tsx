import { useState, type FormEvent } from 'react'
import { DEMO_ACCOUNTS } from '../auth/mockAuth'
import { BACKEND } from '../lib/supabase'
import { useStore } from '../store'

const fieldClass =
  'block min-h-11 w-full rounded-xl border border-sand bg-white px-3.5 text-base text-midnight focus-ring-light'

export function LoginScreen({ onBack }: { onBack?: () => void }) {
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
    <div className="bg-night-glow flex min-h-screen flex-col font-tight text-cream">
      <main className="flex flex-1 items-center justify-center px-5 py-10">
        <div className="w-full max-w-[400px]">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="-ml-3 mb-4 inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm font-semibold transition-opacity hover:opacity-85 focus-ring-dark"
            >
              <span aria-hidden="true">&larr;</span> Back to home
            </button>
          )}
          <div className="rounded-[20px] bg-cream p-8 text-midnight shadow-2xl">
            <div className="text-center">
              <img
                src="/brand/dept-files-logo.svg"
                width={96}
                height={96}
                alt="Department Files: SAR and NBA file tracking, Department of CSE, MIT Mysore"
                className="mx-auto size-24"
              />
              <h1 className="mt-4 font-tight text-[28px] font-semibold leading-tight tracking-[-0.01em]">Department Files</h1>
              <p className="mt-1 text-sm text-slate-ink">QAR / NBA file tracking. Sign in to continue.</p>
            </div>

            <form onSubmit={submit} className="mt-7 space-y-4">
              <label className="block">
                <span className="mb-1.5 block text-sm font-semibold">{BACKEND === 'supabase' ? 'Email' : 'Username'}</span>
                <input
                  className={fieldClass}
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
                {busy ? 'Signing in' : 'Sign in'}
              </button>
            </form>
          </div>

          {import.meta.env.DEV && BACKEND === 'local' && (
            <div className="mt-4 rounded-xl border border-dashed border-cream/30 bg-cream/5 p-3 text-xs text-mist-light">
              <p className="font-semibold text-cream">Development accounts (mock auth)</p>
              <ul className="mt-1 space-y-0.5 font-mono">
                {DEMO_ACCOUNTS.map((a) => (
                  <li key={a.username}>
                    {a.username} / {a.password} ({a.role})
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </main>
      <footer className="px-5 py-5 text-center text-[13px] text-mist">
        Maharaja Institute of Technology Mysore · Department of Computer Science and Engineering
      </footer>
    </div>
  )
}
