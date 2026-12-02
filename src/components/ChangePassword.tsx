/** The change-password modal. The passwords live only in this component's state, which goes when it closes. */
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { auth } from '../auth'
import { MIN_PASSWORD } from '../lib/password'
import { Button, inputClass } from './ui'

export function ChangePassword({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const errorId = useId()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal()
  }, [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (next !== confirm) return setError('The new password and its confirmation do not match.')
    setBusy(true)
    setError('')
    try {
      await auth.changePassword!(current, next)
      ref.current?.close()
      onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The password could not be changed.')
      setBusy(false)
    }
  }

  const field = (label: string, value: string, set: (v: string) => void, autoComplete: string, hint?: string) => (
    <label className="block text-sm">
      {label}
      <input
        type={show ? 'text' : 'password'}
        className={`${inputClass} mt-1`}
        value={value}
        onChange={(e) => set(e.target.value)}
        autoComplete={autoComplete}
        aria-describedby={error ? errorId : undefined}
        required
      />
      {hint && <span className="mt-0.5 block text-xs text-slate-ink">{hint}</span>}
    </label>
  )

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      // Escape must not hide a request that is still running.
      onCancel={(e) => busy && e.preventDefault()}
      className="m-auto w-[min(24rem,calc(100vw-1rem))] rounded-2xl border border-sand-strong bg-white p-0 text-midnight shadow-lg backdrop:bg-midnight/40"
    >
      <form onSubmit={submit} className="space-y-3 px-4 py-4">
        <h2 id={titleId} className="font-semibold">
          Change password
        </h2>
        {field('Current password', current, setCurrent, 'current-password')}
        {field('New password', next, setNext, 'new-password', `At least ${MIN_PASSWORD} characters.`)}
        {field('Confirm new password', confirm, setConfirm, 'new-password')}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
          Show passwords
        </label>
        {error && (
          <p id={errorId} role="alert" className="text-sm text-band-red">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={() => ref.current?.close()}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? 'Changing' : 'Change password'}
          </Button>
        </div>
      </form>
    </dialog>
  )
}
