import type { AppState, ChecklistItem, DeptFile, DomainId, ItemStatus, Period, Semester } from '../types'

/**
 * Calendar months (1 = January) of each semester. The academic year starts in the
 * first month of Odd, so the year start comes from this too.
 *
 * TODO(confirm): Odd = August to January and Even = February to July are assumed.
 * Confirm the month ranges with the department.
 */
export const SEMESTER_MONTHS: Record<Semester, number[]> = {
  Odd: [8, 9, 10, 11, 12, 1],
  Even: [2, 3, 4, 5, 6, 7],
}

const pad2 = (n: number) => String(n % 100).padStart(2, '0')

function yearOf(startYear: number): string {
  return `${startYear}-${pad2(startYear + 1)}`
}

/** The academic year and semester that contain `today`. Depends on the date only. */
export function currentPeriod(today = new Date()): Period {
  const month = today.getMonth() + 1
  const startYear = month >= SEMESTER_MONTHS.Odd[0]! ? today.getFullYear() : today.getFullYear() - 1
  return { ay: yearOf(startYear), sem: SEMESTER_MONTHS.Even.includes(month) ? 'Even' : 'Odd' }
}

/**
 * The first academic year, and 2022-23 Odd the first period. Every file starts with the years
 * from here to the current one, and no year that starts earlier can be added. The database
 * refuses earlier years too (the reset_checklists migration).
 */
export const FIRST_FILE_YEAR = '2022-23'

/** Whether a year label starts before FIRST_FILE_YEAR. A label without a leading year ("Summer 2028") does not. */
export function beforeFirstYear(ay: string): boolean {
  const start = yearStart(ay)
  return start !== null && start < yearStart(FIRST_FILE_YEAR)!
}

/** FIRST_FILE_YEAR up to the academic year of `today`. */
export function defaultFileYears(today = new Date()): string[] {
  const last = Number(currentPeriod(today).ay.slice(0, 4))
  const years: string[] = []
  for (let y = Number(FIRST_FILE_YEAR.slice(0, 4)); y <= last; y++) years.push(yearOf(y))
  return years
}

/**
 * The four-digit year a year label starts with: 2027 for "2027-28" or "2027", null for a
 * label without one, such as "Summer 2028".
 */
export function yearStart(ay: string): number | null {
  const m = /^(\d{4})/.exec(ay.trim())
  return m ? Number(m[1]) : null
}

/**
 * Year labels oldest first (newest first with `newestFirst`), by the year they start with,
 * then by label. Labels that do not start with a year come after all the others, by label.
 */
export function sortYears(years: string[], newestFirst = false): string[] {
  const dir = newestFirst ? -1 : 1
  return [...years].sort((a, b) => {
    const ya = yearStart(a)
    const yb = yearStart(b)
    if (ya === null || yb === null) return ya === yb ? a.localeCompare(b) : ya === null ? 1 : -1
    return dir * (ya - yb || a.localeCompare(b))
  })
}

/**
 * Whether `period` has started by `current`: Odd starts in August of the year a label starts
 * with, Even in the February after (SEMESTER_MONTHS). A label without a leading year has no
 * start date, so it stays upcoming.
 */
export function periodStarted(period: Period, current: Period): boolean {
  const y = yearStart(period.ay)
  const now = yearStart(current.ay)
  if (y === null || now === null) return false
  return y < now || (y === now && (period.sem === 'Odd' || current.sem === 'Even'))
}

export const SEMESTERS: Semester[] = ['Odd', 'Even']

export function yearKey(fileId: string, ay: string): string {
  return `${fileId}|${ay}`
}

/** The semesters a file tracks in one of its years: those chosen when the year was added, or both. */
export function semestersOf(state: Pick<AppState, 'fileYearSemesters'>, fileId: string, ay: string): Semester[] {
  return state.fileYearSemesters[yearKey(fileId, ay)] ?? SEMESTERS
}

/** Records a file year's semesters in `map`, which it changes. Both (the default) is kept as no entry. */
export function putSemesters(map: Record<string, Semester[]>, fileId: string, ay: string, semesters: Semester[]): void {
  const key = yearKey(fileId, ay)
  const chosen = SEMESTERS.filter((s) => semesters.includes(s))
  if (chosen.length === SEMESTERS.length) delete map[key]
  else map[key] = chosen
}

type YearState = Pick<AppState, 'fileYears' | 'fileYearSemesters'>

/** A file's periods, newest first: each of its years with that year's semesters, Even before Odd. */
export function filePeriods(state: YearState, fileId: string): Period[] {
  return sortYears(state.fileYears[fileId] ?? [], true).flatMap((ay) => {
    const sems = semestersOf(state, fileId, ay)
    return (['Even', 'Odd'] as const).filter((sem) => sems.includes(sem)).map((sem) => ({ ay, sem }))
  })
}

/** Whether the file tracks this period: it has the year, and the year has the semester. */
export function hasPeriod(state: YearState, fileId: string, period: Period): boolean {
  return !!state.fileYears[fileId]?.includes(period.ay) && semestersOf(state, fileId, period.ay).includes(period.sem)
}

export function periodLabel(period: Period): string {
  return `${period.ay} ${period.sem}`
}

export function remarkKey(fileId: string, period: Period): string {
  return `${fileId}|${period.ay}|${period.sem}`
}

/**
 * Score bands, highest first. A score falls in the first band whose `min` it reaches.
 *
 * TODO(confirm): the top two bands (Excellence at 95+, Compliant at 80 to 94) are assumed.
 * Confirm them against the SAR sheet. The lower two (70 to 79, below 70) come from the brief.
 */
export const SCORE_BANDS = [
  { id: 'excellence', min: 95, label: 'Excellence', color: 'green' },
  { id: 'compliant', min: 80, label: 'Compliant', color: 'blue' },
  { id: 'moderate', min: 70, label: 'Moderate gaps', color: 'amber' },
  { id: 'intensive', min: 0, label: 'Intensive intervention', color: 'red' },
] as const

export type ScoreBand = (typeof SCORE_BANDS)[number]
export type BandColor = ScoreBand['color'] | 'grey'

/** Files below this score are listed under "needs attention". */
export const ATTENTION_THRESHOLD = 70

export const DEFAULT_STATUS: ItemStatus = 'not_completed'

export const STATUS_LABELS: Record<ItemStatus, string> = {
  completed: 'Completed',
  // No longer offered; older data may still hold it, and it is shown read-only.
  partial: 'Partial (legacy)',
  not_completed: 'Not completed',
  na: 'N/A',
}

/** The statuses the admin can choose. Partial is not offered any more (see STATUS_LABELS). */
export const STATUS_ORDER: ItemStatus[] = ['completed', 'not_completed', 'na']

/** Points for one item. N/A returns null, which drops the item from the average. */
export function itemPoints(status: ItemStatus): number | null {
  switch (status) {
    case 'completed':
      return 1
    case 'partial':
      return 0.5
    case 'not_completed':
      return 0
    case 'na':
      return null
  }
}

export function statusKey(itemId: string, period: Period): string {
  return `${itemId}|${period.ay}|${period.sem}`
}

export function getStatus(state: Pick<AppState, 'statuses'>, itemId: string, period: Period): ItemStatus {
  return state.statuses[statusKey(itemId, period)] ?? DEFAULT_STATUS
}

/** Average of non-null values, or null when there are none. */
export function average(values: Array<number | null>): number | null {
  const nums = values.filter((v): v is number => v !== null)
  if (nums.length === 0) return null
  return nums.reduce((a, b) => a + b, 0) / nums.length
}

/** Rounds for display and banding. */
export function roundScore(score: number | null): number | null {
  return score === null ? null : Math.round(score)
}

export function bandFor(score: number | null): ScoreBand | null {
  const rounded = roundScore(score)
  if (rounded === null) return null
  return SCORE_BANDS.find((b) => rounded >= b.min) ?? null
}

export function bandColor(score: number | null): BandColor {
  return bandFor(score)?.color ?? 'grey'
}

export interface Scores {
  /** File id to percentage 0..100, or null when the file has no scorable items. */
  file: Map<string, number | null>
  domain: Record<DomainId, number | null>
  /** Average of the D and P domain scores. A is counted once, through D13. */
  overall: number | null
}

type ScoreState = Pick<AppState, 'files' | 'items' | 'statuses' | 'fileYears' | 'fileYearSemesters'>

/** A file's score carried over from the previous state, or undefined to compute it. */
type Keep = (fileId: string) => number | null | undefined

/** The files of each domain, in their official order. */
export function filesByDomain(files: DeptFile[]): Map<DomainId, DeptFile[]> {
  const map = new Map<DomainId, DeptFile[]>()
  for (const file of sortFiles(files)) {
    const list = map.get(file.domain)
    if (list) list.push(file)
    else map.set(file.domain, [file])
  }
  return map
}

export function itemsByFile(items: ChecklistItem[]): Map<string, ChecklistItem[]> {
  const map = new Map<string, ChecklistItem[]>()
  for (const item of items) {
    const list = map.get(item.fileId)
    if (list) list.push(item)
    else map.set(item.fileId, [item])
  }
  for (const list of map.values()) list.sort((a, b) => a.order - b.order)
  return map
}

function checklistScore(
  items: ChecklistItem[],
  state: Pick<AppState, 'statuses'>,
  period: Period,
): number | null {
  const avg = average(items.map((i) => itemPoints(getStatus(state, i.id, period))))
  return avg === null ? null : avg * 100
}

/**
 * Scores the container files, then the domains and overall, from the plain files' scores.
 * - Container files (D13) score as the average of the files of the domain they hold (A).
 * - Domain % = average of its files' non-null scores.
 * - Overall = average of the D and P domain scores.
 */
function rollUp(state: Pick<AppState, 'files'>, file: Map<string, number | null>): Scores {
  const domainAverage = (d: DomainId) =>
    average(state.files.filter((f) => f.domain === d).map((f) => file.get(f.id) ?? null))

  // Containers hold another domain, so score them after the plain files.
  const containedScore: Partial<Record<DomainId, number | null>> = {}
  for (const f of state.files) {
    if (f.container) {
      containedScore[f.container] ??= domainAverage(f.container)
      file.set(f.id, containedScore[f.container] ?? null)
    }
  }

  const domain: Record<DomainId, number | null> = {
    D: domainAverage('D'),
    A: domainAverage('A'),
    P: domainAverage('P'),
  }

  return { file, domain, overall: average([domain.D, domain.P]) }
}

/**
 * Computes every file, domain and overall score for one period.
 *
 * Rules:
 * - completed = 1, not completed = 0, N/A is excluded; a legacy partial still counts 0.5.
 * - File % = average of its scorable items (null if none).
 * - A file that does not track the period (its year, or that semester of it) has no score (null).
 * - Container, domain and overall scores follow from the files (see rollUp).
 */
export function computeScores(state: ScoreState, period: Period, keep?: Keep): Scores {
  const byFile = itemsByFile(state.items)
  const file = new Map<string, number | null>()
  for (const f of state.files) {
    if (!f.container) {
      const kept = keep?.(f.id)
      const tracked = hasPeriod(state, f.id, period)
      file.set(f.id, kept !== undefined ? kept : tracked ? checklistScore(byFile.get(f.id) ?? [], state, period) : null)
    }
  }
  return rollUp(state, file)
}

/**
 * Every file's total across its own periods that have started by `current`: the average of
 * their scores (periods with no scorable items are left out), then the same container,
 * domain and overall rules as computeScores. Upcoming periods do not count.
 */
export function computeTotals(state: ScoreState, current: Period, keep?: Keep): Scores {
  const byFile = itemsByFile(state.items)
  const file = new Map<string, number | null>()
  for (const f of state.files) {
    if (!f.container) {
      const kept = keep?.(f.id)
      if (kept !== undefined) {
        file.set(f.id, kept)
        continue
      }
      const items = byFile.get(f.id) ?? []
      const started = filePeriods(state, f.id).filter((p) => periodStarted(p, current))
      file.set(f.id, average(started.map((p) => checklistScore(items, state, p))))
    }
  }
  return rollUp(state, file)
}

/**
 * Ids of the files whose own score can differ between two states: an item added, removed or
 * moved, a status changed, or the file's years changed. Compares values, not object
 * identity, because LocalRepo copies the whole state on every write.
 */
export function changedFiles(a: ScoreState, b: ScoreState): Set<string> {
  const changed = new Set<string>()
  const before = new Map(a.items.map((i) => [i.id, i.fileId]))
  const after = new Map(b.items.map((i) => [i.id, i.fileId]))
  const mark = (fileId: string | undefined) => fileId !== undefined && changed.add(fileId)
  for (const [id, fileId] of after) {
    if (before.get(id) !== fileId) {
      mark(fileId)
      mark(before.get(id))
    }
  }
  for (const [id, fileId] of before) if (!after.has(id)) mark(fileId)
  if (a.statuses !== b.statuses) {
    const markStatus = (key: string) => mark(after.get(key.slice(0, key.indexOf('|'))))
    for (const key in b.statuses) if (a.statuses[key] !== b.statuses[key]) markStatus(key)
    for (const key in a.statuses) if (!(key in b.statuses)) markStatus(key)
  }
  for (const f of b.files) if (String(a.fileYears[f.id]) !== String(b.fileYears[f.id])) changed.add(f.id)
  if (a.fileYearSemesters !== b.fileYearSemesters) {
    const markYear = (key: string) => changed.add(key.slice(0, key.indexOf('|')))
    for (const key in b.fileYearSemesters) if (String(a.fileYearSemesters[key]) !== String(b.fileYearSemesters[key])) markYear(key)
    for (const key in a.fileYearSemesters) if (!(key in b.fileYearSemesters)) markYear(key)
  }
  return changed
}

/** Scores for one period, or the all-years totals for 'all'. */
export interface ScoreCache {
  (period: Period | 'all'): Scores
  state: ScoreState
  current: Period
  computed: Map<string, Scores>
}

/**
 * Each period is computed once per state; rebuild the cache when the state changes. Pass the
 * cache of the previous state and only the files that changed are scored again (the domain
 * and overall averages are then taken from the file scores).
 */
export function scoreCache(state: ScoreState, current: Period, previous?: ScoreCache | null): ScoreCache {
  // Only these are kept from `previous`, so old caches do not pile up in memory.
  const sameCurrent = !!previous && periodLabel(previous.current) === periodLabel(current)
  const old = sameCurrent ? previous.computed : undefined
  const changed = sameCurrent ? changedFiles(previous.state, state) : undefined
  const computed = new Map<string, Scores>()
  const get = (period: Period | 'all') => {
    const key = period === 'all' ? 'all' : periodLabel(period)
    let scores = computed.get(key)
    if (!scores) {
      const last = old?.get(key)
      const keep: Keep | undefined = last && ((id) => (changed!.has(id) ? undefined : last.file.get(id)))
      scores = period === 'all' ? computeTotals(state, current, keep) : computeScores(state, period, keep)
      computed.set(key, scores)
    }
    return scores
  }
  return Object.assign(get, { state, current, computed })
}

export function sortFiles(files: DeptFile[]): DeptFile[] {
  return [...files].sort((a, b) => a.order - b.order)
}
