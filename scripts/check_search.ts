/**
 * The Files view search over people (src/lib/faculty.ts, searchPeople). Both backends load
 * the same faculty list into AppState, so one check covers local and Supabase.
 * Run: npm run check:search
 */
import assert from 'node:assert/strict'
import { hasPerson, searchPeople } from '../src/lib/faculty.ts'
import type { Faculty } from '../src/types.ts'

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

console.log('search checks passed')
