import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { periodLabel, periodsUpTo, remarkKey, sortFiles } from '../lib/scoring'
import { useStore, type Actions } from '../store'
import type { ChecklistItem, DeptFile, ItemPatch, ItemStatus, Period } from '../types'
import { Checklist, RemarkBox, type ChecklistEdit } from './Checklist'
import {
  draftOf,
  filePatchOf,
  MaintainerInput,
  presentedInText,
  PresentedInInputs,
  StaffDatalist,
  type Draft,
  type UpdateDraft,
} from './FileDetails'
import { Badge, BandLabel, Button, Chevron, Collapse, inputClass, Pct, ProgressBar } from './ui'

export function matchesQuery(file: DeptFile, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return [file.code, file.title, file.maintainer].some((v) => v.toLowerCase().includes(q))
}

/** Asks one row to open and scroll into view; `n` changes on every request so a repeat works. */
export interface FileFocus {
  id: string
  n: number
}

/**
 * Grid of file tiles, one open at a time. A container file (D13) opens into its own grid.
 * With `canEdit` (the admin's global Edit mode) every open tile is editable in place.
 */
export function FileList({
  files,
  query = '',
  focus = null,
  nested = false,
  canEdit = false,
}: {
  files: DeptFile[]
  query?: string
  focus?: FileFocus | null
  nested?: boolean
  canEdit?: boolean
}) {
  const { state } = useStore()
  const [openId, setOpenId] = useState<string | null>(null)
  if (!state) return null

  type Row = { file: DeptFile; children: DeptFile[] | null; forceOpen: boolean }
  const rows = sortFiles(files).flatMap((file): Row[] => {
    if (file.container) {
      const children = sortFiles(state.files.filter((f) => f.domain === file.container))
      const matching = children.filter((f) => matchesQuery(f, query))
      const selfMatch = matchesQuery(file, query)
      if (!selfMatch && matching.length === 0) return []
      return [{ file, children: selfMatch ? children : matching, forceOpen: !!query.trim() && !selfMatch && matching.length > 0 }]
    }
    return matchesQuery(file, query) ? [{ file, children: null, forceOpen: false }] : []
  })

  if (rows.length === 0) {
    return <p className="px-4 py-6 text-center text-sm text-slate-ink">No files match "{query}".</p>
  }

  return (
    <ul className={`grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 ${nested ? '' : 'bg-cream-light p-3 sm:p-4'}`}>
      {rows.map(({ file, children, forceOpen }) => (
        <FileRow
          key={file.id}
          file={file}
          childFiles={children}
          forceOpen={forceOpen}
          open={openId === file.id}
          setOpen={(v) => setOpenId((cur) => (v ? file.id : cur === file.id ? null : cur))}
          query={query}
          focus={focus?.id === file.id ? focus.n : 0}
          canEdit={canEdit}
        />
      ))}
    </ul>
  )
}

const muted = <span className="text-slate-ink">--</span>

/** Edit mode: the file and items as they were when the tile became editable (or was last saved), and the admin's draft. */
interface Editing {
  initial: DeptFile
  items: ChecklistItem[]
  draft: Draft
}

function FileRow({
  file,
  childFiles,
  forceOpen,
  open,
  setOpen,
  query,
  focus,
  canEdit,
}: {
  file: DeptFile
  childFiles: DeptFile[] | null
  forceOpen: boolean
  /** True when this is the grid's open tile; the grid keeps only one. */
  open: boolean
  setOpen: (open: boolean) => void
  query: string
  /** Non-zero when this row was asked to open and scroll into view. */
  focus: number
  /** Global Edit mode (admin only): an open tile is editable in place. */
  canEdit: boolean
}) {
  const { state, actions } = useStore()
  const [editing, setEditing] = useState<Editing | null>(null)
  // Stays true until the close animation ends, so the tile does not shrink around its own body.
  const [wide, setWide] = useState(false)
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  // Brief highlight ring after a domain box chip brought this file into view.
  const [flash, setFlash] = useState(false)
  const rowRef = useRef<HTMLLIElement>(null)
  const tileRef = useRef<HTMLDivElement>(null)
  // Set when the tile's header control had focus as it switched between view and edit shapes.
  const refocus = useRef(false)
  const items = useMemo(
    () => (state?.items ?? []).filter((i) => i.fileId === file.id).sort((a, b) => a.order - b.order),
    [state?.items, file.id],
  )
  const snapshot = (): Editing => ({ initial: file, items, draft: draftOf(file, items) })
  // An open tile is editable while Edit mode is on; turning it off drops unsaved drafts.
  const editable = canEdit && (open || forceOpen)
  if (editable !== (editing !== null)) {
    refocus.current = !!tileRef.current?.contains(document.activeElement)
    setEditing(editable ? snapshot() : null)
    setConfirmDelete(false)
  }
  const expanded = open || forceOpen || editing !== null
  if (expanded && !wide) setWide(true)
  const full = expanded || wide
  const panelId = `file-panel-${file.id}`
  const formId = `edit-${file.id}`
  const update: UpdateDraft = (change) => setEditing((e) => e && { ...e, draft: { ...e.draft, ...change } })

  useEffect(() => {
    if (!focus) return
    setOpen(true)
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    // Wait for the domain panel and this row to finish opening before scrolling.
    // scroll-mt-20 on the row keeps it clear of the sticky view bar.
    const timer = setTimeout(() => {
      rowRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
      const tile = tileRef.current
      ;(tile?.querySelector<HTMLElement>(`[aria-controls="${panelId}"]`) ?? tile)?.focus({ preventScroll: true })
      if (!reduce) setFlash(true)
    }, 350)
    return () => clearTimeout(timer)
  }, [focus])

  // The header control is a different element in each shape: keep focus on it across the switch.
  useEffect(() => {
    if (!refocus.current) return
    refocus.current = false
    tileRef.current?.querySelector<HTMLElement>(`[aria-controls="${panelId}"]`)?.focus()
  }, [editing !== null])

  useEffect(() => {
    if (!flash) return
    const timer = setTimeout(() => setFlash(false), 1500)
    return () => clearTimeout(timer)
  }, [flash])

  // Discards this file's unsaved changes; the tile stays editable.
  function cancel() {
    setEditing(snapshot())
    setConfirmDelete(false)
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!editing || saving) return
    setSaving(true)
    const next = await applyEdit(file.id, editing, actions)
    setSaving(false)
    // Edit mode may have been turned off meanwhile: then the tile is back in view mode.
    setEditing((cur) => cur && next)
  }

  return (
    <li ref={rowRef} className={`flex scroll-mt-20 items-stretch ${full ? 'col-span-full flex-col gap-2 sm:flex-row' : ''}`}>
      <form id={formId} onSubmit={save} />
      <div
        ref={tileRef}
        tabIndex={-1}
        className={`min-w-0 flex-1 overflow-hidden rounded-2xl border border-l-[3px] border-sand bg-white outline-none transition-[color,background-color,border-color,box-shadow] duration-300 ${
          editing ? 'border-l-coral' : 'border-l-sand'
        } ${flash ? 'ring-2 ring-coral-ink ring-offset-2 ring-offset-cream-light' : ''}`}
      >
        {editing ? (
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-2 bg-coral/5 px-4 py-3 sm:grid-cols-[auto_minmax(0,1fr)_9rem_9rem_10rem]">
            <StaffDatalist />
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-expanded
              aria-controls={panelId}
              aria-label={`Close ${file.code}`}
              className="mt-1 rounded-md p-0.5 hover:bg-cream focus-ring-light"
            >
              <Chevron open />
            </button>
            <div className="min-w-0 space-y-1">
              <span className="text-xl font-semibold leading-tight text-midnight">{file.code}</span>
              <input
                form={formId}
                required
                className={`${inputClass} font-semibold`}
                aria-label="Title"
                value={editing.draft.title}
                onChange={(e) => update({ title: e.target.value })}
              />
              <input
                className={`${inputClass} text-xs`}
                aria-label="Description"
                placeholder="One-line description"
                value={editing.draft.description}
                onChange={(e) => update({ description: e.target.value })}
              />
            </div>
            <div className="col-start-2 text-sm sm:col-start-auto">
              <span className="block text-[11px] text-slate-ink">Maintainer</span>
              <MaintainerInput draft={editing.draft} update={update} />
            </div>
            <div className="col-start-2 text-sm sm:col-start-auto">
              <span className="block text-[11px] text-slate-ink">Presented in</span>
              <PresentedInInputs draft={editing.draft} update={update} />
            </div>
            <div className="col-start-2 sm:col-start-auto">
              <CurrentScore file={file} />
            </div>
          </div>
        ) : (
          // One button for both shapes, so keyboard focus survives the tile opening and closing.
          <button
            type="button"
            onClick={() => setOpen(!expanded)}
            aria-expanded={expanded}
            aria-controls={panelId}
            className={`w-full text-left transition-colors hover:bg-cream focus-visible:bg-cream focus-ring-inset ${
              full
                ? 'grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-2 px-4 py-3 sm:grid-cols-[auto_minmax(0,1fr)_9rem_9rem_10rem]'
                : 'flex h-full flex-col gap-0.5 px-3 py-2.5'
            }`}
          >
            {full ? (
              <>
                <span className="pt-1.5">
                  <Chevron open={expanded} />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xl font-semibold leading-tight text-midnight">{file.code}</span>
                    {file.group && <Badge tone="outline">Part of {file.group}</Badge>}
                    {file.container && <Badge>{childFiles ? `${childFiles.length} files` : 'Container'}</Badge>}
                  </div>
                  <p className="text-sm font-semibold text-midnight">
                    {file.title}
                    {file.proposedTitle && <span className="font-normal italic text-slate-ink"> (proposed part title)</span>}
                  </p>
                  {file.description && <p className="text-xs text-slate-ink">{file.description}</p>}
                </div>
                <div className="col-start-2 min-w-0 text-sm sm:col-start-auto">
                  <span className="block text-[11px] text-slate-ink">Maintainer</span>
                  <span className="block truncate text-midnight" title={file.maintainer}>
                    {file.maintainer || muted}
                  </span>
                </div>
                <div className="col-start-2 min-w-0 text-sm sm:col-start-auto">
                  <span className="block text-[11px] text-slate-ink">Presented in</span>
                  <span className="block truncate text-midnight" title={presentedInText(file)}>
                    {presentedInText(file) || muted}
                  </span>
                </div>
                <div className="col-start-2 sm:col-start-auto">
                  <CurrentScore file={file} />
                </div>
              </>
            ) : (
              <TileBody file={file} childCount={childFiles?.length ?? null} />
            )}
          </button>
        )}

        <Collapse open={expanded} onExitComplete={() => setWide(false)}>
          <div id={panelId} className="space-y-4 border-t border-sand bg-cream-light px-4 py-4 sm:pl-11">
            {childFiles ? (
              <FileList files={childFiles} query={query} nested canEdit={canEdit} />
            ) : (
              <PeriodList file={file} items={items} edit={editing && { draft: editing.draft, update, formId }} />
            )}
          </div>
        </Collapse>
      </div>

      {editing && (
        <div className="flex shrink-0 flex-row flex-wrap gap-2 sm:w-20 sm:flex-col">
          {/* Keyed so React never reuses another button's node for this submit button (that made Edit submit on its own click). */}
          <Button key="save" type="submit" form={formId} variant="primary" disabled={saving}>
            {saving ? 'Saving' : 'Save'}
          </Button>
          <Button onClick={cancel} disabled={saving}>
            Cancel
          </Button>
          {!file.container &&
            (confirmDelete ? (
              <>
                <Button variant="danger" className="whitespace-normal text-xs" onClick={() => void actions.deleteFile(file.id)}>
                  Delete {file.code}
                </Button>
                <Button variant="ghost" className="text-xs" onClick={() => setConfirmDelete(false)}>
                  Keep
                </Button>
              </>
            ) : (
              <Button variant="ghost" className="text-xs text-band-red!" onClick={() => setConfirmDelete(true)}>
                Delete file
              </Button>
            ))}
        </div>
      )}
    </li>
  )
}

/**
 * Saves only what changed since the snapshot: the file fields, then removed and edited items,
 * then new items. When everything was saved, returns a fresh snapshot of the saved values.
 * If a write fails, returns the edit with what was saved moved into its snapshot, so pressing
 * Save again does not repeat it.
 */
async function applyEdit(fileId: string, { initial, items, draft }: Editing, actions: Actions): Promise<Editing> {
  let base = initial
  let before = items
  const draftItems = [...draft.items]
  const left = () => ({ initial: base, items: before, draft: { ...draft, items: draftItems } })

  const patch = filePatchOf(base, draft)
  if (Object.keys(patch).length) {
    if (!(await actions.updateFile(fileId, patch))) return left()
    base = { ...base, ...patch }
  }

  for (const item of items) {
    const d = draftItems.find((x) => x.id === item.id)
    if (!d) {
      if (!(await actions.deleteItem(item.id))) return left()
      before = before.filter((i) => i.id !== item.id)
      continue
    }
    const p: ItemPatch = {}
    if (d.label.trim() && d.label.trim() !== item.label) p.label = d.label.trim()
    if (d.note.trim() !== item.note) p.note = d.note.trim()
    if (d.repeating !== item.repeating) p.repeating = d.repeating
    if (Object.keys(p).length) {
      if (!(await actions.updateItem(item.id, p))) return left()
      before = before.map((i) => (i.id === item.id ? { ...i, ...p } : i))
    }
  }

  for (const [n, d] of draftItems.entries()) {
    if (d.id || !d.label.trim()) continue
    const created = await actions.addItem(fileId, d.label)
    if (!created) return left()
    draftItems[n] = { ...d, id: created.id }
    before = [...before, created]
    if (d.note.trim() || d.repeating) {
      if (!(await actions.updateItem(created.id, { note: d.note.trim(), repeating: d.repeating }))) return left()
      before = before.map((i) => (i.id === created.id ? { ...i, note: d.note.trim(), repeating: d.repeating } : i))
    }
  }
  return { initial: base, items: before, draft: draftOf(base, before) }
}

/** What a collapsed tile shows: code, title, description, then maintainer, current % and bar. */
function TileBody({ file, childCount }: { file: DeptFile; childCount: number | null }) {
  const { state, currentPeriod, scoresFor } = useStore()
  const score = scoresFor('all')?.file.get(file.id) ?? null
  const hasRemark = !!currentPeriod && !!state?.remarks[remarkKey(file.id, currentPeriod)]
  return (
    <>
      <span className="flex items-center gap-2">
        <span className="text-xl font-semibold leading-tight text-midnight">{file.code}</span>
        {file.group && <Badge tone="outline">Part of {file.group}</Badge>}
        {file.container && <Badge>{childCount === null ? 'Container' : `${childCount} files`}</Badge>}
        {hasRemark && <span className="ml-auto"><RemarkMarker /></span>}
      </span>
      <span className="block truncate text-sm font-semibold text-midnight" title={file.title}>
        {file.title}
      </span>
      <span className="block h-4 truncate text-xs text-slate-ink" title={file.description}>
        {file.description}
      </span>
      <span className="mt-auto block pt-1.5">
        <span className="mb-1 flex items-baseline justify-between gap-2">
          <span className="min-w-0 truncate text-[11px] text-slate-ink" title={file.maintainer}>
            {file.maintainer || '--'}
          </span>
          <Pct score={score} className="text-sm" />
        </span>
        <ProgressBar score={score} />
      </span>
    </>
  )
}

/** The file's total across all its years: label, percentage and bar. */
function CurrentScore({ file }: { file: DeptFile }) {
  const { scoresFor } = useStore()
  const score = scoresFor('all')?.file.get(file.id) ?? null
  return (
    <>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[11px] text-slate-ink">All years</span>
        <Pct score={score} />
      </div>
      <ProgressBar score={score} />
      <BandLabel score={score} />
    </>
  )
}

/** The file's own years, newest first, each with a row per period that opens into its checklist and remark. */
function PeriodList({ file, items, edit }: { file: DeptFile; items: ChecklistItem[]; edit: ChecklistEdit | null }) {
  const { state, currentPeriod, isAdmin } = useStore()
  if (!state) return null
  const years = [...(state.fileYears[file.id] ?? [])].sort().reverse()

  return (
    <section>
      {isAdmin && (
        <div className="mb-2 flex justify-end">
          <AddYearForm fileId={file.id} />
        </div>
      )}
      {years.length === 0 ? (
        <p className="text-sm text-slate-ink">No years yet.</p>
      ) : (
        <ul className="divide-y divide-sand overflow-hidden rounded-xl border border-sand bg-white">
          {years.flatMap((ay) => {
            // A year that has not started yet has no periods, but still shows so it can be removed.
            const periods = periodsUpTo([ay], currentPeriod)
            return [
              <YearHeading key={ay} fileId={file.id} ay={ay} canRemove={edit !== null} />,
              ...(periods.length === 0
                ? [
                    <li key={`${ay}-none`} className="px-3 py-2 text-sm text-slate-ink">
                      No periods yet
                    </li>,
                  ]
                : periods.map((p) => (
                    <PeriodRow
                      key={periodLabel(p)}
                      file={file}
                      period={p}
                      items={items}
                      edit={edit}
                      current={p.ay === currentPeriod.ay && p.sem === currentPeriod.sem}
                    />
                  ))),
            ]
          })}
        </ul>
      )}
    </section>
  )
}

function AddYearForm({ fileId }: { fileId: string }) {
  const { actions } = useStore()
  const [ay, setAy] = useState('')

  async function add(e: FormEvent) {
    e.preventDefault()
    if (await actions.addFileYear(fileId, ay)) setAy('')
  }

  return (
    <form onSubmit={add} className="flex items-center gap-1.5">
      <input className={`${inputClass} w-24`} value={ay} onChange={(e) => setAy(e.target.value)} placeholder="2021-22" aria-label="Year to add" required />
      <Button type="submit">Add year</Button>
    </form>
  )
}

function YearHeading({ fileId, ay, canRemove }: { fileId: string; ay: string; canRemove: boolean }) {
  const { actions } = useStore()
  const [confirm, setConfirm] = useState(false)
  return (
    <li className="flex items-center justify-between gap-2 bg-cream px-3 py-1.5">
      <span className="text-xs font-semibold uppercase tracking-wide text-midnight">AY {ay}</span>
      {canRemove &&
        (confirm ? (
          <span className="flex items-center gap-1">
            <Button variant="danger" className="text-xs" onClick={() => void actions.removeFileYear(fileId, ay)}>
              Remove {ay}
            </Button>
            <Button variant="ghost" className="text-xs" onClick={() => setConfirm(false)}>
              Keep
            </Button>
          </span>
        ) : (
          <Button variant="ghost" className="text-xs text-band-red!" onClick={() => setConfirm(true)}>
            Remove year
          </Button>
        ))}
    </li>
  )
}

function PeriodRow({
  file,
  period,
  items,
  edit,
  current,
}: {
  file: DeptFile
  period: Period
  items: ChecklistItem[]
  edit: ChecklistEdit | null
  /** The period today falls in: starts open and carries the Current badge. */
  current: boolean
}) {
  const { state, scoresFor, isAdmin, actions } = useStore()
  const [open, setOpen] = useState(current)
  const [running, setRunning] = useState(false)
  const score = scoresFor(period)?.file.get(file.id) ?? null
  const remark = state?.remarks[remarkKey(file.id, period)] ?? ''
  const panelId = `period-${file.id}-${period.ay}-${period.sem}`

  // One request per item, in order, so each is saved and logged like a single click.
  async function setAll(status: ItemStatus) {
    setRunning(true)
    try {
      for (const item of items) await actions.setStatus(item.id, period, status)
    } finally {
      setRunning(false)
    }
  }

  return (
    <li>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={panelId}
        className="grid w-full grid-cols-[auto_minmax(0,1fr)_3.5rem] items-center gap-x-3 px-3 py-2 text-left transition-colors hover:bg-cream focus-visible:bg-cream focus-ring-inset sm:grid-cols-[auto_minmax(0,1fr)_12rem_3.5rem]"
      >
        <Chevron open={open} />
        <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-midnight">
          {periodLabel(period)}
          {current && <Badge tone="outline">Current</Badge>}
          {remark && <RemarkMarker />}
        </span>
        <span className="hidden sm:block">
          <ProgressBar score={score} />
        </span>
        <Pct score={score} className="text-right text-sm" />
      </button>
      <Collapse open={open}>
        <div id={panelId} className="space-y-3 border-t border-sand bg-cream-light px-3 py-3">
          <div>
            <ProgressBar score={score} />
            <BandLabel score={score} />
          </div>
          {isAdmin && items.length > 0 && (
            <div className="flex gap-2">
              <Button variant="ghost" className="text-xs" disabled={running} onClick={() => void setAll('completed')}>
                All completed
              </Button>
              <Button variant="ghost" className="text-xs" disabled={running} onClick={() => void setAll('na')}>
                All N/A
              </Button>
            </div>
          )}
          <Checklist items={items} period={period} edit={edit} />
          <RemarkBox fileId={file.id} period={period} remark={remark} score={score} />
        </div>
      </Collapse>
    </li>
  )
}

function RemarkMarker() {
  return (
    <span className="inline-flex text-coral-ink" title="Has a remark">
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden="true">
        <path
          d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </svg>
      <span className="sr-only">Has a remark</span>
    </span>
  )
}
