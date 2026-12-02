import { container, coralButton, Reveal } from './shared'

/** Public page, so the card never shows real scores: placeholders and decorative bars only. */
const SAMPLE_ROWS = [
  { letter: 'D', name: 'Department files', bar: 'w-[62%]', note: 'D01 to D33 · 33 files' },
  { letter: 'A', name: 'Academic files', bar: 'w-[48%]', note: 'A01 to A52 · held in D13' },
  { letter: 'P', name: 'Program files', bar: 'w-[71%]', note: 'P01 to P28 · 31 files with sub-parts' },
]

const FEATURES = [
  { title: 'Checklist per semester', note: 'Completed, partial, not done or N/A' },
  { title: 'Scores across all years', note: 'Each file tracked from 2022-23' },
  { title: 'Remarks on gaps', note: 'Why a file is not complete' },
  { title: 'Live for every viewer', note: 'No refresh needed' },
  { title: 'Print-ready QAR sheet', note: 'For the internal audit' },
]

function ReadinessCard() {
  return (
    <Reveal
      immediate
      delay={0.1}
      className="flex min-w-0 max-w-[400px] flex-[1_1_340px] flex-col gap-3.5 rounded-[20px] border border-cream/20 bg-cream/10 p-5"
    >
      <div className="flex justify-between gap-3 text-[13px] text-mist-light">
        <span>Readiness · 2026-27 Odd</span>
        <span>Sample data</span>
      </div>
      {SAMPLE_ROWS.map((r) => (
        <div key={r.letter} className="flex flex-col gap-2 rounded-[14px] bg-cream px-4 py-3.5 text-midnight">
          <div className="flex items-baseline justify-between">
            <span className="text-xl font-bold">
              {r.letter} <span className="text-sm font-medium">{r.name}</span>
            </span>
            <span className="font-semibold">[ % ]</span>
          </div>
          <div className="h-1.5 rounded-[3px] bg-cream-deep" aria-hidden="true">
            <div className={`h-1.5 rounded-[3px] bg-coral ${r.bar}`} />
          </div>
          <span className="text-xs text-slate-ink">{r.note}</span>
        </div>
      ))}
    </Reveal>
  )
}

function FeatureStrip() {
  return (
    <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(190px,100%),1fr))] border-t border-cream/18">
      {FEATURES.map((f, i) => (
        <li key={f.title} className={`flex flex-col gap-1.5 pb-[26px] pr-5 pt-[22px] ${i === 0 ? '-mt-px border-t-2 border-coral' : ''}`}>
          <span className="font-semibold">{f.title}</span>
          <span className="text-sm text-mist">{f.note}</span>
        </li>
      ))}
    </ul>
  )
}

export function Hero({ onSignIn }: { onSignIn: () => void }) {
  return (
    <section aria-labelledby="hero-title" className={`${container} flex flex-col gap-[72px] pt-[72px] text-cream`}>
      <div className="flex flex-wrap items-end justify-between gap-12">
        <Reveal immediate className="flex min-w-0 max-w-[720px] flex-[999_1_560px] flex-col gap-6">
          <p className="text-sm uppercase tracking-[0.08em] text-coral-soft">SAR and NBA file tracking</p>
          <h1 id="hero-title" className="text-[clamp(2.5rem,1rem+6vw,4.75rem)] font-medium leading-[1.02] tracking-[-0.02em]">
            Every accreditation file, accounted for.
          </h1>
          <p className="max-w-[560px] text-lg leading-[1.6] text-mist-light">
            One dashboard for the department's D, A and P files. A checklist for every academic year and semester, completion
            scores, remarks on gaps and a live activity log, ready when the SAR is due.
          </p>
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={onSignIn} className={`${coralButton} min-h-12 px-6`}>
              Sign in to the dashboard
            </button>
            <a
              href="#workflow"
              className="inline-flex min-h-12 items-center rounded-full border border-cream/50 px-6 font-medium transition-opacity hover:opacity-85 focus-ring-dark"
            >
              See how it works
            </a>
          </div>
        </Reveal>
        <ReadinessCard />
      </div>
      <FeatureStrip />
    </section>
  )
}
