import { ClosingSection, LandingFooter } from './ClosingSection'
import { CriteriaChips } from './CriteriaChips'
import { DomainCards } from './DomainCards'
import { Hero } from './Hero'
import { LandingHeader } from './LandingHeader'
import { Workflow } from './Workflow'

/**
 * Public landing page shown before sign-in. Static content only: it reads no store, repo or Supabase data.
 *
 * Layout: a grid whose first two rows are the header and the hero. The glow layer spans both rows,
 * so one background sits behind the header and the hero while <header> stays outside <main>.
 */
export function LandingPage({ onSignIn }: { onSignIn: () => void }) {
  return (
    <div
      id="top"
      className="landing-page grid grid-cols-1 bg-cream font-tight text-midnight [&_:is(h1,h2,h3)]:font-tight"
    >
      <div aria-hidden="true" className="bg-night-glow col-start-1 row-span-2 row-start-1" />
      <LandingHeader onSignIn={onSignIn} className="col-start-1 row-start-1 text-cream" />
      <main className="col-start-1 row-span-2 row-start-2 grid grid-rows-subgrid">
        <Hero onSignIn={onSignIn} />
        <div>
          <DomainCards />
          <CriteriaChips />
          <Workflow />
          <ClosingSection onSignIn={onSignIn} />
        </div>
      </main>
      <LandingFooter />
    </div>
  )
}
