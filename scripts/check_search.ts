/**
 * The searches over people and files: src/lib/faculty.ts (searchPeople, searchFaculty) and
 * src/lib/search.ts (searchEverything, used by the search on every tab). Both backends load
 * the same faculty list into AppState, and every role reads it, so one check covers local
 * and Supabase, viewer and admin.
 * Run: npm run check:search
 */
import assert from 'node:assert/strict'
import { hasPerson, searchFaculty, searchPeople } from '../src/lib/faculty.ts'
import { filterFiles, maintainedBy, searchEverything } from '../src/lib/search.ts'
import type { DeptFile, Faculty } from '../src/types.ts'

const person = (id: string, name: string, designation = ''): Faculty => ({ id, name, designation, active: true })
const faculty = [
  person('f1', 'Akshatha M', 'Assistant Professor'),
  person('f2', 'Mr. Sharath', 'Associate Professor'),
  person('f3', 'Bhavya H S'),
  person('f4', 'Shalini M K'),
  person('f5', 'Newton Rao', 'Assistant Professor'),
  person('f6', 'Mak Sharma'),
]
const file = (id: string, maintainer: string) => ({ id, maintainer })
const files = [file('D01', 'Akshatha M'), file('D02', 'Bhavya H S, Shalini M K'), file('D03', 'Sharath')]
const ids = (query: string) => searchPeople(faculty, query).map((p) => p.id)

// Partial match, anywhere in the name.
assert.deepEqual(ids('aksh'), ['f1'])
assert.deepEqual(ids('hath'), ['f1'])
assert.deepEqual(ids('shal'), ['f4'])

// Case does not matter.
assert.deepEqual(ids('AKSHATHA'), ['f1'])
assert.deepEqual(ids('bHaVyA h s'), ['f3'])

// Extra spaces, inside or around, do not matter.
assert.deepEqual(ids('  akshatha   m  '), ['f1'])
assert.deepEqual(ids('bhavya  h   s'), ['f3'])
assert.deepEqual(ids('   '), [])
assert.deepEqual(ids(''), [])

// Honorifics are ignored on either side.
assert.deepEqual(ids('sharath'), ['f2'])
assert.deepEqual(ids('Dr. Akshatha'), ['f1'])
assert.deepEqual(ids('mr sharath'), ['f2'])

// A teacher with no files is still found.
assert.equal(files.filter((f) => hasPerson(f.maintainer, 'Newton Rao')).length, 0)
assert.deepEqual(ids('newton'), ['f5'])
assert.deepEqual(ids('rao'), ['f5'])

// Ranking: whole name, then name start, then word start, then anywhere; ties by name.
assert.deepEqual(ids('shalini m k'), ['f4'])
assert.deepEqual(ids('sha'), ['f2', 'f4', 'f6', 'f1'])
assert.deepEqual(ids('m'), ['f6', 'f2', 'f1', 'f4'])

// No match.
assert.deepEqual(ids('zz'), [])

// Results are the faculty records themselves: id, name, designation and active, nothing more.
for (const p of searchPeople(faculty, 'a')) assert.deepEqual(Object.keys(p).sort(), ['active', 'designation', 'id', 'name'])

// ---- The teachers list search (Faculty tab and the search on every tab): searchFaculty. ----
const teachers: Faculty[] = [
  ...faculty,
  person('f7', 'Dr. Kavya Gowda', 'Professor and Head'),
  { ...person('f8', 'Prof. Ramesh Babu', 'Associate Professor'), active: false },
  person('f9', 'Mrs. Leela  Prasad', 'Lab Instructor'),
]
const found = (query: string) => searchFaculty(teachers, query).map((p) => p.id)

// Partial names in any case.
assert.deepEqual(found('kav'), ['f7'])
assert.deepEqual(found('GOWDA'), ['f7'])
assert.deepEqual(found('kAvYa Go'), ['f7'])
assert.deepEqual(found('prasad'), ['f9'])

// Titles are ignored, typed or stored, with or without the dot; extra spaces too.
assert.deepEqual(found('kavya gowda'), ['f7'])
assert.deepEqual(found('Dr Kavya'), ['f7'])
assert.deepEqual(found('prof.  ramesh'), ['f8'])
assert.deepEqual(found('mrs leela prasad'), ['f9'])
assert.deepEqual(found('Ms. Akshatha'), ['f1'])

// A teacher with no files is found.
assert.equal(files.filter((f) => hasPerson(f.maintainer, 'Leela Prasad')).length, 0)
assert.deepEqual(found('leela'), ['f9'])

// An inactive teacher is found and keeps active: false, so the list can label them Inactive.
assert.deepEqual(found('ramesh'), ['f8'])
assert.equal(searchFaculty(teachers, 'babu')[0]?.active, false)

// Designation, in any case: name matches first, then designation matches by name.
assert.deepEqual(found('lab instructor'), ['f9'])
assert.deepEqual(found('HEAD'), ['f7'])
assert.deepEqual(found('associate'), ['f2', 'f8'])
assert.deepEqual(found('assistant  professor'), ['f1', 'f5'])
// Name ranking still applies: name start, then word start, then anywhere, ties by name.
assert.deepEqual(found('ra'), ['f8', 'f5', 'f2', 'f9'])
// Someone found by name and designation is listed once.
assert.equal(found('professor').filter((id) => id === 'f7').length, 1)

// An empty or blank query finds no one (the Faculty tab then shows everyone).
assert.deepEqual(found(''), [])
assert.deepEqual(found('    '), [])
assert.deepEqual(found('nobody here'), [])

// Same record shape: no emails or account details can come out of a search.
for (const p of searchFaculty(teachers, 'a')) assert.deepEqual(Object.keys(p).sort(), ['active', 'designation', 'id', 'name'])

// ---- The search on every tab: searchEverything, people first, then files. ----
const deptFile = (id: string, code: string, title: string, maintainer: string) =>
  ({ id, code, title, maintainer, description: '', presentedIn: { person: '' } }) as unknown as DeptFile
const state = {
  faculty: teachers,
  files: [deptFile('x1', 'D01', 'Department vision', 'Akshatha M'), deptFile('x2', 'A03', 'Lab manuals', 'Dr. Kavya Gowda')],
}
const all = (query: string) => {
  const r = searchEverything(state, query)
  return { people: r.people.map((p) => p.id), files: r.files.map((f) => f.code) }
}
assert.deepEqual(all('kavya'), { people: ['f7'], files: ['A03'] })
assert.deepEqual(all('LAB'), { people: ['f9'], files: ['A03'] })
assert.deepEqual(all('d1'), { people: [], files: ['D01'] })
assert.deepEqual(all('leela'), { people: ['f9'], files: [] })
assert.deepEqual(all('ramesh'), { people: ['f8'], files: [] })
assert.deepEqual(all(''), { people: [], files: [] })
assert.deepEqual(all('   '), { people: [], files: [] })
assert.deepEqual(Object.keys(searchEverything(state, 'a')), ['people', 'files'])

// ---- The Files tab's "Search faculty" filter: maintainedBy and filterFiles. ----
const fileIn = (code: string, domain: 'D' | 'A' | 'P', title: string, maintainer: string, container: 'A' | null = null) =>
  ({ id: code, code, domain, title, maintainer, container, description: '', presentedIn: { person: '' } }) as unknown as DeptFile
const deptFiles = [
  fileIn('D01', 'D', 'Department vision', 'Akshatha M'),
  fileIn('D02', 'D', 'Timetable', 'Bhavya H S, Akshatha M (proposed)'),
  fileIn('D13', 'D', 'Academic files', 'Akshatha M', 'A'),
  fileIn('A03', 'A', 'Lab manuals', 'Dr. Kavya Gowda, akshatha m'),
  fileIn('P01', 'P', 'Placement record', 'Prof. Ramesh Babu'),
  fileIn('P02', 'P', 'Alumni meet', 'Mr. Sharath'),
]
const codes = (list: DeptFile[]) => list.map((f) => f.code)
const byFaculty = (id: string, more: { query?: string; domain?: 'D' | 'A' | 'P' | null } = {}) =>
  codes(filterFiles(deptFiles, { person: teachers.find((p) => p.id === id)!, ...more }))

// A teacher with files: every file naming them, in any case, with or without notes or titles;
// a container (D13) is left out, so the count matches "Maintains N files".
assert.deepEqual(codes(maintainedBy(deptFiles, 'Akshatha M')), ['D01', 'D02', 'A03'])
assert.deepEqual(byFaculty('f1'), ['D01', 'D02', 'A03'])
assert.deepEqual(byFaculty('f7'), ['A03'])
// The stored name's title ("Mr. Sharath") and the file's ("Dr. Kavya Gowda") do not matter.
assert.deepEqual(byFaculty('f2'), ['P02'])

// A teacher without files: nothing, so the list shows "No files assigned to <name>".
assert.deepEqual(byFaculty('f9'), [])
assert.deepEqual(byFaculty('f5'), [])

// An inactive teacher still filters to their files.
assert.equal(teachers.find((p) => p.id === 'f8')?.active, false)
assert.deepEqual(byFaculty('f8'), ['P01'])

// Together with the file search: both must match.
assert.deepEqual(byFaculty('f1', { query: 'lab' }), ['A03'])
assert.deepEqual(byFaculty('f1', { query: 'D1' }), ['D01'])
assert.deepEqual(byFaculty('f1', { query: '  TIMETABLE ' }), ['D02'])
assert.deepEqual(byFaculty('f1', { query: 'placement' }), [])
assert.deepEqual(byFaculty('f8', { query: 'placement' }), ['P01'])
// A blank file search is no filter.
assert.deepEqual(byFaculty('f1', { query: '   ' }), ['D01', 'D02', 'A03'])

// Together with a domain box: only that domain.
assert.deepEqual(byFaculty('f1', { domain: 'D' }), ['D01', 'D02'])
assert.deepEqual(byFaculty('f1', { domain: 'A' }), ['A03'])
assert.deepEqual(byFaculty('f1', { domain: 'P' }), [])
assert.deepEqual(byFaculty('f1', { query: 'vision', domain: 'D' }), ['D01'])
assert.deepEqual(byFaculty('f1', { query: 'vision', domain: 'A' }), [])

// No teacher picked: the file search alone, as before; nothing set: every file.
assert.deepEqual(codes(filterFiles(deptFiles, { query: 'lab' })), ['A03'])
assert.deepEqual(codes(filterFiles(deptFiles, {})), codes(deptFiles))

// A teacher picked in the box (searchFaculty), then the filter: the whole path the page takes.
const picked = searchFaculty(teachers, 'dr akshatha')[0]!
assert.equal(picked.id, 'f1')
assert.deepEqual(codes(filterFiles(deptFiles, { person: picked })), ['D01', 'D02', 'A03'])

console.log('search checks passed')
