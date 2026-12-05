/**
 * Feeds bursts of realtime events through SupabaseRepo on a fake client. A burst applied
 * in one pass must give the same state as the same events applied one by one, and a
 * "Delete a year" burst (1,036 events) must stay under 150 ms. No Supabase project is touched.
 * Run: npm run check:burst
 */
import assert from 'node:assert/strict'
import type { SupabaseClient } from '@supabase/supabase-js'
import { SupabaseRepo } from '../src/repo/SupabaseRepo'
import type { AppState, User } from '../src/types'

const LIMIT_MS = 150

type Row = Record<string, unknown>
type Event = [table: string, type: 'INSERT' | 'UPDATE' | 'DELETE', row: Row]
const make = (n: number, row: (i: number) => Row) => Array.from({ length: n }, (_, i) => row(i))
const wait = (ms = 80) => new Promise((r) => setTimeout(r, ms))

const SEMS = ['Odd', 'Even']
/** 460 items in two semesters: 920 statuses of the year that is deleted, and 40 of another year. */
const statusKeys = (ay: string, n: number) => make(n, (i) => ({ item_id: `i${i % 460}`, ay, sem: SEMS[Math.floor(i / 460)] }))
const doomed = statusKeys('2026-27', 920)
const doomedYears = make(116, (i) => ({ file_id: `r${i}`, ay: '2026-27' }))

function tables(): Record<string, Row[]> {
  return {
    academic_years: [{ ay: '2025-26' }, { ay: '2026-27' }],
    faculty: [],
    criteria: [],
    files: make(116, (i) => ({ id: `r${i}`, sort_order: i })),
    checklist_items: make(460, (i) => ({ id: `i${i}`, file_id: `r${i % 116}`, sort_order: i })),
    item_status: [...doomed, ...statusKeys('2025-26', 40)].map((k, i) => ({ ...k, status: 'completed', remark: i % 7 ? null : 'note' })),
    file_remarks: make(116, (i) => ({ file_id: `r${i}`, ay: '2026-27', sem: 'Odd', remark: 'r' })),
    file_years: [...doomedYears, ...make(116, (i) => ({ file_id: `r${i}`, ay: '2025-26' }))].map((k) => ({ ...k, semesters: SEMS })),
    activity_log: [],
  }
}

async function open() {
  const data = tables()
  const handlers: Record<string, (p: unknown) => void> = {}
  let subscribed: (status: string) => void = () => undefined
  const query = (table: string) => {
    let rows = data[table]!
    const q = {
      select: () => q,
      order: () => q,
      range: (a: number, b: number) => ((rows = rows.slice(a, b + 1)), q),
      limit: () => q,
      upsert: (row: Row) => ((rows = [row]), q),
      then(resolve: (r: unknown) => void) {
        const result = { data: rows, error: null, count: data[table]!.length }
        setTimeout(() => resolve(result), 5)
      },
    }
    return q
  }
  const channel = {
    on: (_type: string, filter: { table: string }, cb: (p: unknown) => void) => ((handlers[filter.table] = cb), channel),
    subscribe: (cb: (status: string) => void) => ((subscribed = cb), channel),
  }
  const sb = {
    auth: { onAuthStateChange: () => undefined, getSession: async () => ({ data: { session: null } }) },
    channel: () => channel,
    removeChannel: async () => undefined,
    from: query,
  } as unknown as SupabaseClient
  const repo = new SupabaseRepo(sb)
  const first = await repo.load()
  const seen: AppState[] = []
  repo.subscribe((s) => seen.push(s))
  const send = ([table, eventType, row]: Event) => handlers[table]!(eventType === 'DELETE' ? { eventType, old: row } : { eventType, new: row })
  return { repo, first, seen, send, resubscribe: () => subscribed('SUBSCRIBED') }
}

/** Applies the events one by one, then as one burst, and returns the one state both must give. */
async function same(events: Event[]) {
  const one = await open()
  for (const e of events) {
    one.send(e)
    await one.repo.load() // reading the state applies whatever is waiting
  }
  const expected = await one.repo.load()

  const read = await open()
  const start = performance.now()
  events.forEach(read.send)
  const state = await read.repo.load()
  const ms = performance.now() - start
  assert.deepEqual(state, expected, 'one pass on read equals one by one')

  const timer = await open()
  for (const e of events) {
    timer.send(e)
    timer.send(e) // applying a change twice is harmless
  }
  await wait()
  assert.equal(timer.seen.length, 1, 'one render for the whole burst')
  assert.deepEqual(timer.seen[0], expected, 'one pass on the timer equals one by one')
  assert.deepEqual(timer.first, (await open()).first, 'the state already handed out is not touched')
  return { state: expected, ms }
}

// "Delete a year": the measured burst.
const year = await same([
  ...doomed.map((k): Event => ['item_status', 'DELETE', k]),
  ...doomedYears.map((k): Event => ['file_years', 'DELETE', k]),
])
assert.equal(Object.keys(year.state.statuses).length, 40)
assert.deepEqual(year.state.fileYears.r0, ['2025-26'])
console.log(`  ok  1036 events give the same state as one by one; applied in ${year.ms.toFixed(0)} ms`)

// Every other kind of change, cascades included, in one burst.
const status = { item_id: 'i1', ay: '2025-26', sem: 'Odd' }
const mixed = await same([
  ['item_status', 'UPDATE', { ...status, status: 'na', remark: 'later' }],
  ['files', 'DELETE', { id: 'r1' }], // takes item i1 and that status with it
  ['checklist_items', 'DELETE', { id: 'i2' }],
  ['item_status', 'INSERT', { item_id: 'i3', ay: '2030-31', sem: 'Odd', status: 'completed', remark: null }],
  ['file_remarks', 'DELETE', { file_id: 'r4', ay: '2026-27', sem: 'Odd' }],
  ['file_remarks', 'INSERT', { file_id: 'r5', ay: '2025-26', sem: 'Even', remark: 'new' }],
  ['file_years', 'INSERT', { file_id: 'r6', ay: '2030-31', semesters: ['Odd'] }],
  ['academic_years', 'INSERT', { ay: '2030-31' }],
  ['files', 'DELETE', { id: 'r7' }],
])
assert.equal(mixed.state.statuses['i1|2025-26|Odd'], undefined)
assert.equal(mixed.state.statuses['i3|2030-31|Odd'], 'completed')
assert.equal(mixed.state.fileYears.r1, undefined)
console.log('  ok  a mixed burst with cascading deletes gives the same state as one by one')

// This browser's own write is in the state at once, after the events that were waiting.
const own = await open()
const k = doomed[0]!
own.send(['item_status', 'DELETE', k])
await own.repo.setStatus(String(k.item_id), { ay: String(k.ay), sem: 'Odd' }, 'na', { role: 'admin' } as User)
own.send(['item_status', 'DELETE', doomed[1]!])
await wait()
assert.equal(own.seen.at(-1)!.statuses['i0|2026-27|Odd'], 'na')
assert.equal(own.seen.at(-1)!.statuses['i1|2026-27|Odd'], undefined)
console.log('  ok  a confirmed write lands after the events queued before it')

// Events that arrive during a reload are replayed onto its result.
const reload = await open()
reload.resubscribe()
reload.send(['item_status', 'DELETE', k])
await wait()
assert.equal(reload.seen.at(-1)!.statuses['i0|2026-27|Odd'], undefined)
assert.equal(Object.keys(reload.seen.at(-1)!.statuses).length, 959)
console.log('  ok  events during a reload are replayed onto its result')

assert.ok(year.ms < LIMIT_MS, `the burst took ${year.ms.toFixed(0)} ms, the limit is ${LIMIT_MS} ms`)
process.exit(0)
