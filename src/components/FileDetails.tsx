import { CRITERIA } from '../data/criteria'
import { useStore } from '../store'
import type { ChecklistItem, DeptFile, FilePatch } from '../types'
import { inputClass } from './ui'

const STAFF_LIST_ID = 'staff-suggestions'

/** Suggestions from the active faculty list. Free text is still allowed ("C1 Team"). */
export function StaffDatalist() {
  const { state } = useStore()
  return (
    <datalist id={STAFF_LIST_ID}>
      {state?.faculty
        .filter((f) => f.active)
        .map((f) => <option key={f.id} value={f.name} />)}
    </datalist>
  )
}

export function presentedInText(file: DeptFile): string {
  const { criteria, person } = file.presentedIn
  return [criteria, person].filter(Boolean).join(', ')
}

/** A checklist item while the file is being edited. `id` is null for an item not saved yet. */
export interface DraftItem {
  key: string
  id: string | null
  label: string
  note: string
  repeating: boolean
}

/** Every field the admin can change in edit mode. */
export interface Draft {
  title: string
  description: string
  maintainer: string
  criteria: string
  person: string
  /** Email the people added or removed on this save. Never stored. */
  notify: boolean
  items: DraftItem[]
}

export type UpdateDraft = (change: Partial<Draft>) => void

export function draftOf(file: DeptFile, items: ChecklistItem[]): Draft {
  return {
    title: file.title,
    description: file.description,
    maintainer: file.maintainer,
    criteria: file.presentedIn.criteria,
    person: file.presentedIn.person,
    notify: false,
    items: items.map((i) => ({ key: i.id, id: i.id, label: i.label, note: i.note, repeating: i.repeating })),
  }
}

/**
 * The file fields that differ from the snapshot taken when Edit was pressed, in FIELD_LABELS
 * order. Only these are sent, so edits made meanwhile in another tab are not overwritten.
 */
export function filePatchOf(initial: DeptFile, draft: Draft): FilePatch {
  const patch: FilePatch = {}
  const text = (key: 'title' | 'description' | 'maintainer') => {
    const value = draft[key].trim()
    if (value !== initial[key]) patch[key] = value
  }
  text('title')
  text('description')
  text('maintainer')
  // The stored proposed flag is kept as it is: the form no longer edits it.
  const presentedIn = { criteria: draft.criteria, person: draft.person.trim(), proposed: initial.presentedIn.proposed }
  if (JSON.stringify(presentedIn) !== JSON.stringify(initial.presentedIn)) patch.presentedIn = presentedIn
  return patch
}

/** Header inputs used by the file row in edit mode. */
export function MaintainerInput({ draft, update }: { draft: Draft; update: UpdateDraft }) {
  return (
    <input className={inputClass} list={STAFF_LIST_ID} aria-label="Maintainer" value={draft.maintainer} onChange={(e) => update({ maintainer: e.target.value })} />
  )
}

export function PresentedInInputs({ draft, update }: { draft: Draft; update: UpdateDraft }) {
  return (
    <span className="flex flex-col gap-1">
      <select className={inputClass} aria-label="Presented in criterion" value={draft.criteria} onChange={(e) => update({ criteria: e.target.value })}>
        <option value="">None</option>
        {CRITERIA.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
      <input
        className={inputClass}
        list={STAFF_LIST_ID}
        aria-label="Presenter"
        placeholder="Presenter"
        value={draft.person}
        onChange={(e) => update({ person: e.target.value })}
      />
      <NotifyCheckbox checked={draft.notify} onChange={(notify) => update({ notify })} />
    </span>
  )
}

/** The one-time choice to email the people added or removed by a save. */
export function NotifyCheckbox({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <span className="block">
      <label className="flex items-center gap-1.5 text-xs text-midnight">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        Notify
      </label>
      <span className="block text-xs text-slate-ink">Send a notification to the people added to or removed from this file when you save.</span>
    </span>
  )
}
