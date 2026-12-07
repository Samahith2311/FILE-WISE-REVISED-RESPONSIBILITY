import { useEffect, useRef, useState, type FormEvent } from 'react'
import { hasPerson, searchFaculty } from '../lib/faculty'
import { average } from '../lib/scoring'
import type { Account } from '../repo/SarRepo'
import { useSar } from '../sarStore'
import { useStore } from '../store'
import type { Faculty } from '../types'
import { NotifyCheckbox, StaffDatalist } from './FileDetails'
import { FileLine, Panel, useScoredFiles, useViewPeriod } from './Insights'
import { Badge, Button, Chevron, Collapse, inputClass, Pct } from './ui'

/** `initialPerson` (a faculty id) opens that person's row when the view is entered from a search result. */
export function FacultyView({ initialPerson = null }: { initialPerson?: string | null }) {
  const { state, isAdmin } = useStore()
  const [period, picker] = useViewPeriod()
  const scored = useScoredFiles(period)
  const [query, setQuery] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  if (!state) return null

  // The same teachers search as the one on every tab: names (titles ignored), then designations.
  const searching = query.trim() !== ''
  const shown = searching ? searchFaculty(state.faculty, query) : state.faculty
  const total = state.faculty.length
  const inactive = state.faculty.filter((p) => !p.active).length
  const count = searching
    ? `${shown.length} of ${total} ${total === 1 ? 'teacher' : 'teachers'} ${shown.length === 1 ? 'matches' : 'match'}`
    : `${total} ${total === 1 ? 'teacher' : 'teachers'}${inactive ? `, ${inactive} inactive` : ''}`

  return (
    <Panel title="Faculty" subtitle="Files each person maintains or presents. Names match ignoring titles such as Prof. or Mr." aside={picker}>
      <StaffDatalist />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-sand px-4 py-3">
        <div className="relative min-w-0 flex-1 basis-60 sm:max-w-md">
          <input
            ref={searchRef}
            type="search"
            className={`${inputClass} pr-9 [&::-webkit-search-cancel-button]:appearance-none`}
            placeholder="Search teachers by name or designation"
            aria-label="Search teachers"
            aria-controls="faculty-list"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Escape' || !query) return
              e.preventDefault()
              setQuery('')
            }}
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('')
                searchRef.current?.focus()
              }}
              aria-label="Clear search"
              className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-lg text-slate-ink hover:text-midnight focus-ring-inset"
            >
              <span aria-hidden="true" className="text-lg leading-none">
                &times;
              </span>
            </button>
          )}
        </div>
        <p role="status" className="text-sm text-slate-ink">
          {count}
        </p>
      </div>
      {isAdmin && <AddFacultyForm />}
      {searching && shown.length === 0 && (
        <p className="px-4 py-6 text-center text-sm text-slate-ink">
          <span className="block font-semibold text-midnight">No teacher found</span>
          Nothing in the teachers list matches "{query.trim()}" by name or designation.
        </p>
      )}
      <ul id="faculty-list" aria-label="Teachers" className="divide-y divide-sand">
        {shown.map((person) => {
          const maintains = scored.filter((x) => hasPerson(x.file.maintainer, person.name))
          const presents = scored.filter((x) => hasPerson(x.file.presentedIn.person, person.name))
          return (
            <FacultyRow
              key={person.id}
              person={person}
              maintains={maintains}
              presents={presents.length}
              linked={person.id === initialPerson}
            />
          )
        })}
      </ul>
    </Panel>
  )
}

type Scored = ReturnType<typeof useScoredFiles>

function FacultyRow({ person, maintains, presents, linked }: { person: Faculty; maintains: Scored; presents: number; linked: boolean }) {
  const { isAdmin } = useStore()
  const [open, setOpen] = useState(linked)
  const button = useRef<HTMLButtonElement>(null)
  // A linked row starts open, scrolls into view and takes focus.
  useEffect(() => {
    if (!linked) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    // scroll-mt-20 keeps the row clear of the sticky view bar.
    button.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
    button.current?.focus({ preventScroll: true })
  }, [linked])
  const score = average(maintains.map((x) => x.score))

  return (
    <li>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="grid w-full scroll-mt-20 grid-cols-[auto_minmax(0,1fr)_3.5rem] items-center gap-x-3 px-4 py-3 text-left hover:bg-cream focus-ring-inset sm:grid-cols-[auto_minmax(0,1fr)_14rem_3.5rem]"
      >
        <Chevron open={open} />
        <span className="min-w-0">
          <span className="flex items-center gap-2 font-semibold">
            {person.name} {!person.active && <Badge tone="outline">Inactive</Badge>}
          </span>
          <span className="block text-xs text-slate-ink">{person.designation || 'No designation'}</span>
        </span>
        <span className="hidden text-sm text-slate-ink sm:block">
          Maintains {maintains.length}, presents {presents}
        </span>
        <Pct score={score} className="text-right" />
      </button>
      <Collapse open={open}>
        <div className="space-y-3 border-t border-sand bg-cream-light px-4 py-3 sm:pl-11">
          {isAdmin && <EditFacultyForm key={`${person.name}|${person.designation}|${person.active}`} person={person} />}
          {isAdmin && open && <AccountPicker person={person} />}
          {maintains.length === 0 ? (
            <p className="text-sm text-slate-ink">Maintains no files.</p>
          ) : isAdmin ? (
            <ReassignForm person={person} files={maintains} />
          ) : (
            <ul className="divide-y divide-sand rounded-xl border border-sand bg-white">
              {maintains.map(({ file, score: s }) => (
                <FileLine key={file.id} file={file} score={s} />
              ))}
            </ul>
          )}
        </div>
      </Collapse>
    </li>
  )
}

/** Which sign-in account belongs to this faculty member. Admin only. */
function AccountPicker({ person }: { person: Faculty }) {
  const { state } = useStore()
  const { act } = useSar()
  const [accounts, setAccounts] = useState<Account[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const failed = (e: unknown) => setError(e instanceof Error ? e.message : String(e))
  const list = () => act((repo, user) => repo.listAccounts(user)).then(setAccounts, failed)

  useEffect(() => {
    void list()
  }, [act])

  const current = accounts?.find((a) => a.facultyId === person.id)?.userId ?? ''

  async function pick(userId: string) {
    setBusy(true)
    setError('')
    try {
      await act((repo, user) => repo.setAccountFaculty(userId || current, userId ? person.id : null, user))
      await list()
    } catch (e) {
      failed(e)
    }
    setBusy(false)
  }

  return (
    <div className="rounded-xl border border-sand bg-white p-3">
      <label className="flex flex-col gap-1 text-sm text-midnight sm:flex-row sm:items-center sm:gap-2">
        <span className="shrink-0">Sign-in account</span>
        <select className={`${inputClass} sm:w-72`} value={current} disabled={!accounts || busy} onChange={(e) => void pick(e.target.value)}>
          <option value="">No account</option>
          {accounts?.map((a) => {
            const other = a.facultyId && a.facultyId !== person.id ? state?.faculty.find((f) => f.id === a.facultyId)?.name : undefined
            return (
              <option key={a.userId} value={a.userId}>
                {a.name || 'Unnamed account'}
                {other ? ` (linked to ${other})` : ''}
              </option>
            )
          })}
        </select>
      </label>
      {error && (
        <p role="alert" className="mt-1 text-sm text-band-red">
          {error}
        </p>
      )}
    </div>
  )
}

function AddFacultyForm() {
  const { actions } = useStore()
  const [name, setName] = useState('')
  const [designation, setDesignation] = useState('')

  async function add(e: FormEvent) {
    e.preventDefault()
    if (await actions.addFaculty(name, designation)) {
      setName('')
      setDesignation('')
    }
  }

  return (
    <form onSubmit={add} className="grid gap-2 border-b border-sand bg-cream-light px-4 py-3 sm:grid-cols-[1fr_1fr_auto]">
      <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" aria-label="New faculty name" required />
      <input
        className={inputClass}
        value={designation}
        onChange={(e) => setDesignation(e.target.value)}
        placeholder="Designation"
        aria-label="New faculty designation"
      />
      <Button type="submit">Add faculty</Button>
    </form>
  )
}

function EditFacultyForm({ person }: { person: Faculty }) {
  const { actions } = useStore()
  const [name, setName] = useState(person.name)
  const [designation, setDesignation] = useState(person.designation)
  const [active, setActive] = useState(person.active)
  const [saving, setSaving] = useState(false)

  async function save(e: FormEvent) {
    e.preventDefault()
    setSaving(true)
    let ok = true
    if (name.trim() !== person.name) ok = await actions.renameFaculty(person.id, name)
    if (ok && (designation.trim() !== person.designation || active !== person.active)) {
      await actions.updateFaculty(person.id, { designation: designation.trim(), active })
    }
    setSaving(false)
  }

  return (
    <form onSubmit={save} className="grid gap-2 rounded-xl border border-sand bg-white p-3 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-center">
      <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} aria-label="Name" required />
      <input className={inputClass} value={designation} onChange={(e) => setDesignation(e.target.value)} placeholder="Designation" aria-label="Designation" />
      <label className="flex items-center gap-2 text-sm text-midnight">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
        Active
      </label>
      <Button type="submit" variant="primary" disabled={saving} title="Renaming also updates every file and criterion that names this person">
        Save
      </Button>
    </form>
  )
}

function ReassignForm({ person, files }: { person: Faculty; files: Scored }) {
  const { actions } = useStore()
  const [ticked, setTicked] = useState<Set<string>>(() => new Set())
  const [to, setTo] = useState('')
  const [recordPrevious, setRecordPrevious] = useState(true)
  const [notify, setNotify] = useState(false)
  const [busy, setBusy] = useState(false)

  const toggle = (id: string) =>
    setTicked((cur) => {
      const next = new Set(cur)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  async function apply(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const changes = [...ticked].map((fileId) => ({ fileId, from: person.name, to }))
    if (await actions.reassignFaculty(changes, recordPrevious, notify)) {
      setTicked(new Set())
      setTo('')
      setNotify(false)
    }
    setBusy(false)
  }

  const allTicked = ticked.size === files.length

  return (
    <form onSubmit={apply} className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-midnight">Files maintained ({files.length})</p>
        <Button variant="ghost" className="text-xs" onClick={() => setTicked(allTicked ? new Set() : new Set(files.map((x) => x.file.id)))}>
          {allTicked ? 'Untick all' : 'Tick all'}
        </Button>
      </div>
      <ul className="divide-y divide-sand rounded-xl border border-sand bg-white">
        {files.map(({ file, score }) => (
          <li key={file.id} className="flex items-center">
            <input
              type="checkbox"
              className="ml-4"
              checked={ticked.has(file.id)}
              onChange={() => toggle(file.id)}
              aria-label={`Reassign ${file.code}`}
            />
            <ul className="min-w-0 flex-1">
              <FileLine file={file} score={score} />
            </ul>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <input
          className={`${inputClass} sm:w-64`}
          list="staff-suggestions"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          placeholder="Reassign ticked files to"
          aria-label="New maintainer"
          required
        />
        <label className="flex items-center gap-2 text-sm text-midnight">
          <input type="checkbox" checked={recordPrevious} onChange={(e) => setRecordPrevious(e.target.checked)} />
          Record {person.name} as previous maintainer
        </label>
        <Button type="submit" variant="primary" disabled={busy || ticked.size === 0 || !to.trim()}>
          Reassign {ticked.size || ''} {ticked.size === 1 ? 'file' : 'files'}
        </Button>
      </div>
      <NotifyCheckbox checked={notify} onChange={setNotify} />
    </form>
  )
}
