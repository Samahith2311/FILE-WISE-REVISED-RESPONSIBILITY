import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { SEMESTERS } from '../lib/scoring'
import { checkSemesters, checkYearLabel } from '../repo/shared'
import { useStore } from '../store'
import type { DeptFile, DomainId, Semester } from '../types'
import { StaffDatalist } from './FileDetails'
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
            Added to {step.added} files, {step.skipped} already had it.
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
