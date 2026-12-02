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

/** Every file starts with the years from here to the current one. */
export const FIRST_FILE_YEAR = '2022-23'

/** FIRST_FILE_YEAR up to the academic year of `today`. */
export function defaultFileYears(today = new Date()): string[] {
  const last = Number(currentPeriod(today).ay.slice(0, 4))
  const years: string[] = []
  for (let y = Number(FIRST_FILE_YEAR.slice(0, 4)); y <= last; y++) years.push(yearOf(y))
  return years
}

/** Every year times Odd and Even, newest first, leaving out periods after `current`. */
export function periodsUpTo(academicYears: string[], current: Period): Period[] {
  return [...academicYears]
    .sort()
    .reverse()
    .flatMap((ay): Period[] => [
      { ay, sem: 'Even' },
      { ay, sem: 'Odd' },
    ])
    .filter((p) => p.ay < current.ay || (p.ay === current.ay && (p.sem === 'Odd' || current.sem === 'Even')))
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
 * Confirm them against the QAR sheet. The lower two (70 to 79, below 70) come from the brief.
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
 * - A file that does not have the period's year in its own list has no score (null).
 * - Container, domain and overall scores follow from the files (see rollUp).
 */
export function computeScores(
  state: Pick<AppState, 'files' | 'items' | 'statuses' | 'fileYears'>,
  period: Period,
): Scores {
  const byFile = itemsByFile(state.items)
  const file = new Map<string, number | null>()
  for (const f of state.files) {
    if (!f.container) {
      const tracked = state.fileYears[f.id]?.includes(period.ay)
      file.set(f.id, tracked ? checklistScore(byFile.get(f.id) ?? [], state, period) : null)
    }
  }
  return rollUp(state, file)
}

/**
 * Every file's total across all its own years up to `current`: the average of its
 * periods' scores (periods with no scorable items are left out), then the same
 * container, domain and overall rules as computeScores.
 */
export function computeTotals(
  state: Pick<AppState, 'files' | 'items' | 'statuses' | 'fileYears'>,
  current: Period,
): Scores {
  const byFile = itemsByFile(state.items)
  const file = new Map<string, number | null>()
  for (const f of state.files) {
    if (!f.container) {
      const items = byFile.get(f.id) ?? []
      file.set(f.id, average(periodsUpTo(state.fileYears[f.id] ?? [], current).map((p) => checklistScore(items, state, p))))
    }
  }
  return rollUp(state, file)
}

/** Scores for one period, or the all-years totals for 'all', each computed once per state. Rebuild it when the state changes. */
export function scoreCache(
  state: Pick<AppState, 'files' | 'items' | 'statuses' | 'fileYears'>,
  current: Period,
): (period: Period | 'all') => Scores {
  const cache = new Map<string, Scores>()
  return (period) => {
    const key = period === 'all' ? 'all' : periodLabel(period)
    let scores = cache.get(key)
    if (!scores) {
      scores = period === 'all' ? computeTotals(state, current) : computeScores(state, period)
      cache.set(key, scores)
    }
    return scores
  }
}

export function sortFiles(files: DeptFile[]): DeptFile[] {
  return [...files].sort((a, b) => a.order - b.order)
}
