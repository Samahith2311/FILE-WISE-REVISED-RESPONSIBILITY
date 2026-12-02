import { container, Reveal } from './shared'

const STEPS = [
  { title: 'Open a file', body: 'Find it by code, title or maintainer and open its year.' },
  { title: 'Tick the checklist', body: 'Mark each item completed, partial, not done or N/A.' },
  { title: 'Explain the gaps', body: 'Add a remark where a file is not yet complete.' },
  { title: 'Present in the SAR', body: 'Use the criteria view and QAR sheet when the audit comes.' },
]

export function Workflow() {
  return (
    <section id="workflow" aria-labelledby="workflow-title" className={`${container} pb-28 pt-24`}>
      <Reveal className="flex flex-col gap-9">
        <h2 id="workflow-title" className="text-5xl font-medium leading-[1.1] tracking-[-0.02em]">
          Four steps, every semester.
        </h2>
        <ol className="grid grid-cols-[repeat(auto-fit,minmax(min(240px,100%),1fr))] gap-5">
          {STEPS.map((s, i) => (
            <li key={s.title} className="flex flex-col gap-2.5 border-t-2 border-midnight pt-5">
              <span className="text-sm font-semibold text-coral-ink">{String(i + 1).padStart(2, '0')}</span>
              <h3 className="text-[22px] font-semibold leading-snug">{s.title}</h3>
              <p className="leading-[1.6] text-slate-ink">{s.body}</p>
            </li>
          ))}
        </ol>
      </Reveal>
    </section>
  )
}
