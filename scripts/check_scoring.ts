/**
 * Checks the scoring rules on small sample data and on the real seed.
 * Run: npm run check:scoring
 */
import assert from 'node:assert/strict'
import { applyBulkCriteria, applyReassign, applyRename, replacePerson } from '../src/lib/faculty'
import {
  bandColor,
  bandFor,
  beforeFirstYear,
  changedFiles,
  computeScores,
  computeTotals,
  currentPeriod,
  defaultFileYears,
  filePeriods,
  FIRST_FILE_YEAR,
  hasPeriod,
  periodLabel,
  periodStarted,
  putSemesters,
  scoreCache,
  semestersOf,
  sortYears,
  STATUS_LABELS,
  STATUS_ORDER,
  statusKey,
  yearStart,
} from '../src/lib/scoring'
import { initialState, migrate } from '../src/repo/initialState'
import {
  applyYearToAll,
  checkItemRemark,
  checkYearLabel,
  deleteFilesText,
  deleteYearText,
  filesToDelete,
  keyInYear,
  yearToAllText,
  yearToDelete,
} from '../src/repo/shared'
import { stateToSql } from './sql_from_state'
import type { AppState, ChecklistItem, DeptFile, DomainId, ItemStatus, Period, Semester } from '../src/types'

const ODD: Period = { ay: '2026-27', sem: 'Odd' }
const EVEN: Period = { ay: '2026-27', sem: 'Even' }

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`  ok  ${name}`)
}

function file(code: string, domain: DomainId, container: DomainId | null = null): DeptFile {
  return {
    id: code,
    code,
    domain,
    order: 0,
    title: code,
    description: '',
    proposedTitle: false,
    group: null,
    container,
    maintainer: '',
    previousMaintainer: '',
    presentedIn: { criteria: '', person: '', proposed: false },
    previousPresentation: '',
    relatedCriteria: [],
    physicalLocation: '',
    notes: '',
  }
}

/** Builds a state where each file gets one item per status listed for it. */
function sample(spec: Array<[DeptFile, ItemStatus[]]>, period: Period = ODD): AppState {
  const items: ChecklistItem[] = []
  const statuses: Record<string, ItemStatus> = {}
  for (const [f, list] of spec) {
    list.forEach((st, n) => {
      const id = `${f.code}-i${n + 1}`
      items.push({ id, fileId: f.id, order: n + 1, label: id, repeating: false, note: '' })
      if (st !== 'not_completed') statuses[statusKey(id, period)] = st
    })
  }
  return {
    version: 1,
    academicYears: ['2026-27'],
    fileYears: Object.fromEntries(spec.filter(([f]) => !f.container).map(([f]) => [f.id, ['2026-27']])),
    fileYearSemesters: {},
    domains: [],
    files: spec.map(([f]) => f),
    items,
    faculty: [],
    criteria: [],
    statuses,
    remarks: {},
    itemRemarks: {},
    activity: [],
  }
}

const close = (a: number | null | undefined, b: number) =>
  assert.ok(a !== null && a !== undefined && Math.abs(a - b) < 1e-9, `expected ${b}, got ${a}`)

console.log('Scoring rules')

// Partial is no longer offered, but older data may still hold it ("legacy partial"): it keeps 0.5.
const state = sample([
  [file('D01', 'D'), ['completed', 'partial', 'not_completed', 'na']], // (1 + 0.5 + 0) / 3 = 50
  [file('D02', 'D'), ['na', 'na', 'na']], // all N/A -> null
  [file('D13', 'D', 'A'), []], // container -> average of A
  [file('A01', 'A'), ['completed', 'completed']], // 100
  [file('A02', 'A'), ['partial', 'not_completed']], // 25
  [file('A03', 'A'), []], // no items -> null
  [file('P01', 'P'), ['completed', 'completed', 'completed', 'partial']], // 87.5
])
const s = computeScores(state, ODD)

check('mixed file: completed 1, legacy partial 0.5, not completed 0, N/A excluded', () => close(s.file.get('D01'), 50))
check('statuses offered: Completed, Not completed, N/A; legacy partial is labelled as such', () => {
  assert.deepEqual(STATUS_ORDER, ['completed', 'not_completed', 'na'])
  assert.equal(STATUS_LABELS.partial, 'Partial (legacy)')
})
check('all-N/A file scores null', () => assert.equal(s.file.get('D02'), null))
check('file with no items scores null', () => assert.equal(s.file.get('A03'), null))
check('D13 = average of the A files (nulls skipped)', () => close(s.file.get('D13'), (100 + 25) / 2))
check('domain A = average of its files', () => close(s.domain.A, 62.5))
check('domain D = average of D01 and D13 (D02 null is skipped)', () => close(s.domain.D, (50 + 62.5) / 2))
check('domain P', () => close(s.domain.P, 87.5))
check('overall = average of D and P only', () => close(s.overall, ((50 + 62.5) / 2 + 87.5) / 2))

check('statuses are separate per semester', () => {
  const even = computeScores(state, EVEN)
  close(even.file.get('D01'), 0) // nothing set for Even, N/A not set either
  close(even.file.get('A01'), 0)
})

check('missing status defaults to not completed', () => {
  const st = sample([[file('D01', 'D'), ['not_completed', 'not_completed']]])
  close(computeScores(st, ODD).file.get('D01'), 0)
})

check('domain with no scorable files is null; overall uses the rest', () => {
  const st = sample([
    [file('D01', 'D'), ['na']],
    [file('P01', 'P'), ['completed']],
  ])
  const r = computeScores(st, ODD)
  assert.equal(r.domain.D, null)
  close(r.overall, 100)
})

console.log('Periods')

check('current period comes from the date only (Odd Aug-Jan, Even Feb-Jul)', () => {
  assert.deepEqual(currentPeriod(new Date(2026, 10, 28)), { ay: '2026-27', sem: 'Odd' }) // Nov
  assert.deepEqual(currentPeriod(new Date(2027, 0, 15)), { ay: '2026-27', sem: 'Odd' }) // Jan
  assert.deepEqual(currentPeriod(new Date(2027, 1, 1)), { ay: '2026-27', sem: 'Even' }) // Feb
  assert.deepEqual(currentPeriod(new Date(2027, 6, 31)), { ay: '2026-27', sem: 'Even' }) // Jul
  assert.deepEqual(currentPeriod(new Date(2027, 7, 1)), { ay: '2027-28', sem: 'Odd' }) // Aug
  assert.deepEqual(currentPeriod(new Date(1999, 11, 31)), { ay: '1999-00', sem: 'Odd' }) // century wrap
})

check('default file years run from 2022-23 to the current year', () => {
  assert.deepEqual(defaultFileYears(new Date(2026, 10, 28)), ['2022-23', '2023-24', '2024-25', '2025-26', '2026-27'])
  assert.deepEqual(defaultFileYears(new Date(2027, 7, 1)).at(-1), '2027-28')
  assert.deepEqual(defaultFileYears(new Date(2023, 0, 5)), ['2022-23'])
})

const labels = (ps: Period[]) => ps.map(periodLabel)
/** fileYears and fileYearSemesters for one file F with these years (semesters: both unless given). */
function yearsOf(years: string[], semesters: Record<string, Semester[]> = {}): Pick<AppState, 'fileYears' | 'fileYearSemesters'> {
  const fileYearSemesters: Record<string, Semester[]> = {}
  for (const [ay, sems] of Object.entries(semesters)) putSemesters(fileYearSemesters, 'F', ay, sems)
  return { fileYears: { F: years }, fileYearSemesters }
}

check('a file\'s periods: newest first, Even before Odd, each year with its own semesters', () => {
  assert.deepEqual(labels(filePeriods(yearsOf(['2025-26', '2026-27', '2024-25']), 'F')), [
    '2026-27 Even',
    '2026-27 Odd',
    '2025-26 Even',
    '2025-26 Odd',
    '2024-25 Even',
    '2024-25 Odd',
  ])
  const mixed = yearsOf(['2025-26', '2026-27', '2024-25'], { '2026-27': ['Odd'], '2024-25': ['Even'], '2025-26': ['Even', 'Odd'] })
  assert.deepEqual(labels(filePeriods(mixed, 'F')), ['2026-27 Odd', '2025-26 Even', '2025-26 Odd', '2024-25 Even'])
  assert.deepEqual(mixed.fileYearSemesters, { 'F|2026-27': ['Odd'], 'F|2024-25': ['Even'] }) // both is stored as no entry
  assert.equal(hasPeriod(mixed, 'F', { ay: '2026-27', sem: 'Even' }), false)
  assert.equal(hasPeriod(mixed, 'F', { ay: '2026-27', sem: 'Odd' }), true)
  assert.equal(hasPeriod(mixed, 'G', { ay: '2026-27', sem: 'Odd' }), false)
  assert.deepEqual(filePeriods(mixed, 'G'), [])
})

check('a period has started once its semester begins; a label without a leading year never has', () => {
  const started = (ay: string, sem: Semester, current: Period = ODD) => periodStarted({ ay, sem }, current)
  assert.equal(started('2026-27', 'Odd'), true)
  assert.equal(started('2026-27', 'Even'), false) // February 2027
  assert.equal(started('2026-27', 'Even', EVEN), true)
  assert.equal(started('2025-26', 'Even'), true)
  assert.equal(started('2027-28', 'Odd', EVEN), false) // August 2027
  assert.equal(started('2027', 'Odd'), false)
  assert.equal(started('2202-22', 'Odd'), false)
  assert.equal(started('2026', 'Odd'), true)
  assert.equal(started('Summer 2028', 'Even'), false)
  assert.equal(started('Summer 2028', 'Odd', EVEN), false)
})

check('per-period file scores: each period scored on its own statuses', () => {
  const PREV_EVEN: Period = { ay: '2025-26', sem: 'Even' }
  const st = sample([
    [file('D01', 'D'), ['completed', 'completed']], // 2026-27 Odd: 100
    [file('D02', 'D'), ['na', 'na']], // all N/A in 2026-27 Odd
    [file('D13', 'D', 'A'), []],
    [file('A01', 'A'), ['partial', 'completed']], // 2026-27 Odd: 75
    [file('A02', 'A'), ['completed', 'not_completed']], // 2026-27 Odd: 50
  ])
  st.academicYears = ['2025-26', '2026-27']
  for (const id of Object.keys(st.fileYears)) st.fileYears[id] = ['2025-26', '2026-27']
  st.statuses[statusKey('D01-i1', PREV_EVEN)] = 'partial' // D01 2025-26 Even: (0.5 + 0) / 2 = 25
  st.statuses[statusKey('D02-i1', PREV_EVEN)] = 'completed' // D02 2025-26 Even: (1 + 0) / 2 = 50
  st.statuses[statusKey('A01-i1', PREV_EVEN)] = 'completed' // A01 2025-26 Even: 50, A02: 0
  const scoresFor = scoreCache(st, ODD)

  const odd = scoresFor(ODD)
  close(odd.file.get('D01'), 100)
  assert.equal(odd.file.get('D02'), null, 'all-N/A file has no score')
  close(odd.file.get('D13'), (75 + 50) / 2)

  const prev = scoresFor(PREV_EVEN)
  close(prev.file.get('D01'), 25)
  close(prev.file.get('D02'), 50) // the same file scores in a period where it is not N/A
  close(prev.file.get('D13'), (50 + 0) / 2)

  const empty = scoresFor({ ay: '2025-26', sem: 'Odd' }) // no statuses at all: every item not completed
  close(empty.file.get('D01'), 0)
  close(empty.file.get('D02'), 0)
  close(empty.file.get('D13'), 0)
  close(empty.overall, 0)
})

check('score cache computes each period once and returns the same result', () => {
  const scoresFor = scoreCache(state, ODD)
  assert.equal(scoresFor(ODD), scoresFor({ ay: '2026-27', sem: 'Odd' }))
  assert.notEqual(scoresFor(ODD), scoresFor(EVEN))
  assert.deepEqual(scoresFor(ODD), computeScores(state, ODD))
  assert.equal(scoresFor('all'), scoresFor('all'))
  assert.deepEqual(scoresFor('all'), computeTotals(state, ODD))

  // A cache built from the previous one rescores only what changed, with the same result.
  let before = state
  let last = scoreCache(before, ODD)
  const step = (change: (s: AppState) => void, expected: string[]) => {
    const next = structuredClone(before)
    change(next)
    assert.deepEqual([...changedFiles(before, next)].sort(), expected)
    last(ODD)
    last('all')
    last = scoreCache(next, ODD, last)
    assert.deepEqual(last(ODD), computeScores(next, ODD))
    assert.deepEqual(last('all'), computeTotals(next, ODD))
    before = next
  }
  const item = before.items[0]!
  step((s) => (s.statuses[statusKey(item.id, ODD)] = 'na'), [item.fileId])
  step((s) => delete s.statuses[statusKey(item.id, ODD)], [item.fileId])
  step((s) => s.items.splice(0, 1), [item.fileId])
  step((s) => putSemesters(s.fileYearSemesters, item.fileId, '2026-27', ['Even']), [item.fileId])
  step((s) => putSemesters(s.fileYearSemesters, item.fileId, '2026-27', ['Odd', 'Even']), [item.fileId])
  step((s) => (s.fileYears[item.fileId] = []), [item.fileId])
  step((s) => s.items.push(item), [item.fileId])
})

console.log('All-years totals')

const Y25_ODD: Period = { ay: '2025-26', sem: 'Odd' }
const Y25_EVEN: Period = { ay: '2025-26', sem: 'Even' }
/** Sets one status on both items of a two-item file for a period. */
function setBoth(st: AppState, code: string, period: Period, status: ItemStatus) {
  for (const n of [1, 2]) st.statuses[statusKey(`${code}-i${n}`, period)] = status
}
/** A01 and A02 with two items each, tracked in the given years; all statuses start not completed. */
function twoFiles(a01Years: string[], a02Years: string[]): AppState {
  const st = sample([
    [file('A01', 'A'), ['not_completed', 'not_completed']],
    [file('A02', 'A'), ['not_completed', 'not_completed']],
  ])
  st.academicYears = ['2025-26', '2026-27']
  st.fileYears = { A01: a01Years, A02: a02Years }
  return st
}
const totalOf = (st: AppState, code: string, current = ODD) => computeTotals(st, current).file.get(code)

check('a year that is all N/A adds nothing: the total uses the other year only', () => {
  const st = twoFiles(['2025-26', '2026-27'], ['2026-27'])
  setBoth(st, 'A01', Y25_EVEN, 'na')
  setBoth(st, 'A01', Y25_ODD, 'na')
  st.statuses[statusKey('A01-i1', ODD)] = 'completed' // 2026-27 Odd: 50; 2026-27 Even is after today
  close(totalOf(st, 'A01'), 50)
})

check('adding a year later changes only that file; a future year changes nothing', () => {
  const st = twoFiles(['2026-27'], ['2026-27'])
  st.statuses[statusKey('A01-i1', ODD)] = 'completed' // A01 2026-27 Odd: 50
  setBoth(st, 'A01', Y25_EVEN, 'completed')
  setBoth(st, 'A01', Y25_ODD, 'completed')
  close(totalOf(st, 'A01'), 50)
  const a02Before = totalOf(st, 'A02')

  st.fileYears.A01 = ['2025-26', '2026-27']
  close(totalOf(st, 'A01'), (50 + 100 + 100) / 3)
  assert.equal(totalOf(st, 'A02'), a02Before)

  const withFuture = totalOf(st, 'A01')
  st.academicYears.push('2027-28')
  st.fileYears.A01 = ['2025-26', '2026-27', '2027-28']
  assert.equal(totalOf(st, 'A01'), withFuture)
  assert.deepEqual(currentPeriod(new Date(2026, 10, 28)), ODD)
})

check('a file whose periods are all empty has no total', () => {
  const st = sample([
    [file('A01', 'A'), []], // no items
    [file('A02', 'A'), ['na', 'na']], // all N/A
    [file('A03', 'A'), ['completed']], // no years
    [file('A04', 'A'), ['completed']],
  ])
  st.fileYears.A03 = []
  const t = computeTotals(st, ODD)
  assert.equal(t.file.get('A01'), null)
  assert.equal(t.file.get('A02'), null)
  assert.equal(t.file.get('A03'), null)
  close(t.file.get('A04'), 100)
  close(t.domain.A, 100) // the empty files are left out of the average
})

check('D13, domains and overall come from the file totals', () => {
  const st = sample([
    [file('D01', 'D'), ['completed', 'not_completed']], // 50
    [file('D13', 'D', 'A'), []],
    [file('A01', 'A'), ['completed']], // 2026-27 Odd: 100, 2025-26 Even: 0 -> total 50
    [file('A02', 'A'), ['completed']], // 100 in the one year it has
    [file('P01', 'P'), ['completed', 'completed', 'completed', 'not_completed']], // 75
  ])
  st.fileYears.A01 = ['2025-26', '2026-27']
  const t = computeTotals(st, ODD)
  close(t.file.get('A01'), (100 + 0 + 0) / 3) // 2026-27 Odd, 2025-26 Even, 2025-26 Odd
  close(t.file.get('A02'), 100)
  close(t.file.get('D13'), (100 / 3 + 100) / 2)
  close(t.domain.A, (100 / 3 + 100) / 2)
  close(t.domain.D, (50 + (100 / 3 + 100) / 2) / 2)
  close(t.domain.P, 75)
  close(t.overall, ((50 + (100 / 3 + 100) / 2) / 2 + 75) / 2)
})

check('removing a year stops its statuses counting', () => {
  const st = twoFiles(['2025-26', '2026-27'], ['2026-27'])
  st.statuses[statusKey('A01-i1', ODD)] = 'completed' // 50
  setBoth(st, 'A01', Y25_EVEN, 'completed')
  setBoth(st, 'A01', Y25_ODD, 'completed')
  close(totalOf(st, 'A01'), (50 + 100 + 100) / 3)
  st.fileYears.A01 = ['2026-27']
  close(totalOf(st, 'A01'), 50)
  assert.equal(st.statuses[statusKey('A01-i1', Y25_EVEN)], 'completed') // the data is kept
})

check('Odd-only and Even-only years: only the chosen semester is scored and counted', () => {
  const st = twoFiles(['2025-26', '2026-27'], ['2025-26', '2026-27'])
  putSemesters(st.fileYearSemesters, 'A01', '2025-26', ['Odd'])
  putSemesters(st.fileYearSemesters, 'A02', '2025-26', ['Even'])
  setBoth(st, 'A01', Y25_ODD, 'completed') // counts
  setBoth(st, 'A01', Y25_EVEN, 'completed') // not tracked: left out
  setBoth(st, 'A02', Y25_ODD, 'completed') // not tracked: left out
  setBoth(st, 'A02', Y25_EVEN, 'na') // all N/A: adds nothing
  close(totalOf(st, 'A01'), (100 + 0) / 2) // 2025-26 Odd, 2026-27 Odd
  close(totalOf(st, 'A02'), 0) // 2026-27 Odd only
  close(computeScores(st, Y25_ODD).file.get('A01'), 100)
  assert.equal(computeScores(st, Y25_EVEN).file.get('A01'), null)
  assert.equal(computeScores(st, Y25_ODD).file.get('A02'), null)
  assert.equal(computeScores(st, Y25_EVEN).file.get('A02'), null) // tracked, but all N/A
  assert.deepEqual(labels(filePeriods(st, 'A01')), ['2026-27 Even', '2026-27 Odd', '2025-26 Odd'])
  assert.deepEqual(labels(filePeriods(st, 'A02')), ['2026-27 Even', '2026-27 Odd', '2025-26 Even'])
})

check('a future year is shown with its periods but left out of totals until it starts', () => {
  const st = twoFiles(['2026-27'], ['2026-27'])
  setBoth(st, 'A01', ODD, 'completed')
  const before = computeTotals(st, ODD)
  st.fileYears.A01 = ['2026-27', '2027-28']
  st.fileYears.A02 = ['2026-27', '2202-22']
  putSemesters(st.fileYearSemesters, 'A02', '2202-22', ['Odd'])
  const FAR: Period = { ay: '2202-22', sem: 'Odd' }
  st.statuses[statusKey('A02-i1', FAR)] = 'completed' // set ahead of time: still not counted
  assert.deepEqual(computeTotals(st, ODD), before) // existing scores do not change
  assert.deepEqual(labels(filePeriods(st, 'A01')), ['2027-28 Even', '2027-28 Odd', '2026-27 Even', '2026-27 Odd'])
  assert.deepEqual(labels(filePeriods(st, 'A02')), ['2202-22 Odd', '2026-27 Even', '2026-27 Odd'])
  assert.deepEqual(filePeriods(st, 'A01').map((p) => periodStarted(p, ODD)), [false, false, false, true])
  close(computeScores(st, FAR).file.get('A02'), 50) // the period itself still has its own score
  // once the year starts (August 2027), its Odd period counts
  close(totalOf(st, 'A01', { ay: '2027-28', sem: 'Odd' }), (100 + 0 + 0) / 3) // 2026-27 Odd and Even, 2027-28 Odd
})

check('a year whose label has no leading year is shown but stays upcoming, out of totals', () => {
  const st = twoFiles(['2025-26', '2026-27'], ['2026-27'])
  setBoth(st, 'A01', ODD, 'completed')
  const before = computeTotals(st, ODD)
  close(totalOf(st, 'A01'), 100 / 3) // a past year counts: 2025-26 Odd and Even, 2026-27 Odd
  st.fileYears.A01 = ['2025-26', '2026-27', 'Summer 2028']
  st.fileYears.A02 = ['2026-27', 'Summer 2028']
  putSemesters(st.fileYearSemesters, 'A01', 'Summer 2028', ['Even'])
  assert.deepEqual(labels(filePeriods(st, 'A01')), ['2026-27 Even', '2026-27 Odd', '2025-26 Even', '2025-26 Odd', 'Summer 2028 Even'])
  assert.deepEqual(computeTotals(st, ODD), before) // file, domain and overall totals do not change
  const SUMMER: Period = { ay: 'Summer 2028', sem: 'Even' }
  setBoth(st, 'A01', SUMMER, 'completed') // still editable
  close(computeScores(st, SUMMER).file.get('A01'), 100) // and the period has its own score
  assert.deepEqual(computeTotals(st, ODD), before)
  // it never starts: long after 2028, only the four dated periods count (2026-27 Odd is 100%)
  close(totalOf(st, 'A01', { ay: '2202-22', sem: 'Even' }), 100 / 4)
})

check('a year added to a file with no items: its periods are listed, the file still has no score', () => {
  const st = sample([
    [file('A01', 'A'), []],
    [file('A02', 'A'), ['completed']],
  ])
  applyYearToAll(st, '2025-26', ['Odd'])
  assert.deepEqual(labels(filePeriods(st, 'A01')), ['2026-27 Even', '2026-27 Odd', '2025-26 Odd'])
  assert.equal(computeTotals(st, ODD).file.get('A01'), null)
  assert.equal(computeScores(st, Y25_ODD).file.get('A01'), null)
  close(computeTotals(st, ODD).file.get('A02'), (100 + 0) / 2) // 2026-27 Odd, 2025-26 Odd
  close(computeTotals(st, ODD).domain.A, 50) // A01 is left out of the average
})

check('a single period has no score for a file without that year, and the file is left out of averages', () => {
  const st = twoFiles(['2026-27'], ['2025-26', '2026-27'])
  setBoth(st, 'A01', Y25_EVEN, 'completed')
  setBoth(st, 'A02', Y25_EVEN, 'partial') // 50
  const r = computeScores(st, Y25_EVEN)
  assert.equal(r.file.get('A01'), null)
  close(r.file.get('A02'), 50)
  close(r.domain.A, 50)
})

check('bands: 95+, 80 to 94, 70 to 79, below 70, none', () => {
  assert.equal(bandFor(100)?.label, 'Excellence')
  assert.equal(bandFor(95)?.label, 'Excellence')
  assert.equal(bandFor(94.5)?.label, 'Excellence') // rounds to 95
  assert.equal(bandFor(94.4)?.label, 'Compliant')
  assert.equal(bandFor(80)?.label, 'Compliant')
  assert.equal(bandFor(79)?.label, 'Moderate gaps')
  assert.equal(bandFor(70)?.label, 'Moderate gaps')
  assert.equal(bandFor(69)?.label, 'Intensive intervention')
  assert.equal(bandFor(0)?.label, 'Intensive intervention')
  assert.equal(bandFor(null), null)
  assert.equal(bandColor(null), 'grey')
  assert.equal(bandColor(96), 'green')
  assert.equal(bandColor(85), 'blue')
  assert.equal(bandColor(75), 'amber')
  assert.equal(bandColor(10), 'red')
})

console.log('Seed')
const FIVE_YEARS = ['2022-23', '2023-24', '2024-25', '2025-26', '2026-27']
const seed = initialState()
const codes = (d: DomainId) => seed.files.filter((f) => f.domain === d).sort((a, b) => a.order - b.order).map((f) => f.code)

check('D has 33 entries in order D01..D12, D13, D14..D33', () => {
  const expected = Array.from({ length: 33 }, (_, i) => `D${String(i + 1).padStart(2, '0')}`)
  assert.deepEqual(codes('D'), expected)
})
check('A has 52 entries A01..A52', () => {
  assert.deepEqual(codes('A'), Array.from({ length: 52 }, (_, i) => `A${String(i + 1).padStart(2, '0')}`))
})
check('P has 31 rows including P08.1-3 and P11.1-2 with group set', () => {
  const p = codes('P')
  assert.equal(p.length, 31)
  assert.deepEqual(p.slice(7, 10), ['P08.1', 'P08.2', 'P08.3'])
  assert.deepEqual(p.slice(12, 14), ['P11.1', 'P11.2'])
  assert.ok(seed.files.filter((f) => f.code.startsWith('P08.')).every((f) => f.group === 'P08'))
})
check('D13 is a container with no checklist', () => {
  const d13 = seed.files.find((f) => f.code === 'D13')
  assert.equal(d13?.container, 'A')
  assert.equal(seed.items.filter((i) => i.fileId === 'D13').length, 0)
})
check('every other file has four starter items', () => {
  for (const f of seed.files) if (!f.container) assert.equal(seed.items.filter((i) => i.fileId === f.id).length, 4, f.code)
})
check('every file has a one-line description under 15 words', () => {
  for (const f of seed.files) {
    const words = f.description.trim().split(/\s+/).filter(Boolean).length
    assert.ok(words > 0 && words < 15, `${f.code}: ${words} words`)
  }
})
check('older local data gains the seed descriptions when migrated', () => {
  const old = initialState() as unknown as { version: number; files: Array<Record<string, unknown>> }
  old.version = 2
  for (const f of old.files) delete f.description
  ;(old.files.find((f) => f.id === 'A08') as Record<string, unknown>).title = 'Edited title'
  const migrated = migrate(old as unknown as AppState)!
  const a08 = migrated.files.find((f) => f.id === 'A08')!
  assert.equal(a08.title, 'Edited title')
  assert.equal(a08.description, 'Batch list, guide allotment, reviews and final reports of major projects.')
  assert.deepEqual(migrated.remarks, {})
  assert.deepEqual(migrated.itemRemarks, {})
  assert.equal(migrated.version, initialState().version)
  assert.deepEqual(migrated.fileYears['A08'], FIVE_YEARS)
})
check('v4 local data gains five years per file and keeps extra catalogue years', () => {
  const old = initialState() as unknown as { version: number; academicYears: string[]; fileYears?: unknown }
  old.version = 4
  old.academicYears = ['2026-27', '2027-28']
  delete old.fileYears
  const migrated = migrate(old as unknown as AppState)!
  assert.equal(migrated.version, initialState().version)
  assert.deepEqual(migrated.academicYears, [...FIVE_YEARS, '2027-28'])
  assert.equal(migrated.fileYears['D13'], undefined)
  assert.deepEqual(migrated.fileYears['A08'], FIVE_YEARS)
  assert.equal(Object.keys(migrated.fileYears).length, migrated.files.filter((f) => !f.container).length)
})
check('v5 local data gains empty item remarks; the v8 reset then clears its statuses', () => {
  const old = initialState() as unknown as { version: number; itemRemarks?: unknown; statuses: Record<string, string> }
  old.version = 5
  delete old.itemRemarks
  old.statuses['A08-i1|2026-27|Odd'] = 'partial'
  const migrated = migrate(old as unknown as AppState)!
  assert.equal(migrated.version, initialState().version)
  assert.deepEqual(migrated.itemRemarks, {})
  assert.deepEqual(migrated.statuses, {})
})
check('v6 local data keeps its years, each with both semesters', () => {
  const old = initialState() as unknown as { version: number; fileYearSemesters?: unknown }
  old.version = 6
  delete old.fileYearSemesters
  const migrated = migrate(old as unknown as AppState)!
  assert.equal(migrated.version, initialState().version)
  assert.deepEqual(migrated.fileYearSemesters, {})
  assert.deepEqual(migrated.fileYears['A08'], FIVE_YEARS)
  assert.equal(filePeriods(migrated, 'A08').length, 10)
})
check('v7 local data: the checklist reset clears every status and the years before 2022-23', () => {
  const old = initialState()
  old.version = 7
  old.academicYears = ['2021-22', ...FIVE_YEARS, 'Summer 2028']
  old.fileYears['A08'] = ['2021-22', '2022-23', 'Summer 2028']
  old.fileYearSemesters = { 'A08|2021-22': ['Odd'], 'A08|2022-23': ['Even'] }
  old.statuses = { 'A08-i1|2021-22|Odd': 'completed', 'A08-i1|2022-23|Odd': 'na', 'A08-i2|2026-27|Even': 'partial' }
  old.remarks = { 'A08|2021-22|Odd': 'old', 'A08|2022-23|Even': 'kept' }
  old.itemRemarks = { 'A08-i1|2021-22|Even': 'old', 'A08-i1|2026-27|Odd': 'kept' }
  old.files[0]!.title = 'Edited title'
  const migrated = migrate(old)!
  assert.equal(migrated.version, 8)
  assert.deepEqual(migrated.statuses, {})
  assert.deepEqual(migrated.academicYears, [...FIVE_YEARS, 'Summer 2028'])
  assert.deepEqual(migrated.fileYears['A08'], ['2022-23', 'Summer 2028'])
  assert.deepEqual(migrated.fileYears['D01'], FIVE_YEARS)
  assert.deepEqual(migrated.fileYearSemesters, { 'A08|2022-23': ['Even'] })
  assert.deepEqual(migrated.remarks, { 'A08|2022-23|Even': 'kept' })
  assert.deepEqual(migrated.itemRemarks, { 'A08-i1|2026-27|Odd': 'kept' })
  assert.equal(migrated.files[0]!.title, 'Edited title')
  assert.ok(filePeriods(migrated, 'A08').every((p) => !beforeFirstYear(p.ay)))
})
check('the first period is 2022-23 Odd', () => {
  assert.equal(FIRST_FILE_YEAR, '2022-23')
  assert.equal(sortYears(seed.academicYears)[0], '2022-23')
  assert.deepEqual(filePeriods(seed, 'D01').at(-1), { ay: '2022-23', sem: 'Odd' })
  assert.ok(seed.academicYears.every((y) => !beforeFirstYear(y)))
})
check('item remarks: trimmed, at most 500 characters, empty removes', () => {
  assert.equal(checkItemRemark('  Signed copy pending '), 'Signed copy pending')
  assert.equal(checkItemRemark('   '), '')
  assert.equal(checkItemRemark('x'.repeat(500)).length, 500)
  assert.throws(() => checkItemRemark('x'.repeat(501)), { message: 'A remark can be at most 500 characters.' })
})
check('replace export writes item remarks, with Not completed for a remark alone', () => {
  const st = initialState()
  const [a, b] = st.items.filter((i) => i.fileId === 'A08')
  st.statuses[`${a!.id}|2026-27|Odd`] = 'completed'
  st.itemRemarks[`${a!.id}|2026-27|Odd`] = 'Filed late'
  st.itemRemarks[`${b!.id}|2026-27|Odd`] = "HoD's copy"
  const sql = stateToSql(st, 'replace')
  assert.ok(sql.includes('insert into public.item_status (item_id, ay, sem, status, remark)'))
  assert.ok(sql.includes(`('${a!.id}', '2026-27', 'Odd', 'completed', 'Filed late')`))
  assert.ok(sql.includes(`('${b!.id}', '2026-27', 'Odd', 'not_completed', 'HoD''s copy')`))
})
check('seed gives every non-container file the five years', () => {
  assert.deepEqual(seed.academicYears, FIVE_YEARS)
  for (const f of seed.files) assert.deepEqual(seed.fileYears[f.id], f.container ? undefined : FIVE_YEARS, f.code)
})
check('fresh seed scores 0 everywhere (default not completed)', () => {
  const r = computeScores(seed, ODD)
  close(r.overall, 0)
  close(r.file.get('D13'), 0)
})

check('year labels: any text, trimmed, at most 20 characters, none before 2022-23; an existing year keeps its spelling', () => {
  for (const ok of ['2202-22', '2027', 'Summer 2028', '2022-23', '2022', 'Summer 2021', 'x'.repeat(20)]) assert.equal(checkYearLabel(` ${ok} `, FIVE_YEARS), ok)
  for (const early of ['2021-22', '2021-23', ' 2021', '1999-00'])
    assert.throws(() => checkYearLabel(early, FIVE_YEARS), { message: 'Years start at 2022-23. Enter 2022-23 or later.' })
  assert.throws(() => checkYearLabel('   ', []), { message: 'Enter a year.' })
  assert.throws(() => checkYearLabel('x'.repeat(21), []), { message: 'A year can be at most 20 characters.' })
  assert.equal(checkYearLabel(' 2026-27 ', FIVE_YEARS), '2026-27')
  assert.equal(checkYearLabel(' summer 2028 ', ['Summer 2028']), 'Summer 2028')
})

check('year sorting: by the leading four-digit year, labels without one after the others', () => {
  assert.equal(yearStart('2027-28'), 2027)
  assert.equal(yearStart(' 2027'), 2027)
  assert.equal(yearStart('2202-22'), 2202)
  assert.equal(yearStart('Summer 2028'), null)
  assert.equal(yearStart('27-28'), null)
  const years = ['Summer 2028', '2202-22', '2026-27', 'Autumn', '2027', '2022-23']
  assert.deepEqual(sortYears(years), ['2022-23', '2026-27', '2027', '2202-22', 'Autumn', 'Summer 2028'])
  assert.deepEqual(sortYears(years, true), ['2202-22', '2027', '2026-27', '2022-23', 'Autumn', 'Summer 2028'])
  assert.deepEqual(years[0], 'Summer 2028') // not sorted in place
})

check('add a year to all files: skips containers and files that have it; an existing year fills gaps', () => {
  const st = initialState()
  const plain = st.files.filter((f) => !f.container).length
  st.fileYears['A08'] = [...st.fileYears['A08']!, '2027-28'] // a file that has a year the catalogue lacks
  const first = applyYearToAll(st, ' 2027-28 ', ['Even', 'Odd'])
  assert.equal(first.year, '2027-28')
  assert.deepEqual(first.semesters, ['Odd', 'Even'])
  assert.deepEqual(st.fileYearSemesters, {}) // both is the default: nothing stored
  assert.equal(first.codes.length, plain - 1)
  assert.equal(first.skipped, 1)
  assert.ok(!first.codes.includes('A08') && !first.codes.includes('D13'))
  assert.deepEqual([first.codes[0], first.codes.at(-1)], ['D01', 'P28'])
  assert.equal(first.codes.indexOf('D33') + 1, first.codes.indexOf('A01'))
  assert.equal(st.fileYears['D13'], undefined)
  assert.ok(st.academicYears.includes('2027-28'))
  for (const f of st.files) if (!f.container) assert.ok(st.fileYears[f.id]!.includes('2027-28'), f.code)
  assert.deepEqual(st.fileYears['P01'], [...FIVE_YEARS, '2027-28'])
  // every file has it: nothing gains it, the catalogue is unchanged
  const none = applyYearToAll(st, ' 2027-28 ', ['Odd'])
  assert.deepEqual([none.codes, none.skipped], [[], plain])
  assert.equal(st.academicYears.filter((y) => y === '2027-28').length, 1)
  // one file lost it: only that file gains it, with the semesters chosen now, in the stored spelling
  st.fileYears['A08'] = st.fileYears['A08']!.filter((y) => y !== '2027-28')
  const gap = applyYearToAll(st, '2027-28', ['Odd'])
  assert.deepEqual([gap.year, gap.codes, gap.skipped], ['2027-28', ['A08'], plain - 1])
  assert.deepEqual(semestersOf(st, 'A08', '2027-28'), ['Odd'])
  assert.deepEqual(semestersOf(st, 'A07', '2027-28'), ['Odd', 'Even'])
  assert.ok(st.fileYears['A08']!.includes('2027-28'))
  const even = applyYearToAll(st, 'Summer 2028', ['Even'])
  assert.deepEqual([even.codes.length, even.skipped, even.semesters], [plain, 0, ['Even']])
  assert.deepEqual(st.academicYears, [...FIVE_YEARS, '2027-28', 'Summer 2028'])
  assert.deepEqual(semestersOf(st, 'P01', 'Summer 2028'), ['Even'])
  assert.deepEqual(semestersOf(st, 'P01', '2027-28'), ['Odd', 'Even'])
  assert.equal(st.fileYearSemesters['D13|Summer 2028'], undefined)
  assert.deepEqual(applyYearToAll(st, '2026', ['Odd']).year, '2026')
  assert.deepEqual(st.fileYears['P01'], [...FIVE_YEARS.slice(0, 4), '2026', '2026-27', '2027-28', 'Summer 2028'])
  for (const bad of ['', 'x'.repeat(21)]) assert.throws(() => applyYearToAll(initialState(), bad, ['Odd']), Error, bad)
  assert.throws(() => applyYearToAll(initialState(), '2031-32', []), { message: 'Tick Odd, Even or both.' })
  assert.equal(yearToAllText('2202-22', ['Odd'], 115, 0), 'Added year 2202-22 (Odd only) to 115 files (0 already had it)')
  assert.equal(yearToAllText('2027-28', ['Odd', 'Even'], 115, 0), 'Added year 2027-28 to 115 files (0 already had it)')
})

check('delete files: all or none, containers refused, D A P order, one log line', () => {
  const st = initialState()
  assert.throws(() => filesToDelete(st.files, []), { message: 'Select at least one file.' })
  assert.throws(() => filesToDelete(st.files, ['A01', 'NOPE']), { message: 'File NOPE not found.' })
  assert.throws(() => filesToDelete(st.files, ['A01', 'D13']), { message: 'D13 holds the A files and cannot be deleted.' })
  assert.deepEqual(filesToDelete(st.files, ['P01', 'A02', 'D05', 'A02']).map((f) => f.code), ['D05', 'A02', 'P01'])
  assert.equal(deleteFilesText(['D05', 'A02']), 'Deleted 2 files: D05, A02')
  const twelve = Array.from({ length: 12 }, (_, i) => `A${String(i + 1).padStart(2, '0')}`)
  assert.equal(deleteFilesText(twelve), 'Deleted 12 files: A01, A02, A03, A04, A05 and 7 more')
})

check('delete a year: found ignoring case, counts what goes, containers never counted, one log line', () => {
  const st = initialState()
  const plain = st.files.filter((f) => !f.container).length
  const [i1, i2, i3] = st.items
  st.statuses[`${i1!.id}|2025-26|Odd`] = 'completed'
  st.statuses[`${i2!.id}|2025-26|Even`] = 'completed'
  st.statuses[`${i3!.id}|2025-26|Odd`] = 'na'
  st.statuses[`${i1!.id}|2024-25|Odd`] = 'completed' // another year: not counted
  st.itemRemarks[`${i2!.id}|2025-26|Even`] = 'Item remark'
  st.remarks['D01|2025-26|Odd'] = 'File remark'
  st.remarks['D01|2024-25|Odd'] = 'Other year'
  st.fileYears['D33'] = ['2025-26'] // its only year
  const d = yearToDelete(st, ' 2025-26 ')
  assert.deepEqual([d.year, d.codes.length, d.ticked, d.remarks, d.emptied], ['2025-26', plain, 2, 2, 1])
  assert.ok(!d.codes.includes('D13'))
  assert.deepEqual([d.codes[0], d.codes.at(-1)], ['D01', 'P28'])
  assert.equal(d.codes.indexOf('D33') + 1, d.codes.indexOf('A01'))
  st.academicYears.push('Summer 2028')
  assert.equal(yearToDelete(st, 'SUMMER 2028').year, 'Summer 2028')
  assert.deepEqual(yearToDelete(st, 'Summer 2028').codes, [])
  assert.throws(() => yearToDelete(st, '  '), { message: 'Pick a year.' })
  assert.throws(() => yearToDelete(st, '2099-00'), { message: 'Year 2099-00 does not exist.' })
  assert.ok(keyInYear('A01-i1|2025-26|Odd', '2025-26'))
  assert.ok(!keyInYear('A01-i1|2025-26|Odd', '25-26'))
  assert.ok(!keyInYear('A01-i1|2024-25|Odd', '2025-26'))
  assert.equal(deleteYearText('2025-26', 115), 'Deleted year 2025-26 from 115 files')
})

console.log('Faculty and criteria')

check('replacePerson ignores honorifics, keeps notes, drops duplicates', () => {
  assert.equal(replacePerson('Mr. Sharath', 'Sharath', 'Sagar'), 'Sagar')
  assert.equal(replacePerson('Akshatha M (proposed)', 'Akshatha M', 'Gagan P'), 'Gagan P (proposed)')
  assert.equal(replacePerson('Bhavya H S, Shalini M K', 'Bhavya H S', 'Shalini M K'), 'Shalini M K')
  assert.equal(replacePerson('C7 Team', 'Akshatha M', 'Gagan P'), 'C7 Team')
  assert.equal(replacePerson('Gagan P ', 'Gagan P', 'Lokesh T P'), 'Lokesh T P') // pasted non-breaking space
})

check('rename updates maintainer, previous maintainer, presenter and coordinator', () => {
  const st = initialState()
  const codes = applyRename(st, 'Akshatha M', 'Akshatha M R')
  assert.equal(st.files.find((f) => f.code === 'D32')!.maintainer, 'Akshatha M R (proposed)')
  assert.ok(codes.includes('A03') && codes.includes('D32'))
  assert.equal(st.criteria.find((c) => c.id === 'C7')?.coordinator, 'Akshatha M R')
  assert.ok(st.files.every((f) => !/\bAkshatha M\b(?! R)/.test(f.maintainer + f.presentedIn.person)))
})

check('reassign moves only ticked files and can record the previous maintainer', () => {
  const st = initialState()
  const codes = applyReassign(
    st,
    [
      { fileId: 'A13', from: 'Akshatha M', to: 'Gagan P' },
      { fileId: 'A01', from: 'Akshatha M', to: 'Gagan P' }, // A01 is not hers: skipped
    ],
    true,
  )
  assert.deepEqual(codes, ['A13'])
  const a13 = st.files.find((f) => f.code === 'A13')!
  assert.equal(a13.maintainer, 'Gagan P')
  assert.equal(a13.previousMaintainer, 'Akshatha M')
  assert.equal(st.files.find((f) => f.code === 'A14')!.maintainer, 'Akshatha M')
})

check('bulk criteria sets presented-in and edits related criteria, skipping containers', () => {
  const st = initialState()
  const codes = applyBulkCriteria(st, ['D01', 'D02', 'D13'], { criteria: 'C8', addRelated: ['C2', 'C1'], removeRelated: ['C9'] })
  assert.deepEqual(codes, ['D01', 'D02'])
  const d01 = st.files.find((f) => f.code === 'D01')!
  assert.equal(d01.presentedIn.criteria, 'C8')
  assert.equal(d01.presentedIn.person, 'Meenakshi H') // untouched
  assert.deepEqual(d01.relatedCriteria, ['C1', 'C2'])
})

check('seed has 31 faculty and C1 to C9 with coordinators', () => {
  const st = initialState()
  assert.equal(st.faculty.length, 31)
  assert.deepEqual(st.criteria.map((c) => c.id), ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9'])
  assert.ok(st.criteria.every((c) => c.title && c.coordinator))
})

console.log(`\nAll ${passed} checks passed.`)
