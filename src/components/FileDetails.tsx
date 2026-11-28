import type { ReactNode } from 'react'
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
  const { criteria, person, proposed } = file.presentedIn
  const text = [criteria, person].filter(Boolean).join(', ')
  return text ? `${text}${proposed ? ' (proposed)' : ''}` : ''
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
  previousMaintainer: string
  criteria: string
  person: string
  proposed: boolean
  previousPresentation: string
  relatedCriteria: string[]
  physicalLocation: string
  notes: string
  items: DraftItem[]
}

export type UpdateDraft = (change: Partial<Draft>) => void

export function draftOf(file: DeptFile, items: ChecklistItem[]): Draft {
  return {
    title: file.title,
    description: file.description,
    maintainer: file.maintainer,
    previousMaintainer: file.previousMaintainer,
    criteria: file.presentedIn.criteria,
    person: file.presentedIn.person,
    proposed: file.presentedIn.proposed,
    previousPresentation: file.previousPresentation,
    relatedCriteria: file.relatedCriteria,
    physicalLocation: file.physicalLocation,
    notes: file.notes,
    items: items.map((i) => ({ key: i.id, id: i.id, label: i.label, note: i.note, repeating: i.repeating })),
  }
}

/**
 * The file fields that differ from the snapshot taken when Edit was pressed, in FIELD_LABELS
 * order. Only these are sent, so edits made meanwhile in another tab are not overwritten.
 */
export function filePatchOf(initial: DeptFile, draft: Draft): FilePatch {
  const patch: FilePatch = {}
  const text = (key: 'title' | 'description' | 'maintainer' | 'previousMaintainer') => {
    const value = draft[key].trim()
    if (value !== initial[key]) patch[key] = value
  }
  text('title')
  text('description')
  text('maintainer')
  text('previousMaintainer')
  const presentedIn = { criteria: draft.criteria, person: draft.person.trim(), proposed: draft.proposed }
  if (JSON.stringify(presentedIn) !== JSON.stringify(initial.presentedIn)) patch.presentedIn = presentedIn
  if (draft.previousPresentation.trim() !== initial.previousPresentation) patch.previousPresentation = draft.previousPresentation.trim()
  const related = CRITERIA.filter((c) => draft.relatedCriteria.includes(c))
  if (related.join() !== initial.relatedCriteria.join()) patch.relatedCriteria = [...related]
  if (draft.physicalLocation.trim() !== initial.physicalLocation) patch.physicalLocation = draft.physicalLocation.trim()
  if (draft.notes.trim() !== initial.notes) patch.notes = draft.notes.trim()
  return patch
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-stone-600">{label}</dt>
      <dd className="mt-0.5 text-sm text-stone-800">{children}</dd>
    </div>
  )
}

const empty = <span className="text-stone-600">Not set</span>

/** The file's secondary fields. In edit mode they become inputs in place. */
export function FileDetails({ file, draft, update }: { file: DeptFile; draft: Draft | null; update: UpdateDraft }) {
  if (draft) {
    return (
      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
        <StaffDatalist />
        <Field label="Previous maintainer">
          <input
            className={inputClass}
            list={STAFF_LIST_ID}
            aria-label="Previous maintainer"
            value={draft.previousMaintainer}
            onChange={(e) => update({ previousMaintainer: e.target.value })}
          />
        </Field>
        <Field label="Previous presentation">
          <input
            className={inputClass}
            aria-label="Previous presentation"
            value={draft.previousPresentation}
            onChange={(e) => update({ previousPresentation: e.target.value })}
          />
        </Field>
        <Field label="Related criteria">
          <span className="flex flex-wrap gap-x-3 gap-y-1">
            {CRITERIA.map((c) => (
              <label key={c} className="flex items-center gap-1 text-sm text-stone-700">
                <input
                  type="checkbox"
                  checked={draft.relatedCriteria.includes(c)}
                  onChange={(e) =>
                    update({ relatedCriteria: e.target.checked ? [...draft.relatedCriteria, c] : draft.relatedCriteria.filter((x) => x !== c) })
                  }
                />
                {c}
              </label>
            ))}
          </span>
        </Field>
        <Field label="Physical location">
          <input
            className={inputClass}
            aria-label="Physical location"
            placeholder="e.g. HoD cabin, cupboard 2, shelf 3"
            value={draft.physicalLocation}
            onChange={(e) => update({ physicalLocation: e.target.value })}
          />
        </Field>
        <div className="sm:col-span-2 lg:col-span-4">
          <Field label="Notes">
            <textarea className={`${inputClass} min-h-16`} aria-label="Notes" value={draft.notes} onChange={(e) => update({ notes: e.target.value })} />
          </Field>
        </div>
      </dl>
    )
  }

  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
      <Field label="Previous maintainer">{file.previousMaintainer || empty}</Field>
      <Field label="Previous presentation">{file.previousPresentation || empty}</Field>
      <Field label="Related criteria">{file.relatedCriteria.length ? file.relatedCriteria.join(', ') : empty}</Field>
      <Field label="Physical location">{file.physicalLocation || empty}</Field>
      <div className="sm:col-span-2">
        <Field label="Notes">{file.notes ? <span className="whitespace-pre-wrap">{file.notes}</span> : empty}</Field>
      </div>
    </dl>
  )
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
      <label className="flex items-center gap-1.5 text-xs text-stone-700">
        <input type="checkbox" checked={draft.proposed} onChange={(e) => update({ proposed: e.target.checked })} />
        Proposed
      </label>
    </span>
  )
}
