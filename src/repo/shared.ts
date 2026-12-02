/** Validation and activity-log wording shared by LocalRepo and SupabaseRepo. */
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

/** Trims and validates a typed academic year, e.g. 2021-22. Returns the clean year. */
export function parseAcademicYear(ay: string): string {
  const year = ay.trim()
  const m = /^(\d{4})-(\d{2})$/.exec(year)
  if (!m || (Number(m[1]) + 1) % 100 !== Number(m[2])) throw new Error('Year must look like 2021-22, with the second part the year after.')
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
  const year = parseAcademicYear(ay)
  const files = s.files
    .filter((f) => !f.container)
    .sort((a, b) => DOMAIN_ORDER.indexOf(a.domain) - DOMAIN_ORDER.indexOf(b.domain) || a.order - b.order)
  const codes: string[] = []
  for (const f of files) {
    const years = s.fileYears[f.id] ?? []
    if (years.includes(year)) continue
    s.fileYears[f.id] = [...years, year].sort()
    codes.push(f.code)
  }
  if (!s.academicYears.includes(year)) s.academicYears = [...s.academicYears, year].sort()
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
