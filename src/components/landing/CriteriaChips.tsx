import { container, Reveal } from './shared'

const CRITERIA = [
  ['C1', 'Vision, mission and PEOs'],
  ['C2', 'Curriculum and teaching-learning'],
  ['C3', 'Course and program outcomes'],
  ['C4', "Students' performance"],
  ['C5', 'Faculty information'],
  ['C6', 'Facilities and technical support'],
  ['C7', 'Continuous improvement'],
  ['C8', 'First-year academics'],
  ['C9', 'Student support systems'],
] as const

export function CriteriaChips() {
  return (
    <section id="criteria" aria-labelledby="criteria-title" className={`${container} pt-24`}>
      <Reveal className="flex flex-col gap-7">
        <h2 id="criteria-title" className="text-[32px] font-medium leading-tight">
          Presented under the nine NBA criteria
        </h2>
        <ul className="flex flex-wrap gap-2.5">
          {CRITERIA.map(([code, name]) => (
            <li key={code} className="rounded-full border border-sand bg-cream-light px-[18px] py-3">
              <span className="font-bold">{code}</span> {name}
            </li>
          ))}
        </ul>
      </Reveal>
    </section>
  )
}
