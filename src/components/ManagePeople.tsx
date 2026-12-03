/** Sign-in accounts: list, add, change role, reset password, remove. Super admins only. */
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { MIN_PERSON_PASSWORD, ROLE_NAMES, type GivenRole, type PeopleRequest, type Person } from '../../supabase/functions/_shared/people.ts'
import { isSuperAdmin } from '../lib/roles'
import { callPeople } from '../repo/people'
import { useStore } from '../store'
import { Panel } from './Insights'
import { Badge, Button, inputClass } from './ui'

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Runs one change and reloads the list. Errors are thrown, to be shown where they happened. */
type Run = (request: PeopleRequest, saved: string) => Promise<void>

export function ManagePeople() {
  const { user } = useStore()
  const [people, setPeople] = useState<Person[] | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [dialog, setDialog] = useState<{ kind: 'reset' | 'remove'; person: Person } | null>(null)
  const allowed = isSuperAdmin(user?.role)

  const load = useCallback(async () => {
    if (!user || !allowed) return
    try {
      setPeople((await callPeople({ action: 'list' }, user)).people ?? [])
    } catch (e) {
      setError(messageOf(e))
    }
  }, [user, allowed])

  useEffect(() => {
    void load()
  }, [load])

  // The tab is hidden from everyone else; this and the server check are the guard.
  if (!user || !allowed) return null

  const run: Run = async (request, saved) => {
    setNotice('')
    setError('')
    const { warning } = await callPeople(request, user)
    setNotice(warning ? `${saved} ${warning}` : saved)
    await load()
  }

  return (
    <div className="space-y-4">
      {error && (
        <p role="alert" className="text-sm text-band-red">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm font-semibold text-midnight">
          {notice}
        </p>
      )}
      <AddPerson people={people ?? []} ready={people !== null} run={run} />
      <Panel title="Accounts" subtitle={`${ROLE_NAMES.super_admin} accounts are managed in the database, not here.`}>
        {people === null ? (
          <p role="status" className="px-4 py-3 text-sm text-slate-ink">
            {error ? 'The accounts could not be loaded.' : 'Loading accounts'}
          </p>
        ) : (
          <ul className="divide-y divide-sand">
            {people.map((p) => (
              <PersonRow key={p.id} person={p} self={p.id === user.id} run={run} onError={setError} onOpen={(kind) => setDialog({ kind, person: p })} />
            ))}
          </ul>
        )}
      </Panel>
      {dialog?.kind === 'reset' && <ResetDialog person={dialog.person} run={run} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'remove' && <RemoveDialog person={dialog.person} run={run} onClose={() => setDialog(null)} />}
    </div>
  )
}

function PersonRow({
  person,
  self,
  run,
  onError,
  onOpen,
}: {
  person: Person
  self: boolean
  run: Run
  onError: (message: string) => void
  onOpen: (kind: 'reset' | 'remove') => void
}) {
  const [busy, setBusy] = useState(false)
  const locked = self || person.role === 'super_admin'

  async function setRole(role: GivenRole) {
    setBusy(true)
    try {
      await run({ action: 'setRole', id: person.id, role }, `${person.name} is now ${role === 'admin' ? 'an admin' : 'a viewer'}.`)
    } catch (e) {
      onError(messageOf(e))
    }
    setBusy(false)
  }

  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3">
      <div className="min-w-0 flex-1 basis-56">
        <p className="break-words font-semibold">
          {person.name}
          {self && <span className="ml-1.5 text-xs font-normal text-slate-ink">(you)</span>}
        </p>
        <p className="break-all text-xs text-slate-ink">{person.email}</p>
        <p className="text-xs text-slate-ink">{person.facultyName ? `Faculty: ${person.facultyName}` : 'No faculty entry linked'}</p>
      </div>
      {locked ? (
        <Badge tone="dark">{person.role === 'super_admin' ? ROLE_NAMES.super_admin : person.role}</Badge>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <select
            className={`${inputClass} !w-auto`}
            aria-label={`Role of ${person.name}`}
            value={person.role}
            disabled={busy}
            onChange={(e) => void setRole(e.target.value as GivenRole)}
          >
            <option value="viewer">Viewer</option>
            <option value="admin">Admin</option>
          </select>
          <Button onClick={() => onOpen('reset')}>Reset password</Button>
          <Button variant="danger" onClick={() => onOpen('remove')} aria-label={`Remove ${person.name}`}>
            Remove
          </Button>
        </div>
      )}
    </li>
  )
}

function AddPerson({ people, ready, run }: { people: Person[]; ready: boolean; run: Run }) {
  const { state } = useStore()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<GivenRole>('viewer')
  const [facultyId, setFacultyId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const linked = new Set(people.map((p) => p.facultyId))

  async function add(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await run({ action: 'add', name, email, password, role, facultyId: facultyId || null }, `Added ${name.trim()}.`)
      setName('')
      setEmail('')
      setPassword('')
      setRole('viewer')
      setFacultyId('')
    } catch (err) {
      setError(messageOf(err))
    }
    setBusy(false)
  }

  const field = (label: string, control: ReactNode) => (
    <label className="block text-sm">
      <span className="mb-1 block">{label}</span>
      {control}
    </label>
  )

  return (
    <Panel title="Add a person" subtitle="Give them the initial password yourself; it is never emailed.">
      <form onSubmit={add} className="grid gap-3 px-4 py-4 sm:grid-cols-2 lg:grid-cols-3">
        {field('Name', <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required />)}
        {field(
          'Email',
          <input className={inputClass} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" required />,
        )}
        {field(
          `Initial password (at least ${MIN_PERSON_PASSWORD} characters)`,
          <input
            className={inputClass}
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            minLength={MIN_PERSON_PASSWORD}
            required
          />,
        )}
        {field(
          'Role',
          <select className={inputClass} value={role} onChange={(e) => setRole(e.target.value as GivenRole)}>
            <option value="viewer">Viewer</option>
            <option value="admin">Admin</option>
          </select>,
        )}
        {field(
          'Faculty entry',
          <select className={inputClass} value={facultyId} onChange={(e) => setFacultyId(e.target.value)}>
            <option value="">New entry from the name</option>
            {state?.faculty.map((f) => (
              <option key={f.id} value={f.id} disabled={linked.has(f.id)}>
                {f.name}
                {linked.has(f.id) ? ' (has an account)' : ''}
              </option>
            ))}
          </select>,
        )}
        <div className="flex items-end">
          <Button type="submit" variant="primary" disabled={busy || !ready}>
            {busy ? 'Adding' : 'Add person'}
          </Button>
        </div>
        {error && (
          <p role="alert" className="text-sm text-band-red sm:col-span-2 lg:col-span-3">
            {error}
          </p>
        )}
      </form>
    </Panel>
  )
}

/** A modal form that stays open, with the error, when its action fails. */
function Confirm({
  title,
  action,
  danger = false,
  onSubmit,
  onClose,
  children,
}: {
  title: string
  action: string
  danger?: boolean
  onSubmit: () => Promise<void>
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal()
  }, [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await onSubmit()
      ref.current?.close()
    } catch (err) {
      setError(messageOf(err))
      setBusy(false)
    }
  }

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
        <h2 id={titleId} className="break-words font-semibold">
          {title}
        </h2>
        {children}
        {error && (
          <p role="alert" className="text-sm text-band-red">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={() => ref.current?.close()}>
            Cancel
          </Button>
          <Button type="submit" variant={danger ? 'danger' : 'primary'} disabled={busy}>
            {action}
          </Button>
        </div>
      </form>
    </dialog>
  )
}

function ResetDialog({ person, run, onClose }: { person: Person; run: Run; onClose: () => void }) {
  const [password, setPassword] = useState('')
  return (
    <Confirm
      title={`Reset the password of ${person.name}`}
      action="Reset password"
      onClose={onClose}
      onSubmit={() => run({ action: 'resetPassword', id: person.id, password }, `Password of ${person.name} reset.`)}
    >
      <label className="block text-sm">
        New password (at least {MIN_PERSON_PASSWORD} characters)
        <input
          className={`${inputClass} mt-1`}
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          minLength={MIN_PERSON_PASSWORD}
          required
        />
      </label>
    </Confirm>
  )
}

function RemoveDialog({ person, run, onClose }: { person: Person; run: Run; onClose: () => void }) {
  return (
    <Confirm
      title={`Remove ${person.name}?`}
      action="Remove account"
      danger
      onClose={onClose}
      onSubmit={() => run({ action: 'remove', id: person.id }, `Removed ${person.name}.`)}
    >
      <p className="text-sm">
        The account <span className="break-all font-semibold">{person.email}</span> is deleted and can no longer sign in. Their faculty entry and
        uploaded SAR evidence are kept. This cannot be undone.
      </p>
    </Confirm>
  )
}
