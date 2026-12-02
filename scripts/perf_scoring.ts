/**
 * Times the scoring work on the full state: every file and item, one academic year of
 * statuses (both semesters) and a full activity log.
 * Run: npm run perf:scoring [-- <file to write that state to, for browser timing>]
 */
import { writeFileSync } from 'node:fs'
import { computeScores, computeTotals, currentPeriod, scoreCache, statusKey } from '../src/lib/scoring'
import { initialState } from '../src/repo/initialState'
import type { AppState, ItemStatus, Period } from '../src/types'

const current = currentPeriod()
const state: AppState = initialState()
const MIX: ItemStatus[] = ['completed', 'completed', 'not_completed', 'na']
for (const sem of ['Odd', 'Even'] as const) {
  state.items.forEach((item, i) => (state.statuses[statusKey(item.id, { ay: current.ay, sem })] = MIX[i % MIX.length]!))
}
state.activity = Array.from({ length: 500 }, (_, i) => ({
  id: `a${i}`,
  at: new Date(Date.UTC(2026, 10, 1) - i * 60_000).toISOString(),
  who: 'Admin',
  what: `Set status of item ${i}`,
}))

function time(label: string, runs: number, fn: () => void): void {
  fn()
  const start = performance.now()
  for (let i = 0; i < runs; i++) fn()
  console.log(`${label}: ${((performance.now() - start) / runs).toFixed(2)} ms`)
}

console.log(`${state.files.length} files, ${state.items.length} items, ${Object.keys(state.statuses).length} statuses`)
const period: Period = current
time('totals across all years (every file)', 50, () => computeTotals(state, current))
time('one period (every file)', 200, () => computeScores(state, period))

const next: AppState = { ...state, statuses: { ...state.statuses, [statusKey(state.items[0]!.id, period)]: 'na' } }
const warm = scoreCache(state, current)
warm('all')
time('totals after one status change (only that file rescored)', 50, () => scoreCache(next, current, warm)('all'))

const out = process.argv[2]
if (out) writeFileSync(out, JSON.stringify(state))
