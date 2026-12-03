import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { SEMESTERS, sortYears } from '../lib/scoring'
import { checkSemesters, checkYearLabel, yearToDelete } from '../repo/shared'
import { useStore } from '../store'
import type { DeptFile, DomainId, Semester } from '../types'
import { StaffDatalist } from './FileDetails'
import { searchMatches } from './FileList'
import { Button, inputClass } from './ui'

export interface SettingsItem {
  label: string
  onSelect: () => void
  /** Set for an on/off item (menuitemcheckbox). */
  checked?: boolean
}

function GearIcon() {
  return (
    <svg viewBox="0 0 20 20" className="h-4 w-4" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M7.84 1.804A1 1 0 0 1 8.82 1h2.36a1 1 0 0 1 .98.804l.331 1.652a6.993 6.993 0 0 1 1.929 1.115l1.598-.54a1 1 0 0 1 1.186.447l1.18 2.044a1 1 0 0 1-.205 1.251l-1.267 1.113a7.047 7.047 0 0 1 0 2.228l1.267 1.113a1 1 0 0 1 .206 1.25l-1.18 2.045a1 1 0 0 1-1.187.447l-1.598-.54a6.993 6.993 0 0 1-1.929 1.115l-.33 1.652a1 1 0 0 1-.98.804H8.82a1 1 0 0 1-.98-.804l-.331-1.652a6.993 6.993 0 0 1-1.929-1.115l-1.598.54a1 1 0 0 1-1.186-.447l-1.18-2.044a1 1 0 0 1 .205-1.251l1.267-1.114a7.05 7.05 0 0 1 0-2.227L1.821 7.773a1 1 0 0 1-.206-1.25l1.18-2.045a1 1 0 0 1 1.187-.447l1.598.54A6.992 6.992 0 0 1 7.51 3.456l.33-1.652ZM10 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z"
      />
    </svg>
  )
}

/**
 * Admin-only Settings button and its menu (WAI-ARIA menu button). Arrow keys, Home and End move
 * between items, Enter or Space picks one, Escape closes and returns focus to the button, Tab
 * and a click outside close it. The menu is fixed to the viewport under the button, so the
 * panel's rounded, clipped edges never cut it off; it closes on scroll and resize.
 */
export function SettingsMenu({ items }: { items: SettingsItem[] }) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [pos, setPos] = useState({ top: 0, right: 0 })
  const wrap = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const buttonId = useId()
  const menuId = useId()
  const button = () => wrap.current?.querySelector<HTMLButtonElement>(`[id="${buttonId}"]`)

  function show(at: number) {
    const r = button()?.getBoundingClientRect()
    if (r) setPos({ top: r.bottom + 4, right: document.documentElement.clientWidth - r.right })
    setActive(at)
    setOpen(true)
  }

  function close(returnFocus: boolean) {
    setOpen(false)
    if (returnFocus) button()?.focus()
  }

  // Roving focus: the active item takes focus whenever it changes or the menu opens.
  useEffect(() => {
    if (open) menu.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]')[active]?.focus()
  }, [open, active])

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    const onMove = () => setOpen(false)
    document.addEventListener('pointerdown', onDown)
    window.addEventListener('scroll', onMove, true)
    window.addEventListener('resize', onMove)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      window.removeEventListener('scroll', onMove, true)
      window.removeEventListener('resize', onMove)
    }
  }, [open])

  function onButtonKey(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      show(0)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      show(items.length - 1)
    }
  }

  function onMenuKey(e: KeyboardEvent) {
    const n = items.length
    const keys: Record<string, () => void> = {
      ArrowDown: () => setActive((a) => (a + 1) % n),
      ArrowUp: () => setActive((a) => (a - 1 + n) % n),
      Home: () => setActive(0),
      End: () => setActive(n - 1),
      Escape: () => close(true),
    }
    if (e.key === 'Tab') {
      setOpen(false)
      return
    }
    const run = keys[e.key]
    if (!run) return
    e.preventDefault()
    e.stopPropagation()
    run()
  }

  function pick(item: SettingsItem) {
    close(true)
    item.onSelect()
  }

  return (
    <div ref={wrap} className="shrink-0">
      <Button
        id={buttonId}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? close(false) : show(0))}
        onKeyDown={onButtonKey}
      >
        <GearIcon />
        Settings
      </Button>
      {open && (
        <div
          ref={menu}
          id={menuId}
          role="menu"
          aria-labelledby={buttonId}
          onKeyDown={onMenuKey}
          style={{ top: pos.top, right: pos.right }}
          className="fixed z-[15] min-w-48 rounded-xl border border-sand-strong bg-white py-1 shadow-lg"
        >
          {items.map((item, i) => (
            <button
              key={item.label}
              type="button"
              role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
              aria-checked={item.checked}
              tabIndex={i === active ? 0 : -1}
              onClick={() => pick(item)}
              onPointerMove={() => i !== active && setActive(i)}
              className="flex w-full items-center justify-between gap-4 px-3 py-2 text-left text-sm text-midnight hover:bg-cream focus:bg-cream focus-ring-inset"
            >
              {item.label}
              {item.checked !== undefined && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${item.checked ? 'bg-midnight text-cream' : 'border border-sand-strong text-slate-ink'}`}
                >
                  {item.checked ? 'On' : 'Off'}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export type DeleteChoice = 'files' | 'year'

const DELETE_CHOICES: Array<{ choice: DeleteChoice; title: string; text: string }> = [
  { choice: 'files', title: 'Delete files', text: 'Pick files and delete them with their checklists, statuses, remarks and years.' },
  {
    choice: 'year',
    title: 'Delete a year from all files',
    text: 'Remove one academic year, with its statuses and remarks, from every file at once.',
  },
]

/** Settings > Delete: choose between Delete files and Delete a year from all files. `onPick` gets the choice, or nothing on cancel. */
export function DeleteDialog({ onPick }: { onPick: (choice?: DeleteChoice) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const picked = useRef<DeleteChoice | undefined>(undefined)
  const titleId = useId()

  useEffect(() => {
    ref.current?.showModal()
  }, [])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={() => onPick(picked.current)}
      className="m-auto w-[min(36rem,calc(100vw-2rem))] rounded-2xl border border-sand-strong bg-white p-5 text-midnight shadow-lg backdrop:bg-midnight/40"
    >
      <h2 id={titleId} className="font-semibold">
        Delete
      </h2>
      <ul className="mt-3 space-y-2">
        {DELETE_CHOICES.map((c, i) => (
          <li key={c.choice}>
            <button
              type="button"
              autoFocus={i === 0}
              onClick={() => {
                picked.current = c.choice
                ref.current?.close()
              }}
              className="block w-full rounded-xl border border-sand px-3 py-2 text-left hover:bg-cream focus-ring-light"
            >
              <span className="block font-semibold">{c.title}</span>
              <span className="block text-xs text-slate-ink">{c.text}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex justify-end">
        <Button variant="ghost" onClick={() => ref.current?.close()}>
          Cancel
        </Button>
      </div>
    </dialog>
  )
}

/**
 * Settings > Delete > Delete a year from all files: pick one of the years that exist, see what
 * goes with it, and confirm by typing the year. The year leaves every file and the year list in
 * one step. `onDone` gets the year and how many files had it, or nothing when nothing was deleted.
 */
export function DeleteYearDialog({ onDone }: { onDone: (deleted?: { year: string; files: number }) => void }) {
  const { state, actions, error } = useStore()
  const ref = useRef<HTMLDialogElement>(null)
  const years = sortYears(state?.academicYears ?? [], true)
  const [year, setYear] = useState('')
  const [confirming, setConfirming] = useState<string | null>(null)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const deleted = useRef<{ year: string; files: number } | undefined>(undefined)
  const titleId = useId()

  useEffect(() => {
    ref.current?.showModal()
  }, [])

  // The newest year until one is picked; a year deleted meanwhile (another tab) drops out.
  const picked = years.includes(year) ? year : (years[0] ?? '')
  // Counted from the live state, so the numbers follow changes made elsewhere.
  const losses = state && confirming !== null && years.includes(confirming) ? yearToDelete(state, confirming) : null

  async function remove(year: string) {
    setBusy(true)
    setFailed(false)
    const n = await actions.deleteYearFromAllFiles(year)
    setBusy(false)
    if (n === undefined) {
      setFailed(true)
      return
    }
    deleted.current = { year, files: n }
    ref.current?.close()
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={() => onDone(deleted.current)}
      className="m-auto w-[min(36rem,calc(100vw-2rem))] rounded-2xl border border-sand-strong bg-white p-5 text-midnight shadow-lg backdrop:bg-midnight/40"
    >
      <h2 id={titleId} className="font-semibold">
        Delete a year from all files
      </h2>
      {confirming === null ? (
        <form
          className="mt-3 space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            setTyped('')
            setFailed(false)
            setConfirming(picked)
          }}
        >
          {years.length === 0 ? (
            <p className="rounded-xl border border-sand px-3 py-6 text-center text-sm text-slate-ink">No years to delete.</p>
          ) : (
            <label className="block text-sm">
              Academic year
              <select autoFocus className={`${inputClass} mt-1`} value={picked} onChange={(e) => setYear(e.target.value)}>
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => ref.current?.close()}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={!picked}>
              Review {picked}
            </Button>
          </div>
        </form>
      ) : (
        <div className="mt-3 space-y-3">
          <p className="text-sm font-semibold">Delete {confirming} from all files permanently?</p>
          {losses ? (
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 rounded-lg border border-sand bg-cream-light px-3 py-2 text-sm">
              <dt>Files that have {confirming}</dt>
              <dd className="text-right font-semibold">{losses.codes.length}</dd>
              <dt>Ticked checklist items</dt>
              <dd className="text-right font-semibold">{losses.ticked}</dd>
              <dt>Remarks</dt>
              <dd className="text-right font-semibold">{losses.remarks}</dd>
              <dt>File-year records</dt>
              <dd className="text-right font-semibold">{losses.codes.length}</dd>
            </dl>
          ) : (
            <p role="alert" className="text-sm text-band-red">
              {confirming} no longer exists.
            </p>
          )}
          {losses && losses.emptied > 0 && (
            <p className="text-sm">
              {plural(losses.emptied, 'file')} will be left with no years.
            </p>
          )}
          <p className="text-sm">
            Every status and remark recorded in {confirming} goes with it. This cannot be undone.
          </p>
          <label className="block text-sm">
            Type {confirming} to confirm
            <input
              autoFocus
              className={`${inputClass} mt-1`}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          {failed && error && (
            <p role="alert" className="text-sm text-band-red">
              {error}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirming(null)} disabled={busy}>
              Back
            </Button>
            <Button
              variant="danger"
              className="bg-band-red! text-white! hover:bg-band-red/90! disabled:opacity-50"
              disabled={typed.trim() !== confirming || busy || !losses}
              onClick={() => void remove(confirming)}
            >
              {busy ? 'Deleting' : `Delete ${confirming}`}
            </Button>
          </div>
        </div>
      )}
    </dialog>
  )
}

/**
 * Settings > Delete files: pick files by the toolbar's search rules and a domain filter, then
 * confirm by typing DELETE. All of them are deleted in one step, or none. A container (D13 holds
 * the A files) is listed but cannot be picked. `onDone` gets how many were deleted, or nothing
 * when the dialog closed without deleting.
 */
export function DeleteFilesDialog({ onDone }: { onDone: (deleted?: number) => void }) {
  const { state, filesIn, actions, error } = useStore()
  const ref = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState('')
  const [domain, setDomain] = useState<DomainId | 'all'>('all')
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [confirming, setConfirming] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const deleted = useRef<number | undefined>(undefined)
  const titleId = useId()

  useEffect(() => {
    ref.current?.showModal()
  }, [])

  // D, A, P, each in its official order. A file deleted meanwhile (another tab) drops out of the selection.
  const all = state?.domains.flatMap((d) => filesIn.get(d.id) ?? []) ?? []
  const shown = all.filter((f) => (domain === 'all' || f.domain === domain) && searchMatches(f, query))
  const chosen = all.filter((f) => selected.has(f.id))

  function toggle(id: string, on: boolean) {
    setSelected((cur) => {
      const next = new Set(cur)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }

  async function remove() {
    setBusy(true)
    setFailed(false)
    const n = await actions.deleteFiles(chosen.map((f) => f.id))
    setBusy(false)
    if (n === undefined) {
      setFailed(true)
      return
    }
    deleted.current = n
    ref.current?.close()
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={() => onDone(deleted.current)}
      className="m-auto w-[min(36rem,calc(100vw-2rem))] rounded-2xl border border-sand-strong bg-white p-5 text-midnight shadow-lg backdrop:bg-midnight/40"
    >
      <h2 id={titleId} className="font-semibold">
        Delete files
      </h2>
      {!confirming ? (
        <div className="mt-3 space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="search"
              autoFocus
              className={inputClass}
              placeholder="Search by code, title or person"
              aria-label="Search files"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                // Escape clears the search first; a second Escape closes the dialog.
                if (e.key === 'Escape' && query) {
                  e.preventDefault()
                  setQuery('')
                }
              }}
            />
            <select className={`${inputClass} sm:w-48`} aria-label="Domain" value={domain} onChange={(e) => setDomain(e.target.value as DomainId | 'all')}>
              <option value="all">All domains</option>
              {state?.domains.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.id}: {d.name} files
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="ghost"
              className="text-xs"
              onClick={() => setSelected((cur) => new Set([...cur, ...shown.filter((f) => !f.container).map((f) => f.id)]))}
            >
              Select all shown
            </Button>
            <Button variant="ghost" className="text-xs" onClick={() => setSelected(new Set())}>
              Clear selection
            </Button>
            <p role="status" className="ml-auto text-sm font-semibold">
              {chosen.length} selected
            </p>
          </div>
          {shown.length === 0 ? (
            <p className="rounded-xl border border-sand px-3 py-6 text-center text-sm text-slate-ink">No files match.</p>
          ) : (
            <ul aria-label="Files" className="max-h-[45vh] divide-y divide-sand overflow-y-auto rounded-xl border border-sand">
              {shown.map((f) => (
                <li key={f.id}>
                  <label className={`flex items-start gap-3 px-3 py-2 ${f.container ? 'bg-cream-light' : 'cursor-pointer hover:bg-cream'}`}>
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={selected.has(f.id)}
                      disabled={!!f.container}
                      onChange={(e) => toggle(f.id, e.target.checked)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline gap-2">
                        <span className="font-semibold">{f.code}</span>
                        <span className="min-w-0 truncate text-sm" title={f.title}>
                          {f.title}
                        </span>
                      </span>
                      <span className="block truncate text-xs text-slate-ink" title={f.maintainer}>
                        {f.container ? `Holds the ${f.container} files, so it cannot be deleted.` : f.maintainer || '--'}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => ref.current?.close()}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={chosen.length === 0}
              onClick={() => {
                setTyped('')
                setFailed(false)
                setConfirming(true)
              }}
            >
              Review {plural(chosen.length, 'file')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          <p className="text-sm font-semibold">Delete {plural(chosen.length, 'file')} permanently?</p>
          <p className="max-h-32 overflow-y-auto break-words rounded-lg border border-sand bg-cream-light px-3 py-2 text-sm">
            {chosen.map((f) => f.code).join(', ')}
          </p>
          <p className="text-xs text-slate-ink">
            Each file is deleted with its checklist items, statuses, remarks and years. This cannot be undone.
          </p>
          <label className="block text-sm">
            Type DELETE to confirm
            <input
              autoFocus
              className={`${inputClass} mt-1`}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          {failed && error && (
            <p role="alert" className="text-sm text-band-red">
              {error}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirming(false)} disabled={busy}>
              Back
            </Button>
            <Button
              variant="danger"
              className="bg-band-red! text-white! hover:bg-band-red/90! disabled:opacity-50"
              disabled={typed.trim() !== 'DELETE' || busy || chosen.length === 0}
              onClick={() => void remove()}
            >
              {busy ? 'Deleting' : `Delete ${plural(chosen.length, 'file')} permanently`}
            </Button>
          </div>
        </div>
      )}
    </dialog>
  )
}

function nextCode(codes: string[], domain: DomainId): string {
  const nums = codes.map((c) => Number(/^[ADP](\d+)/.exec(c)?.[1] ?? 0))
  return `${domain}${String(Math.max(0, ...nums) + 1).padStart(2, '0')}`
}

/** Settings > Add file: add a file to a chosen domain. `onDone` gets the new file, or nothing on cancel. */
export function AddFileForm({ initialDomain, onDone }: { initialDomain: DomainId; onDone: (created?: DeptFile) => void }) {
  const { state, actions } = useStore()
  const suggest = (d: DomainId) => nextCode(state?.files.filter((f) => f.domain === d).map((f) => f.code) ?? [], d)
  const [domain, setDomain] = useState(initialDomain)
  const [code, setCode] = useState(() => suggest(initialDomain))
  const [title, setTitle] = useState('')
  const [maintainer, setMaintainer] = useState('')

  async function add(e: FormEvent) {
    e.preventDefault()
    const created = await actions.addFile({ code, domain, title, maintainer })
    if (created) onDone(created)
  }

  return (
    <form onSubmit={add} className="grid gap-2 rounded-2xl border border-sand bg-cream-light px-4 py-3 sm:grid-cols-2 lg:grid-cols-[11rem_7rem_1fr_1fr_auto]">
      <StaffDatalist />
      <select
        className={inputClass}
        value={domain}
        onChange={(e) => {
          const next = e.target.value as DomainId
          setDomain(next)
          setCode(suggest(next))
        }}
        aria-label="Domain"
      >
        {state?.domains.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name} files
          </option>
        ))}
      </select>
      <input className={inputClass} value={code} onChange={(e) => setCode(e.target.value)} aria-label="File code" required />
      <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" aria-label="Title" required />
      <input
        className={inputClass}
        value={maintainer}
        onChange={(e) => setMaintainer(e.target.value)}
        placeholder="Maintainer"
        aria-label="Maintainer"
        list="staff-suggestions"
      />
      <div className="flex gap-2">
        <Button type="submit" variant="primary">
          Add file
        </Button>
        <Button variant="ghost" onClick={() => onDone()}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

type YearStep =
  | { kind: 'input' }
  | { kind: 'confirm'; year: string; semesters: Semester[] }
  | { kind: 'done'; year: string; added: number; skipped: number }

/** "Odd only", "Even only" or "Odd and Even". */
function semestersText(semesters: Semester[]): string {
  return semesters.length === 1 ? `${semesters[0]} only` : 'Odd and Even'
}

/**
 * Settings > Add year: adds one academic year, with Odd, Even or both, to every file at once
 * (containers such as D13 have no years; their files are counted). Three steps in one modal
 * dialog: type the year and tick its semesters, confirm, see what changed. The native dialog
 * traps focus, closes on Escape and hands focus back to the Settings button.
 */
export function AddYearDialog({ onDone }: { onDone: () => void }) {
  const { state, actions, error } = useStore()
  const ref = useRef<HTMLDialogElement>(null)
  const [value, setValue] = useState('')
  const [semesters, setSemesters] = useState<Semester[]>(SEMESTERS)
  const [invalid, setInvalid] = useState('')
  const [step, setStep] = useState<YearStep>({ kind: 'input' })
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const total = state?.files.filter((f) => !f.container).length ?? 0
  const titleId = useId()

  useEffect(() => {
    ref.current?.showModal()
  }, [])

  function check(e: FormEvent) {
    e.preventDefault()
    try {
      setStep({ kind: 'confirm', year: checkYearLabel(value, state?.academicYears ?? []), semesters: checkSemesters(semesters) })
      setInvalid('')
    } catch (err) {
      setInvalid((err as Error).message)
    }
  }

  async function add(year: string, semesters: Semester[]) {
    setBusy(true)
    setFailed(false)
    const result = await actions.addYearToAllFiles(year, semesters)
    setBusy(false)
    if (result) setStep({ kind: 'done', year, ...result })
    else setFailed(true)
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onDone}
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-2xl border border-sand-strong bg-white p-5 text-midnight shadow-lg backdrop:bg-midnight/40"
    >
      <h2 id={titleId} className="font-semibold">
        Add year to all files
      </h2>
      {step.kind === 'input' && (
        <form onSubmit={check} noValidate className="mt-3 space-y-3">
          <label className="block text-sm">
            Academic year
            <input
              autoFocus
              className={`${inputClass} mt-1`}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="2027-28"
              aria-invalid={invalid ? true : undefined}
              aria-describedby={invalid ? `${titleId}-error` : undefined}
            />
          </label>
          <fieldset className="text-sm">
            <legend>Semesters</legend>
            <div className="mt-1 flex gap-4">
              {SEMESTERS.map((sem) => (
                <label key={sem} className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={semesters.includes(sem)}
                    onChange={(e) => setSemesters((cur) => (e.target.checked ? [...cur, sem] : cur.filter((s) => s !== sem)))}
                  />
                  {sem}
                </label>
              ))}
            </div>
          </fieldset>
          {invalid && (
            <p id={`${titleId}-error`} className="text-sm text-band-red">
              {invalid}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => ref.current?.close()}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Next
            </Button>
          </div>
        </form>
      )}
      {step.kind === 'confirm' && (
        <div className="mt-3 space-y-3">
          <p className="text-sm">
            Add {step.year} ({semestersText(step.semesters)}) to all {total} files?
          </p>
          <p className="text-xs text-slate-ink">Files that already have {step.year} are skipped. Every item starts as Not completed in {step.year}.</p>
          {failed && error && (
            <p role="alert" className="text-sm text-band-red">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setStep({ kind: 'input' })} disabled={busy}>
              Back
            </Button>
            <Button autoFocus variant="primary" onClick={() => void add(step.year, step.semesters)} disabled={busy}>
              {busy ? 'Adding' : `Add ${step.year}`}
            </Button>
          </div>
        </div>
      )}
      {step.kind === 'done' && (
        <div className="mt-3 space-y-3">
          <p role="status" className="text-sm">
            {step.added ? `Added to ${step.added} files, ${step.skipped} already had it.` : `Every file already has ${step.year}.`}
          </p>
          <div className="flex justify-end">
            <Button autoFocus variant="primary" onClick={() => ref.current?.close()}>
              Done
            </Button>
          </div>
        </div>
      )}
    </dialog>
  )
}
