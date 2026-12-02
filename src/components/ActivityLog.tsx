import { ACTIVITY_LIMIT } from '../repo'
import { useStore } from '../store'

const fmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function ActivityLog() {
  const { state } = useStore()
  if (!state) return null
  const entries = state.activity

  return (
    <section className="overflow-hidden rounded-2xl border border-sand bg-white">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-sand px-4 py-3">
        <h2 className="font-semibold text-midnight">Recent changes</h2>
        <p className="text-xs text-slate-ink">
          {entries.length} entries, newest first. The log keeps the latest {ACTIVITY_LIMIT}.
        </p>
      </header>
      {entries.length === 0 ? (
        <p className="px-4 py-6 text-center text-sm text-slate-ink">No changes recorded yet.</p>
      ) : (
        <ol className="divide-y divide-sand">
          {entries.map((e) => (
            <li key={e.id} className="grid gap-1 px-4 py-2.5 text-sm sm:grid-cols-[11rem_9rem_1fr] sm:gap-4">
              <time dateTime={e.at} className="tabular-nums text-slate-ink">
                {fmt.format(new Date(e.at))}
              </time>
              <span className="font-semibold text-midnight">{e.who}</span>
              <span className="text-midnight">{e.what}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
