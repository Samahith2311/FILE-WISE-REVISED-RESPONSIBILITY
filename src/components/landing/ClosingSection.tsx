import { container, coralButton, Reveal } from './shared'

export function ClosingSection({ onSignIn }: { onSignIn: () => void }) {
  return (
    <section aria-labelledby="closing-title" className="bg-midnight text-cream">
      <Reveal className={`${container} flex flex-wrap items-center justify-between gap-8 py-16`}>
        <div className="flex max-w-[560px] flex-col gap-2.5">
          <h2 id="closing-title" className="text-[32px] font-medium leading-tight">
            Ready for the next audit?
          </h2>
          <p className="text-mist">Accounts are created by the department. Ask the NBA coordinator for access.</p>
        </div>
        <button type="button" onClick={onSignIn} className={`${coralButton} min-h-[52px] px-7`}>
          Sign in
        </button>
      </Reveal>
    </section>
  )
}

export function LandingFooter() {
  return (
    <footer className="border-t border-cream/14 bg-midnight">
      <div className={`${container} flex flex-wrap justify-between gap-3 py-5 text-[13px] text-mist`}>
        <span>Maharaja Institute of Technology Mysore · Department of Computer Science and Engineering</span>
        <span className="tracking-[0.12em]">QUALITY · EXCELLENCE · TRANSPARENCY</span>
      </div>
    </footer>
  )
}
