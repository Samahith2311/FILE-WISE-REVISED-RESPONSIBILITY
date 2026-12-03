/** Task and SAR status rules. Run: npm run check:tasks */
import assert from 'node:assert/strict'
import { passwordProblem } from '../src/lib/password.ts'
import { fileProblem, itemState, safeFileName, type SarSubmission } from '../src/lib/sar.ts'
import { facultyTasks, needsReupload, pendingFiles } from '../src/lib/tasks.ts'
import type { AppState, DeptFile } from '../src/types.ts'

const file = (id: string, maintainer: string, person = ''): DeptFile =>
  ({ id, code: id, container: null, maintainer, presentedIn: { criteria: '', person, proposed: false } }) as DeptFile
const items = (fileId: string, n: number) => Array.from({ length: n }, (_, i) => ({ id: `${fileId}-${i}`, fileId, order: i, label: 'x', repeating: false, note: '' }))
const period = { ay: '2026-27', sem: 'Odd' as const }
const key = (item: string) => `${item}|2026-27|Odd`

const state: Pick<AppState, 'files' | 'items' | 'statuses' | 'fileYears' | 'fileYearSemesters' | 'faculty'> = {
  faculty: [
    { id: 'f1', name: 'Akshatha M', designation: '', active: true },
    { id: 'f2', name: 'Mr. Sharath', designation: '', active: true },
  ],
  files: [
    file('A', 'Mrs. Akshatha M'),
    file('B', 'Akshatha M (proposed), Gagan P'),
    file('DONE', 'Akshatha M'),
    file('NA', 'Akshatha M'),
    file('P', 'Gagan P', 'Dr. Akshatha M'),
    file('OLD', 'Akshatha M'),
    file('S', 'Sharath'),
  ],
  items: [...items('A', 3), ...items('B', 2), ...items('DONE', 2), ...items('NA', 2), ...items('P', 1), ...items('OLD', 1), ...items('S', 1)],
  statuses: {
    [key('A-0')]: 'completed',
    [key('A-1')]: 'na',
    [key('B-0')]: 'partial',
    [key('DONE-0')]: 'completed',
    [key('DONE-1')]: 'completed',
    [key('NA-0')]: 'completed',
    [key('NA-1')]: 'na',
  },
  fileYears: { A: ['2026-27'], B: ['2026-27'], DONE: ['2026-27'], NA: ['2026-27'], P: ['2026-27'], OLD: ['2025-26'], S: ['2026-27'] },
  fileYearSemesters: {},
}
const scores = new Map([
  ['A', 50],
  ['B', 25],
  ['P', 0],
  ['S', 0],
])

const mine = facultyTasks(state, 'f1', period, scores)!
// lowest first; DONE (complete), NA (rest is N/A) and OLD (not tracked this year) are left out
assert.deepEqual(mine.map((t) => [t.file.id, t.left, t.maintaining, t.presenting]), [
  ['P', 1, false, true],
  ['B', 2, true, false],
  ['A', 1, true, false],
])
// a title on the faculty row, none on the file
assert.deepEqual(facultyTasks(state, 'f2', period, scores)!.map((t) => t.file.id), ['S'])
assert.equal(facultyTasks(state, null, period, scores), null)
assert.equal(facultyTasks(state, 'gone', period, scores), null)

const sub = (id: string, itemCode: string, status: SarSubmission['status'], createdAt: string, uploadedBy = 'me', reviewedAt: string | null = null) =>
  ({ id, itemCode, status, createdAt, uploadedBy, reviewedAt }) as SarSubmission
const submissions = [
  sub('1', '1.1.1', 'rejected', '2026-12-01T10:00', 'me', '2026-12-01T12:00'),
  sub('2', '1.1.2', 'rejected', '2026-12-01T10:00', 'me', '2026-12-01T12:00'),
  sub('3', '1.1.2', 'pending', '2026-12-01T13:00'), // re-uploaded after the rejection
  sub('4', '1.1.3', 'rejected', '2026-12-01T10:00', 'other', '2026-12-01T12:00'),
  sub('5', '1.1.4', 'pending', '2026-12-01T09:00', 'other'),
  sub('6', '1.1.1', 'approved', '2026-12-01T11:00'), // uploaded before the rejection: does not count
]
assert.deepEqual(needsReupload(submissions, 'me').map((s) => s.id), ['1'])
assert.deepEqual(pendingFiles(submissions, 'me').map((s) => s.id), ['3'])
assert.deepEqual(pendingFiles(submissions).map((s) => s.id), ['5', '3'])

const states = (...s: SarSubmission['status'][]) => itemState(s.map((status) => ({ status })))
assert.deepEqual(
  [states(), states('pending', 'approved', 'rejected'), states('rejected'), states('rejected', 'approved'), states('approved')],
  ['none', 'pending', 'rejected', 'approved', 'approved'],
)
assert.equal(fileProblem({ name: 'a.PDF', size: 26214400 }), null)
for (const [name, size] of [['a.html', 1], ['a.svg', 1], ['a.zip', 1], ['a.exe', 1], ['noext', 1], ['a.constructor', 1], ['a.pdf', 26214401], ['a.pdf', 0]] as const) {
  assert.ok(fileProblem({ name, size }), name)
}
assert.equal(safeFileName('../Réport (final) v2.1.DOCX'), 'Report-final-v2-1.docx')
assert.equal(safeFileName('अ.pdf'), 'file.pdf')
const refused = (next: string) => passwordProblem(next, 'old-secret-1', 'Gagan Prasad', 'gagan.cse@example.edu') !== null
assert.deepEqual(['short12', 'old-secret-1', ' gagan prasad ', 'GAGAN.CSE', 'a-new-secret'].map(refused), [true, true, true, true, false])
console.log('All task checks passed.')
