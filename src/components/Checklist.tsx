import { useId, useRef, useState, type ReactNode } from 'react'
import { getStatus, periodLabel, roundScore, STATUS_LABELS, STATUS_ORDER, statusKey } from '../lib/scoring'
import { ITEM_REMARK_MAX } from '../repo/shared'
import { useStore } from '../store'
import type { ChecklistItem, ItemStatus, Period } from '../types'
import type { Draft, DraftItem, UpdateDraft } from './FileDetails'
import { Badge, Button, inputClass } from './ui'

// Status colours follow the score bands: green, amber, crimson (not coral), slate. Every chip and pill keeps its label.
const SELECTED: Record<ItemStatus, string> = {
  completed: 'border-band-green bg-band-green text-white',
  partial: 'border-band-amber-ink bg-band-amber text-midnight',
  not_completed: 'border-band-red bg-band-red text-white',
  na: 'border-slate-ink bg-slate-ink text-white',
}

const PILL: Record<ItemStatus, string> = {
  completed: 'bg-band-green/12 text-band-green ring-band-green/30',
  partial: 'bg-band-amber/12 text-band-amber-ink ring-band-amber/50',
  not_completed: 'bg-band-red/12 text-band-red ring-band-red/30',
  na: 'bg-slate-ink/12 text-slate-ink ring-slate-ink/30',
}

export function StatusPill({ status }: { status: ItemStatus }) {
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${PILL[status]}`}>
      {STATUS_LABELS[status]}
    </span>
  )
}

/** The admin's status choice. A legacy Partial shows read-only before the chips; picking a chip replaces it. */
export function StatusChips({ value, onChange, label }: { value: ItemStatus; onChange: (s: ItemStatus) => void; label: string }) {
  return (
    <>
      {!STATUS_ORDER.includes(value) && <StatusPill status={value} />}
      <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={`Status of ${label}`}>
        {STATUS_ORDER.map((s) => {
          const on = value === s
          return (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => !on && onChange(s)}
              className={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors focus-ring-light ${
                on ? SELECTED[s] : 'border-sand-strong bg-white text-slate-ink hover:border-midnight hover:text-midnight'
              }`}
            >
              {STATUS_LABELS[s]}
            </button>
          )
        })}
      </div>
    </>
  )
}

export interface ChecklistEdit {
  draft: Draft
  update: UpdateDraft
  /** Item labels belong to the file's edit form, so Save checks they are filled in. */
  formId: string
}

/**
 * One period's checklist. The admin sets statuses at any time; in edit mode the labels,
 * notes and the repeating flag become inputs, with Remove and an "Add item" row.
 */
export function Checklist({ items, period, edit }: { items: ChecklistItem[]; period: Period; edit: ChecklistEdit | null }) {
  const { state, isAdmin, actions } = useStore()
  if (!state) return null
  if (edit) return <ChecklistEditor period={period} edit={edit} />

  return items.length === 0 ? (
    <p className="text-sm text-slate-ink">No checklist items yet.</p>
  ) : (
    <ul className="divide-y divide-sand rounded-xl border border-sand bg-white">
      {items.map((item) => {
        const status = getStatus(state, item.id, period)
        return (
          <li key={item.id} className="px-3 py-2.5">
            <ItemRemark itemId={item.id} label={item.label} period={period}>
              {(remarkButton) => (
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <ItemText item={item} />
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {isAdmin ? (
                      <StatusChips value={status} label={item.label} onChange={(s) => void actions.setStatus(item.id, period, s)} />
                    ) : (
                      <StatusPill status={status} />
                    )}
                    {remarkButton}
                  </div>
                </div>
              )}
            </ItemRemark>
          </li>
        )
      })}
    </ul>
  )
}

function ChecklistEditor({ period, edit: { draft, update, formId } }: { period: Period; edit: ChecklistEdit }) {
  const { state, actions } = useStore()
  const [label, setLabel] = useState('')
  if (!state) return null
  const setItem = (key: string, change: Partial<DraftItem>) =>
    update({ items: draft.items.map((i) => (i.key === key ? { ...i, ...change } : i)) })

  function add() {
    if (!label.trim()) return
    update({ items: [...draft.items, { key: crypto.randomUUID(), id: null, label: label.trim(), note: '', repeating: false }] })
    setLabel('')
  }

  return (
    <div className="space-y-2">
      {draft.items.length === 0 ? (
        <p className="text-sm text-slate-ink">No checklist items yet.</p>
      ) : (
        <ul className="divide-y divide-sand rounded-xl border border-sand bg-white">
          {draft.items.map((item) => (
            <li key={item.key} className="space-y-2 px-3 py-2.5">
              <ItemRemark itemId={item.id} label={item.label} period={period}>
                {(remarkButton) => (
                  <>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <input
                        form={formId}
                        required
                        className={inputClass}
                        aria-label="Checklist item"
                        value={item.label}
                        onChange={(e) => setItem(item.key, { label: e.target.value })}
                      />
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {item.id ? (
                          <StatusChips
                            value={getStatus(state, item.id, period)}
                            label={item.label}
                            onChange={(s) => void actions.setStatus(item.id!, period, s)}
                          />
                        ) : (
                          <Badge tone="outline">New, saved with Save</Badge>
                        )}
                        {remarkButton}
                        <Button
                          variant="ghost"
                          className="text-band-red!"
                          onClick={() => update({ items: draft.items.filter((i) => i.key !== item.key) })}
                        >
                          Remove
                        </Button>
                      </div>
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <input
                        className={`${inputClass} text-xs`}
                        aria-label={`Note on ${item.label}`}
                        placeholder="Note (optional)"
                        value={item.note}
                        onChange={(e) => setItem(item.key, { note: e.target.value })}
                      />
                      <label className="flex shrink-0 items-center gap-1.5 text-xs text-midnight">
                        <input type="checkbox" checked={item.repeating} onChange={(e) => setItem(item.key, { repeating: e.target.checked })} />
                        Repeating (one row per batch)
                      </label>
                    </div>
                  </>
                )}
              </ItemRemark>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <input
          className={inputClass}
          placeholder="New checklist item"
          aria-label="New checklist item"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              add()
            }
          }}
        />
        <Button onClick={add} disabled={!label.trim()}>
          Add item
        </Button>
      </div>
    </div>
  )
}

/**
 * The admin's remark on a file for one period. The admin edits it (saved on blur or with Save);
 * viewers see it read-only, or nothing when it is empty. It stands out while the file is below 100%.
 */
export function RemarkBox({ fileId, period, remark, score }: { fileId: string; period: Period; remark: string; score: number | null }) {
  const { isAdmin, actions } = useStore()
  const [draft, setDraft] = useState(remark)
  const [base, setBase] = useState(remark)
  const sending = useRef<string | null>(null)
  const id = useId()

  // Follow changes from elsewhere (another tab) unless the admin is mid-edit.
  if (remark !== base) {
    setBase(remark)
    if (draft === base) setDraft(remark)
  }

  if (!isAdmin && !remark) return null
  const incomplete = score !== null && (roundScore(score) ?? 0) < 100
  const dirty = draft.trim() !== remark

  async function save() {
    const text = draft.trim()
    if (text === remark || text === sending.current) return
    sending.current = text
    if (await actions.setRemark(fileId, period, text)) setDraft(text)
    sending.current = null
  }

  return (
    <div className={`rounded-xl border p-3 ${incomplete ? 'border-coral/60 border-l-4 border-l-coral bg-coral/5' : 'border-sand bg-white'}`}>
      <label htmlFor={id} className={`mb-1 block text-xs font-semibold ${incomplete ? 'text-midnight' : 'text-slate-ink'}`}>
        {incomplete ? 'Remark: why is this file not complete?' : 'Remark'}
      </label>
      {isAdmin ? (
        <>
          <textarea
            id={id}
            className={`${inputClass} min-h-16`}
            value={draft}
            placeholder={`Remark for ${periodLabel(period)}`}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => void save()}
          />
          {dirty && (
            <Button variant="primary" className="mt-2" onClick={() => void save()}>
              Save remark
            </Button>
          )}
        </>
      ) : (
        <p id={id} className="whitespace-pre-wrap text-sm text-midnight">
          {remark}
        </p>
      )}
    </div>
  )
}

function NoteIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" aria-hidden="true">
      <path fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" d="M3 2.75h10v7.5L10.25 13H3zM5.5 6h5M5.5 8.5h3" />
    </svg>
  )
}

/**
 * The remark on one checklist item for one period. `children` lays out the row and places the
 * admin's Remark button (null for viewers and for items not saved yet). Under the row: the saved
 * remark as quiet text for everyone, or, while the admin edits it, a text area with Save and Cancel.
 */
function ItemRemark({
  itemId,
  label,
  period,
  children,
}: {
  itemId: string | null
  label: string
  period: Period
  children: (remarkButton: ReactNode) => ReactNode
}) {
  const { state, isAdmin, actions } = useStore()
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const id = useId()
  const remark = (itemId && state?.itemRemarks[statusKey(itemId, period)]) || ''
  const open = draft !== null

  function close() {
    setDraft(null)
    button.current?.focus()
  }

  async function save() {
    if (!itemId || draft === null || saving) return
    setSaving(true)
    const saved = await actions.setItemRemark(itemId, period, draft)
    setSaving(false)
    if (saved) close()
  }

  const remarkButton =
    isAdmin && itemId ? (
      <button
        ref={button}
        type="button"
        onClick={() => (open ? close() : setDraft(remark))}
        aria-expanded={open}
        aria-controls={open ? `${id}-editor` : undefined}
        aria-label={`${remark ? 'Edit remark' : 'Remark'} on ${label}`}
        className="inline-flex items-center gap-1 rounded-md border border-dashed border-sand-strong bg-white px-2 py-0.5 text-xs font-medium text-midnight transition-colors hover:border-midnight hover:bg-cream focus-ring-light"
      >
        <NoteIcon />
        {remark ? 'Edit remark' : 'Remark'}
        {remark && <span className="h-1.5 w-1.5 rounded-full bg-coral-ink" aria-hidden="true" />}
      </button>
    ) : null

  return (
    <>
      {children(remarkButton)}
      {open ? (
        <div id={`${id}-editor`} className="mt-2 space-y-1.5">
          <textarea
            autoFocus
            className={`${inputClass} min-h-16 text-sm`}
            aria-label={`Remark on ${label}`}
            aria-describedby={`${id}-count`}
            maxLength={ITEM_REMARK_MAX}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                close()
              }
            }}
          />
          <div className="flex items-center justify-between gap-2">
            <span id={`${id}-count`} className="text-xs tabular-nums text-slate-ink">
              {draft.length}/{ITEM_REMARK_MAX}
            </span>
            <span className="flex gap-2">
              <Button variant="ghost" onClick={close} disabled={saving}>
                Cancel
              </Button>
              <Button variant="primary" onClick={() => void save()} disabled={saving || draft.trim() === remark}>
                {saving ? 'Saving' : 'Save'}
              </Button>
            </span>
          </div>
        </div>
      ) : (
        remark && (
          <p className="mt-1.5 flex items-start gap-1.5 text-xs text-slate-ink">
            <NoteIcon />
            <span className="sr-only">Remark: </span>
            <span className="min-w-0 whitespace-pre-wrap break-words">{remark}</span>
          </p>
        )
      )}
    </>
  )
}

function ItemText({ item }: { item: ChecklistItem }) {
  return (
    <div className="min-w-0">
      <p className="text-sm text-midnight">
        {item.label} {item.repeating && <Badge tone="outline">Repeating</Badge>}
      </p>
      {item.note && <p className="mt-0.5 whitespace-pre-wrap text-xs text-slate-ink">{item.note}</p>}
    </div>
  )
}
