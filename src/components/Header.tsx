import type { ReactNode } from 'react'
import { useStore } from '../store'
import { BACKEND } from '../lib/supabase'
import { ExportButton, Lazy } from './lazy'
import { BandLabel, Badge, Button, Pct, ProgressBar } from './ui'

/** Thin midnight strip above everything. */
export function TopStrip() {
  return (
    <div className="bg-midnight text-mist-light print:hidden">
      <p className="mx-auto max-w-6xl px-4 py-1.5 text-[11px] leading-snug sm:text-xs">
        Maharaja Institute of Technology Mysore
        <span className="px-1.5 text-mist" aria-hidden="true">
          |
        </span>
        Department of Computer Science &amp; Engineering
      </p>
    </div>
  )
}

/** College emblem and name. The name banner already carries the emblem, so small screens show the emblem alone. */
function Brand() {
  return (
    <div className="flex shrink-0 items-center">
      <img
        src="/brand/mit-name.webp"
        width={1600}
        height={207}
        fetchPriority="high"
        alt="Maharaja Institute of Technology Mysore"
        className="hidden h-12 w-auto md:block lg:h-14"
      />
      <span className="flex items-center gap-2 md:hidden">
        <img src="/brand/mit-logo.jpg" width={331} height={331} alt="" className="h-10 w-10" />
        <span className="text-base font-semibold leading-tight text-midnight">MIT Mysore</span>
      </span>
    </div>
  )
}

export function Header({ children }: { children?: ReactNode }) {
  const { state, user, isAdmin, scoresFor, signOut } = useStore()
  // The shell shows as soon as someone is signed in; the score fills in with the data.
  if (!user) return null
  const overall = scoresFor('all')?.overall ?? null

  return (
    <>
      <TopStrip />
      <header className="bg-cream print:hidden">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <Brand />
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <div className="min-w-0 text-right">
              <p className="truncate text-sm font-semibold leading-tight" title={user.name}>
                {user.name}
              </p>
              <Badge tone={isAdmin ? 'dark' : 'outline'}>{isAdmin ? 'Admin' : 'View only'}</Badge>
            </div>
            <Button variant="secondary" onClick={() => void signOut()}>
              Sign out
            </Button>
          </div>
        </div>

        <div className="bg-night-glow-soft text-cream">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-4">
            <div className="mr-auto flex items-center gap-3">
              <img
                src="/brand/dept-files-logo-112.png"
                srcSet="/brand/dept-files-logo-112.png 1x, /brand/dept-files-logo-224.png 2x"
                width={56}
                height={56}
                alt=""
                className="h-12 w-12 shrink-0 md:h-14 md:w-14"
              />
              <div>
                <h1 className="text-lg font-semibold leading-tight text-cream">Department Files</h1>
                <p className="text-xs text-mist">QAR / NBA file tracking</p>
              </div>
            </div>

            {state && isAdmin && BACKEND === 'local' && (
              <div className="flex flex-wrap items-center gap-2">
                <Lazy>
                  <ExportButton />
                </Lazy>
              </div>
            )}

            {/* Cream card, like the landing readiness card, so the band colours keep their contrast. */}
            <div className="w-48 rounded-xl bg-cream px-3 py-2 text-midnight">
              <div className="flex items-baseline justify-between">
                <span className="text-xs text-slate-ink">
                  Overall<span className="ml-1 text-[11px]">All years</span>
                </span>
                <Pct score={overall} className="text-lg" />
              </div>
              <ProgressBar score={overall} />
              <BandLabel score={overall} />
            </div>
          </div>
        </div>
      </header>
      {children && (
        <div className="sticky top-0 z-20 border-t border-cream/10 bg-midnight shadow-md print:hidden">
          <div className="mx-auto max-w-6xl px-2 sm:px-4">{children}</div>
        </div>
      )}
    </>
  )
}

export function Footer() {
  return (
    <footer className="bg-midnight text-cream print:hidden">
      <div className="mx-auto flex max-w-6xl flex-col gap-1 px-4 py-4 text-xs sm:flex-row sm:items-center sm:justify-between">
        <p className="font-semibold">Maharaja Institute of Technology Mysore, Department of CSE</p>
        <p className="text-mist">
          Accreditation file tracking <span aria-hidden="true">&middot;</span> {new Date().getFullYear()}
        </p>
      </div>
    </footer>
  )
}
