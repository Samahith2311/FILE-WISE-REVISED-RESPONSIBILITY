/** Validation and activity-log wording shared by LocalRepo and SupabaseRepo. */
import { sortYears } from '../lib/scoring'
import type { AppState, ChecklistItem, Period, DeptFile, Faculty, FacultyPatch, FilePatch, ItemPatch, NewFileInput } from '../types'

export const FIELD_LABELS: Record<keyof FilePatch, string> = {
  title: 'title',
  description: 'description',
  maintainer: 'maintainer',
  previousMaintainer: 'previous maintainer',
  presentedIn: 'presented in',
  previousPresentation: 'previous presentation',
  relatedCriteria: 'related criteria',
  physicalLocation: 'physical location',
  notes: 'notes',
}

/** Validates the input and builds the new file. `order` is set by the repo. */
export function newFile(input: NewFileInput, existing: DeptFile[]): DeptFile {
  const code = input.code.trim().toUpperCase()
  if (!/^[ADP]\d{2}(\.\d+)?$/.test(code)) throw new Error('Code must look like D34, A53 or P08.4.')
  if (code[0] !== input.domain) throw new Error(`Code ${code} does not belong to domain ${input.domain}.`)
  if (existing.some((f) => f.code === code)) throw new Error(`${code} already exists.`)
  if (!input.title.trim()) throw new Error('Enter a title.')
  return {
    id: code,
    code,
    domain: input.domain,
    order: 0,
    title: input.title.trim(),
    description: '',
    proposedTitle: false,
    group: /^(P\d{2})\.\d+$/.exec(code)?.[1] ?? null,
    container: null,
    maintainer: input.maintainer?.trim() ?? '',
    previousMaintainer: '',
    presentedIn: { criteria: '', person: '', proposed: false },
    previousPresentation: '',
    relatedCriteria: [],
    physicalLocation: '',
    notes: '',
  }
}

/** The longest year label (the database checks the same). */
export const YEAR_LABEL_MAX = 20

/**
 * Trims a typed year label ("2027-28", "2027", "Summer 2028") and checks it: not empty, at most
 * YEAR_LABEL_MAX characters, and not one of `existing` (ignoring case and surrounding spaces).
 */
export function checkYearLabel(label: string, existing: string[]): string {
  const year = label.trim()
  if (!year) throw new Error('Enter a year.')
  if ([...year].length > YEAR_LABEL_MAX) throw new Error(`A year can be at most ${YEAR_LABEL_MAX} characters.`)
  const same = existing.find((y) => y.trim().toLowerCase() === year.toLowerCase())
  if (same !== undefined) throw new Error(`${same} already exists.`)
  return year
}

/** The longest remark on one checklist item (the database checks the same). */
export const ITEM_REMARK_MAX = 500

/** Trims a remark typed for a checklist item and checks its length. Empty means remove it. */
export function checkItemRemark(remark: string): string {
  const text = remark.trim()
  if (text.length > ITEM_REMARK_MAX) throw new Error(`A remark can be at most ${ITEM_REMARK_MAX} characters.`)
  return text
}

/** Same wording as private.log_item_status() in the item_status_remark migration. */
export function itemRemarkText(text: string, label: string, fileCode: string, period: Period): string {
  return `${text ? 'Edited' : 'Removed'} remark on "${label}" in ${fileCode} (${period.ay} ${period.sem})`
}

const DOMAIN_ORDER = ['D', 'A', 'P']

/**
 * Adds one year to every file that has years (all but containers such as D13), skipping the
 * files that already have it, and to the catalogue. Mutates `s`. Returns the year, the codes
 * that gained it (D, A, P order, as the database function lists them) and how many were skipped.
 */
export function applyYearToAll(s: Pick<AppState, 'files' | 'academicYears' | 'fileYears'>, ay: string) {
  const year = checkYearLabel(ay, s.academicYears)
  const files = s.files
    .filter((f) => !f.container)
    .sort((a, b) => DOMAIN_ORDER.indexOf(a.domain) - DOMAIN_ORDER.indexOf(b.domain) || a.order - b.order)
  const codes: string[] = []
  for (const f of files) {
    const years = s.fileYears[f.id] ?? []
    if (years.includes(year)) continue
    s.fileYears[f.id] = sortYears([...years, year])
    codes.push(f.code)
  }
  s.academicYears = sortYears([...s.academicYears, year])
  return { year, codes, skipped: files.length - codes.length }
}

export function yearToAllText(year: string, added: number, skipped: number): string {
  return `Added year ${year} to ${added} files (${skipped} already had it)`
}

export function itemChangeText(before: ChecklistItem, patch: ItemPatch, fileCode: string): string {
  const label = patch.label ?? before.label
  const parts: string[] = []
  if (patch.label !== undefined && patch.label !== before.label) parts.push(`renamed "${before.label}" to "${label}"`)
  if (patch.repeating !== undefined) parts.push(`${patch.repeating ? 'marked' : 'unmarked'} "${label}" as repeating`)
  if (patch.note !== undefined) parts.push(`edited the note on "${label}"`)
  return `In ${fileCode}: ${parts.join('; ') || 'edited an item'}`
}

export function facultyChangeText(f: Faculty, patch: FacultyPatch): string {
  const parts = [
    patch.designation !== undefined && `designation to "${patch.designation}"`,
    patch.active !== undefined && (patch.active ? 'marked active' : 'marked inactive'),
  ].filter(Boolean)
  return `Faculty ${f.name}: ${parts.join(', ') || 'edited'}`
}
