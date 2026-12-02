import { bandFor, periodLabel, roundScore, sortFiles } from '../lib/scoring'
import { useStore } from '../store'
import { presentedInText } from './FileDetails'
import { useViewPeriod } from './Insights'
import { Button } from './ui'

/**
 * Printable SAR sheet rebuilt from the data: S/L, query (the file), compliance status.
 * Domains print in display order (D, A, P). D13 shows the A average; the A files follow in their own section.
 */
export function QarSheet() {
  const { state, currentPeriod, scoresFor } = useStore()
  const [period, picker] = useViewPeriod()
  const scores = scoresFor(period)
  if (!state || !scores) return null

  let sl = 0
  const rows = state.domains.flatMap((d) =>
    sortFiles(state.files.filter((f) => f.domain === d.id)).map((file) => ({ domain: d, file, sl: ++sl })),
  )

  return (
    <section className="overflow-hidden rounded-2xl border border-sand bg-white print:overflow-visible print:rounded-none print:border-0 print:shadow-none">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-sand px-4 py-3 print:border-black print:px-0">
        <div className="flex min-w-0 items-start gap-3">
          <img
            src="/brand/mit-logo.jpg"
            width={331}
            height={331}
            alt="Maharaja Institute of Technology Mysore emblem"
            className="h-14 w-14 shrink-0"
          />
          <div className="min-w-0">
            <p className="text-sm font-semibold leading-snug text-midnight print:text-black">Maharaja Institute of Technology Mysore</p>
            <p className="text-xs text-slate-ink print:text-black">Department of Computer Science &amp; Engineering</p>
            <h2 className="mt-2 text-lg font-semibold text-midnight print:text-black">SAR compliance sheet</h2>
            <p className="text-sm text-slate-ink print:text-black">
              {period === 'all' ? `All years up to ${periodLabel(currentPeriod)}` : `Academic year ${period.ay}, ${period.sem} semester`}. Overall {roundScore(scores.overall) ?? '--'}%{' '}
              {bandFor(scores.overall) ? `(${bandFor(scores.overall)!.label})` : ''}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {picker}
          <Button variant="primary" onClick={() => window.print()}>
            Print
          </Button>
        </div>
      </header>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-sand-strong text-left text-xs text-slate-ink print:text-black">
              <th scope="col" className="w-12 px-4 py-2 font-medium print:px-1">
                S/L
              </th>
              <th scope="col" className="px-2 py-2 font-medium">
                Query
              </th>
              <th scope="col" className="hidden px-2 py-2 font-medium md:table-cell print:table-cell">
                Maintainer / presented in
              </th>
              <th scope="col" className="w-48 px-4 py-2 font-medium print:px-1">
                Compliance status
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ domain, file, sl: n }, i) => {
              const score = scores.file.get(file.id) ?? null
              const band = bandFor(score)
              const firstOfDomain = i === 0 || rows[i - 1]!.domain.id !== domain.id
              return [
                firstOfDomain && (
                  <tr key={`h-${domain.id}`} className="break-after-avoid bg-cream">
                    <th colSpan={4} scope="colgroup" className="px-4 py-1.5 text-left text-xs font-semibold text-midnight print:px-1">
                      {domain.id} · {domain.name} files ({domain.range})
                    </th>
                  </tr>
                ),
                <tr key={file.id} className="break-inside-avoid border-b border-sand align-top">
                  <td className="px-4 py-1.5 tabular-nums text-slate-ink print:px-1">{n}</td>
                  <td className="px-2 py-1.5">
                    <span className="font-semibold">{file.code}</span> {file.title}
                    {file.container && <span className="text-slate-ink"> (average of {file.container} files)</span>}
                  </td>
                  <td className="hidden px-2 py-1.5 text-slate-ink md:table-cell print:table-cell">
                    {file.maintainer}
                    {presentedInText(file) && <span className="block text-xs text-slate-ink">{presentedInText(file)}</span>}
                  </td>
                  <td className="px-4 py-1.5 print:px-1">
                    {band ? (
                      <>
                        <span className="tabular-nums font-semibold">{roundScore(score)}%</span> {band.label}
                      </>
                    ) : (
                      <span className="text-slate-ink">No data</span>
                    )}
                  </td>
                </tr>,
              ]
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
