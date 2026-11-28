import { useId, useRef, useState, type FormEvent } from 'react'
import { getStatus, periodLabel, roundScore, STATUS_LABELS, STATUS_ORDER } from '../lib/scoring'
import { useStore } from '../store'
import type { ChecklistItem, ItemPatch, ItemStatus, Period } from '../types'
import { Badge, Button, inputClass } from './ui'

const SELECTED: Record<ItemStatus, string> = {
  completed: 'border-band-green-ink bg-band-green-ink text-white',
  partial: 'border-amber bg-amber text-navy-deep',
  not_completed: 'border-band-red bg-band-red text-white',
  na: 'border-stone-600 bg-stone-600 text-white',
}

const PILL: Record<ItemStatus, string> = {
  completed: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  partial: 'bg-amber-50 text-amber-800 ring-amber-200',
  not_completed: 'bg-rose-50 text-rose-800 ring-rose-200',
  na: 'bg-stone-100 text-stone-600 ring-stone-200',
}

export function StatusPill({ status }: { status: ItemStatus }) {
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${PILL[status]}`}>
      {STATUS_LABELS[status]}
    </span>
  )
}

export function StatusChips({ value, onChange, label }: { value: ItemStatus; onChange: (s: ItemStatus) => void; label: string }) {
  return (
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
            className={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange ${
              on ? SELECTED[s] : 'border-stone-300 bg-white text-stone-600 hover:border-orange hover:text-navy'
            }`}
          >
            {STATUS_LABELS[s]}
          </button>
        )
      })}
    </div>
  )
}

export function Checklist({ items, fileId, period }: { items: ChecklistItem[]; fileId: string; period: Period }) {
  const { state, isAdmin, actions } = useStore()
  if (!state) return null

  return (
    <div className="space-y-2">
      {items.length === 0 ? (
        <p className="text-sm text-stone-600">No checklist items yet.</p>
      ) : (
        <ul className="divide-y divide-stone-100 rounded-md border border-stone-200 bg-white">
          {items.map((item) => {
            const status = getStatus(state, item.id, period)
            return isAdmin ? (
              <AdminItem key={item.id} item={item} status={status} onStatus={(s) => void actions.setStatus(item.id, period, s)} />
            ) : (
              <li key={item.id} className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-start sm:justify-between">
                <ItemText item={item} />
                <StatusPill status={status} />
              </li>
            )
          })}
        </ul>
      )}
      {isAdmin && <AddItemForm fileId={fileId} />}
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
    <div className={`rounded-md border p-3 ${incomplete ? 'border-orange/60 border-l-4 border-l-orange bg-orange/5' : 'border-stone-200 bg-white'}`}>
      <label htmlFor={id} className={`mb-1 block text-xs font-semibold ${incomplete ? 'text-navy-deep' : 'text-stone-600'}`}>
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
        <p id={id} className="whitespace-pre-wrap text-sm text-stone-800">
          {remark}
        </p>
      )}
    </div>
  )
}

function ItemText({ item }: { item: ChecklistItem }) {
  return (
    <div className="min-w-0">
      <p className="text-sm text-stone-800">
        {item.label} {item.repeating && <Badge tone="outline">Repeating</Badge>}
      </p>
      {item.note && <p className="mt-0.5 whitespace-pre-wrap text-xs text-stone-600">{item.note}</p>}
    </div>
  )
}

function AdminItem({ item, status, onStatus }: { item: ChecklistItem; status: ItemStatus; onStatus: (s: ItemStatus) => void }) {
  const { actions } = useStore()
  const [editing, setEditing] = useState(false)
  const [label, setLabel] = useState(item.label)
  const [note, setNote] = useState(item.note)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [base, setBase] = useState({ label: item.label, note: item.note })

  function startEdit() {
    setBase({ label: item.label, note: item.note })
    setLabel(item.label)
    setNote(item.note)
    setConfirmDelete(false)
    setEditing(true)
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    const patch: ItemPatch = {}
    if (label.trim() && label.trim() !== base.label) patch.label = label.trim()
    if (note.trim() !== base.note) patch.note = note.trim()
    if (Object.keys(patch).length) await actions.updateItem(item.id, patch)
    setEditing(false)
  }

  return (
    <li className="px-3 py-2.5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <ItemText item={item} />
        <div className="flex shrink-0 items-center gap-2">
          <StatusChips value={status} label={item.label} onChange={onStatus} />
          <Button variant="ghost" className="px-2 py-0.5 text-xs" onClick={() => (editing ? setEditing(false) : startEdit())} aria-expanded={editing}>
            {editing ? 'Close' : 'Edit'}
          </Button>
        </div>
      </div>
      {editing && (
        <form onSubmit={save} className="mt-3 space-y-2 rounded-md border border-stone-200 bg-surface p-3">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-stone-600">Item</span>
            <input className={inputClass} value={label} onChange={(e) => setLabel(e.target.value)} required />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-stone-600">Note</span>
            <textarea className={`${inputClass} min-h-16`} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <label className="flex items-center gap-2 text-sm text-stone-700">
            <input type="checkbox" checked={item.repeating} onChange={(e) => void actions.updateItem(item.id, { repeating: e.target.checked })} />
            Repeating item (for example, one row per project batch)
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary">
              Save
            </Button>
            <Button onClick={() => setEditing(false)}>Cancel</Button>
            <span className="flex-1" />
            {confirmDelete ? (
              <>
                <Button variant="danger" onClick={() => void actions.deleteItem(item.id)}>
                  Delete item
                </Button>
                <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                  Keep
                </Button>
              </>
            ) : (
              <Button variant="ghost" className="text-rose-700" onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
            )}
          </div>
        </form>
      )}
    </li>
  )
}

function AddItemForm({ fileId }: { fileId: string }) {
  const { actions } = useStore()
  const [label, setLabel] = useState('')

  async function add(e: FormEvent) {
    e.preventDefault()
    if (!label.trim()) return
    const created = await actions.addItem(fileId, label)
    if (created) setLabel('')
  }

  return (
    <form onSubmit={add} className="flex gap-2">
      <input
        className={inputClass}
        placeholder="New checklist item"
        aria-label="New checklist item"
        value={label}
        onChange={(e) => setLabel(e.target.value)}
      />
      <Button type="submit" disabled={!label.trim()}>
        Add item
      </Button>
    </form>
  )
}
