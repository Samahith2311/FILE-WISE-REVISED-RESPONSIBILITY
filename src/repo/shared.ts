/** Validation and activity-log wording shared by LocalRepo and SupabaseRepo. */
import { beforeFirstYear, FIRST_FILE_YEAR, putSemesters, SEMESTERS, sortYears } from '../lib/scoring'
import type { AppState, ChecklistItem, Period, DeptFile, Faculty, FacultyPatch, FilePatch, ItemPatch, NewFileInput, Semester } from '../types'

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
 * YEAR_LABEL_MAX characters, not starting before FIRST_FILE_YEAR. A label matching one of
 * `existing` (ignoring case and surrounding spaces) returns that year's own spelling, so the
 * same year is never stored twice.
 */
export function checkYearLabel(label: string, existing: string[]): string {
  const year = label.trim()
  if (!year) throw new Error('Enter a year.')
  if ([...year].length > YEAR_LABEL_MAX) throw new Error(`A year can be at most ${YEAR_LABEL_MAX} characters.`)
  if (beforeFirstYear(year)) throw new Error(`Years start at ${FIRST_FILE_YEAR}. Enter ${FIRST_FILE_YEAR} or later.`)
  return existing.find((y) => y.trim().toLowerCase() === year.toLowerCase()) ?? year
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

/** The semesters ticked for a new year, Odd first; at least one. */
export function checkSemesters(semesters: Semester[]): Semester[] {
  const chosen = SEMESTERS.filter((s) => semesters.includes(s))
  if (chosen.length === 0) throw new Error('Tick Odd, Even or both.')
  return chosen
}

/**
 * Adds one year, with the chosen semesters, to every file that has years (all but containers
 * such as D13), skipping the files that already have it, and to the catalogue if it is new.
 * An existing year fills the files that lack it. Mutates `s`.
 * Returns the year, its semesters, the codes that gained it (D, A, P order, as the database
 * function lists them) and how many were skipped.
 */
export function applyYearToAll(s: Pick<AppState, 'files' | 'academicYears' | 'fileYears' | 'fileYearSemesters'>, ay: string, semesters: Semester[]) {
  const year = checkYearLabel(ay, s.academicYears)
  const sems = checkSemesters(semesters)
  const files = s.files
    .filter((f) => !f.container)
    .sort((a, b) => DOMAIN_ORDER.indexOf(a.domain) - DOMAIN_ORDER.indexOf(b.domain) || a.order - b.order)
  const codes: string[] = []
  for (const f of files) {
    const years = s.fileYears[f.id] ?? []
    if (years.includes(year)) continue
    s.fileYears[f.id] = sortYears([...years, year])
    putSemesters(s.fileYearSemesters, f.id, year, sems)
    codes.push(f.code)
  }
  if (!s.academicYears.includes(year)) s.academicYears = sortYears([...s.academicYears, year])
  return { year, semesters: sems, codes, skipped: files.length - codes.length }
}

/** Same wording as public.add_year_to_all_files() in the add_year_fill_gaps migration. */
export function yearToAllText(year: string, semesters: Semester[], added: number, skipped: number): string {
  const only = semesters.length === 1 ? ` (${semesters[0]} only)` : ''
  return `Added year ${year}${only} to ${added} files (${skipped} already had it)`
}

/**
 * The files Delete files removes, in D, A, P order. All or none: no selection, an unknown id or
 * a container (D13 holds the A files) refuses the whole delete, as the database function does.
 */
export function filesToDelete(files: DeptFile[], fileIds: string[]): DeptFile[] {
  const ids = new Set(fileIds)
  if (ids.size === 0) throw new Error('Select at least one file.')
  const found = files.filter((f) => ids.has(f.id))
  const missing = [...ids].find((id) => !found.some((f) => f.id === id))
  if (missing !== undefined) throw new Error(`File ${missing} not found.`)
  const container = found.find((f) => f.container)
  if (container) throw new Error(`${container.code} holds the ${container.container} files and cannot be deleted.`)
  return found.sort((a, b) => DOMAIN_ORDER.indexOf(a.domain) - DOMAIN_ORDER.indexOf(b.domain) || a.order - b.order)
}

/** Same wording as public.delete_files() in the delete_files migration: every code up to 10, else the first 5 and a count. */
export function deleteFilesText(codes: string[]): string {
  const list = codes.length <= 10 ? codes.join(', ') : `${codes.slice(0, 5).join(', ')} and ${codes.length - 5} more`
  return `Deleted ${codes.length} files: ${list}`
}

/** Whether a `statuses`, `itemRemarks` or `remarks` key (`${id}|${ay}|${sem}`) belongs to `year`. */
export function keyInYear(key: string, year: string): boolean {
  return key.endsWith(`|${year}|Odd`) || key.endsWith(`|${year}|Even`)
}

/**
 * What Delete a year from all files removes, counted before anything changes. The year is found
 * in the catalogue ignoring case and surrounding spaces, as the database function does.
 * Containers (D13) have no years, so they are never among `codes`. `emptied` is how many files
 * are left with no years.
 */
export function yearToDelete(
  s: Pick<AppState, 'files' | 'academicYears' | 'fileYears' | 'statuses' | 'remarks' | 'itemRemarks'>,
  ay: string,
) {
  const label = ay.trim()
  if (!label) throw new Error('Pick a year.')
  const year = s.academicYears.find((y) => y.trim().toLowerCase() === label.toLowerCase())
  if (year === undefined) throw new Error(`Year ${label} does not exist.`)
  const files = s.files
    .filter((f) => s.fileYears[f.id]?.includes(year))
    .sort((a, b) => DOMAIN_ORDER.indexOf(a.domain) - DOMAIN_ORDER.indexOf(b.domain) || a.order - b.order)
  return {
    year,
    codes: files.map((f) => f.code),
    ticked: Object.entries(s.statuses).filter(([k, v]) => v === 'completed' && keyInYear(k, year)).length,
    remarks: [...Object.keys(s.remarks), ...Object.keys(s.itemRemarks)].filter((k) => keyInYear(k, year)).length,
    emptied: files.filter((f) => s.fileYears[f.id]?.length === 1).length,
  }
}

/** Same wording as public.delete_year_from_all_files() in the delete_year_from_all_files migration. */
export function deleteYearText(year: string, files: number): string {
  return `Deleted year ${year} from ${files} files`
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
