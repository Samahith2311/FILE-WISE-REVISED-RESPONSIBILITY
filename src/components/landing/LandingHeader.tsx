import { container, coralButton } from './shared'

const LINKS = [
  { href: '#top', label: 'Home' },
  { href: '#domains', label: 'File domains' },
  { href: '#criteria', label: 'NBA criteria' },
  { href: '#workflow', label: 'Workflow' },
]

export function LandingHeader({ onSignIn, className = '' }: { onSignIn: () => void; className?: string }) {
  return (
    <header className={`${container} flex flex-wrap items-center justify-between gap-4 pt-6 ${className}`}>
      <a href="#top" className="flex items-center gap-3 rounded-lg transition-opacity hover:opacity-85 focus-ring-dark">
        <img src="/brand/dept-files-logo.svg" width={44} height={44} alt="" className="size-11 shrink-0" />
        <span className="flex flex-col">
          <span className="text-[17px] font-bold leading-tight">Department Files</span>
          <span className="text-xs text-mist">CSE · MIT Mysore</span>
        </span>
      </a>

      {/* Below lg the pill gets its own row; below sm it becomes a 2 x 2 grid. */}
      <nav aria-label="Main" className="order-last w-full lg:order-none lg:w-auto">
        <ul className="grid grid-cols-2 gap-1 rounded-3xl border border-cream/16 bg-cream/8 p-[5px] sm:flex sm:w-fit sm:rounded-full">
          {LINKS.map((l) => (
            <li key={l.href}>
              <a
                href={l.href}
                className={`flex min-h-11 items-center justify-center whitespace-nowrap rounded-full px-4 text-sm transition-opacity hover:opacity-85 focus-ring-dark ${
                  l.href === '#top' ? 'bg-cream/14 font-medium' : ''
                }`}
              >
                {l.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <button type="button" onClick={onSignIn} className={`${coralButton} min-h-11 px-[22px] text-[15px]`}>
        Sign in
      </button>
    </header>
  )
}
