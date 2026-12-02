import { container, Reveal } from './shared'

const DOMAINS = [
  {
    letter: 'D',
    title: 'Department files',
    body: 'D01 to D33. Registers, circulars, committees, budgets, assets and safety. D13 holds the academic files.',
    dark: true,
  },
  {
    letter: 'A',
    title: 'Academic files',
    body: 'A01 to A52. Faculty and student details, meetings, projects, internals, results, placements and publications.',
    dark: false,
  },
  {
    letter: 'P',
    title: 'Program files',
    body: 'P01 to P28, with P08 and P11 in parts. Vision and PEOs, curriculum, CO and PO attainment, faculty, labs and audits.',
    dark: false,
  },
]

export function DomainCards() {
  return (
    <section id="domains" aria-labelledby="domains-title" className={`${container} pt-28`}>
      <Reveal className="flex flex-col gap-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 id="domains-title" className="max-w-[620px] text-5xl font-medium leading-[1.1] tracking-[-0.02em]">
            Three file domains, in the official order.
          </h2>
          <p className="max-w-[420px] leading-[1.6] text-slate-ink">
            Straight from the Revised File Allocation 2026-27. Each file keeps its maintainer, the criterion it is presented under,
            and its own years.
          </p>
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] gap-5">
          {DOMAINS.map((d) => (
            <article
              key={d.letter}
              className={`flex min-h-[240px] flex-col gap-3.5 rounded-[20px] p-7 ${d.dark ? 'bg-midnight text-cream' : 'bg-white'}`}
            >
              <span className={`text-[64px] font-semibold leading-none ${d.dark ? 'text-coral' : 'text-coral-ink'}`}>{d.letter}</span>
              <h3 className="text-2xl font-semibold">{d.title}</h3>
              <p className={`leading-[1.6] ${d.dark ? 'text-mist' : 'text-slate-ink'}`}>{d.body}</p>
            </article>
          ))}
        </div>
      </Reveal>
    </section>
  )
}
