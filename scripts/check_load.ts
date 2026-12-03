/**
 * Runs SupabaseRepo.load() against a fake client with network delay, and reports how many
 * requests it makes and how long the first state takes. No Supabase project is touched.
 * Run: npm run check:load
 */
import assert from 'node:assert/strict'
import type { SupabaseClient } from '@supabase/supabase-js'
import { SupabaseRepo } from '../src/repo/SupabaseRepo'

/** One request and the realtime subscribe each take this long. */
const RTT = 200
const SUBSCRIBE = 300

type Row = Record<string, unknown>
const rows = (n: number, make: (i: number) => Row = (i) => ({ id: `r${i}` })) => Array.from({ length: n }, (_, i) => make(i))
const status = (i: number) => ({ item_id: `i${i}`, ay: '2026-27', sem: 'Odd', status: 'completed', remark: null })

/** Row counts of the seeded project, plus one full year of statuses (460 items, both semesters). */
function tables(statuses: number): Record<string, Row[]> {
  return {
    academic_years: rows(5, (i) => ({ ay: `202${i}-2${i + 1}` })),
    faculty: rows(31, (i) => ({ id: `f${i}`, name: `n${i}`, designation: '', active: true })),
    criteria: rows(9, (i) => ({ id: `C${i + 1}`, title: '', coordinator: '' })),
    files: rows(116),
    checklist_items: rows(460),
    item_status: rows(statuses, status),
    file_remarks: [],
    file_years: rows(575, (i) => ({ file_id: `r${i % 115}`, ay: `202${Math.floor(i / 115)}-xx`, semesters: ['Odd', 'Even'] })),
    activity_log: rows(500, (i) => ({ id: i, at: '2026-01-01', who: '', what: '' })),
  }
}

function fakeClient(data: Record<string, Row[]>, maxRows: number) {
  const log: string[] = []
  const query = (table: string) => {
    let from = 0
    let to = Infinity
    let counted = false
    const q = {
      select: (_columns?: string, options?: { count?: string }) => ((counted = !!options?.count), q),
      order: () => q,
      range: (a: number, b: number) => ((from = a), (to = b), q),
      limit: (n: number) => ((to = n - 1), q),
      then(resolve: (r: unknown) => void) {
        log.push(table)
        const all = data[table]!
        const page = all.slice(from, Math.min(to + 1, from + maxRows))
        setTimeout(() => resolve({ data: page, error: null, count: counted ? all.length : null }), RTT)
      },
    }
    return q
  }
  const channel = {
    on: () => channel,
    subscribe: (cb: (s: string) => void) => (setTimeout(() => cb('SUBSCRIBED'), SUBSCRIBE), channel),
  }
  const sb = {
    auth: { onAuthStateChange: () => undefined },
    channel: () => channel,
    removeChannel: async () => undefined,
    from: query,
  } as unknown as SupabaseClient
  return { sb, log }
}

async function load(statuses: number, maxRows = 1000) {
  const { sb, log } = fakeClient(tables(statuses), maxRows)
  const repo = new SupabaseRepo(sb)
  const start = performance.now()
  const state = await repo.load()
  const ms = Math.round(performance.now() - start)
  const atReady = log.length
  // Let the reload that follows SUBSCRIBED finish.
  await new Promise((r) => setTimeout(r, RTT * 8))
  return { state, ms, atReady, total: log.length, log }
}

const full = await load(920)
console.log(`full state: first data after ${full.ms} ms (${(full.ms / RTT).toFixed(1)} round trips), ${full.atReady} requests by then, ${full.total} in all`)
const perTable = new Map<string, number>()
for (const t of full.log) perTable.set(t, (perTable.get(t) ?? 0) + 1)
console.log('requests per table:', Object.fromEntries(perTable))
console.log('rows per table:', Object.fromEntries(Object.entries(tables(920)).map(([t, r]) => [t, r.length])))
assert.equal(Object.keys(full.state.statuses).length, 920)
assert.equal(full.atReady, 9, 'one request per table before the first screen')
assert.ok(full.ms < RTT * 1.8, 'tables are fetched in parallel, in one round trip')

for (const maxRows of [1000, 400]) {
  const big = await load(2500, maxRows)
  assert.equal(Object.keys(big.state.statuses).length, 2500)
  console.log(`  ok  a 2500-row table loads completely (server max_rows ${maxRows})`)
}
process.exit(0)
