/**
 * "Work to do" is worked out from the data the app already holds, never stored, so it
 * cannot go stale.
 */
import type { AppState, DeptFile, Period } from '../types'
import { hasPerson } from './faculty'
import type { SarNode, SarSubmission } from './sar'
import { ATTENTION_THRESHOLD, getStatus, hasPeriod, roundScore } from './scoring'

export interface FileTask {
  file: DeptFile
  score: number | null
  /** Items neither completed nor N/A in the period. */
  left: number
  maintaining: boolean
  presenting: boolean
}

/**
 * The files a faculty member maintains or presents that still have items left in `period`,
 * lowest score first. Names match as in the Faculty view. Null when the account is not
 * linked to a faculty member.
 */
export function facultyTasks(
  state: Pick<AppState, 'files' | 'items' | 'statuses' | 'fileYears' | 'fileYearSemesters' | 'faculty'>,
  facultyId: string | null,
  period: Period,
  scores: Map<string, number | null>,
): FileTask[] | null {
  const person = state.faculty.find((f) => f.id === facultyId)
  if (!person) return null
  return state.files
    .flatMap((file): FileTask[] => {
      if (file.container || !hasPeriod(state, file.id, period)) return []
      const maintaining = hasPerson(file.maintainer, person.name)
      const presenting = hasPerson(file.presentedIn.person, person.name)
      if (!maintaining && !presenting) return []
      const left = state.items.filter((i) => {
        if (i.fileId !== file.id) return false
        const status = getStatus(state, i.id, period)
        return status !== 'completed' && status !== 'na'
      }).length
      return left ? [{ file, score: scores.get(file.id) ?? null, left, maintaining, presenting }] : []
    })
    .sort((a, b) => (a.score ?? 0) - (b.score ?? 0) || a.file.code.localeCompare(b.file.code))
}

/** Files below the attention threshold, lowest first. */
export function needsAttention<T extends { file: DeptFile; score: number | null }>(scored: T[]): Array<T & { score: number }> {
  return scored
    .filter((x): x is T & { score: number } => x.score !== null && roundScore(x.score)! < ATTENTION_THRESHOLD)
    .sort((a, b) => a.score - b.score || a.file.code.localeCompare(b.file.code))
}

/**
 * The user's rejected files that still need a new upload: nothing pending or approved has
 * been uploaded to the item since the rejection.
 */
export function needsReupload(submissions: SarSubmission[], userId: string): SarSubmission[] {
  return submissions.filter(
    (s) =>
      s.status === 'rejected' &&
      s.uploadedBy === userId &&
      !submissions.some((n) => n.itemCode === s.itemCode && n.status !== 'rejected' && n.createdAt > (s.reviewedAt ?? s.createdAt)),
  )
}

/** Files waiting for review, oldest first; only `userId`'s own when given. */
export function pendingFiles(submissions: SarSubmission[], userId?: string): SarSubmission[] {
  return submissions
    .filter((s) => s.status === 'pending' && (!userId || s.uploadedBy === userId))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

/** Uploadable items with no file at all, by criterion number. */
export function itemsWithoutFiles(nodes: SarNode[], submissions: SarSubmission[]): Map<string, SarNode[]> {
  const used = new Set(submissions.map((s) => s.itemCode))
  const map = new Map<string, SarNode[]>()
  for (const node of nodes) {
    if (!node.uploadable || used.has(node.code)) continue
    const criterion = node.code.split('.')[0]!
    map.set(criterion, [...(map.get(criterion) ?? []), node])
  }
  return map
}

export function waitingText(since: string, now = Date.now()): string {
  const hours = Math.floor((now - Date.parse(since)) / 3_600_000)
  if (hours < 1) return 'less than an hour'
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'}`
  const days = Math.floor(hours / 24)
  return `${days} ${days === 1 ? 'day' : 'days'}`
}
