import type { ReactNode } from 'react'
import { useStore } from '../store'
import { BACKEND } from '../lib/supabase'
import { ExportButton } from './AdminForms'
import { BandLabel, Badge, Button, Pct, ProgressBar } from './ui'

/** Thin navy strip above everything, as on mitmysore.in. */
export function TopStrip() {
  return (
    <div className="bg-navy text-white print:hidden">
      <p className="mx-auto max-w-6xl px-4 py-1.5 text-[11px] leading-snug sm:text-xs">
        Maharaja Institute of Technology Mysore
        <span className="px-1.5 text-white/60" aria-hidden="true">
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
        alt="Maharaja Institute of Technology Mysore"
        className="hidden h-12 w-auto md:block lg:h-14"
      />
      <span className="flex items-center gap-2 md:hidden">
        <img src="/brand/mit-logo.jpg" width={331} height={331} alt="" className="h-10 w-10" />
        <span className="font-serif text-base font-bold leading-tight text-navy">MIT Mysore</span>
      </span>
    </div>
  )
}

export function Header({ children }: { children?: ReactNode }) {
  const { state, user, isAdmin, scoresFor, signOut } = useStore()
  if (!state || !user) return null
  const overall = scoresFor('all')?.overall ?? null

  return (
    <>
      <TopStrip />
      <header className="bg-white print:hidden">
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

        <div className="border-t border-stone-200">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3">
            <div className="mr-auto flex items-center gap-3">
              <img
                src="/brand/dept-files-logo-512.png"
                srcSet="/brand/dept-files-logo-512.png 1x, /brand/dept-files-logo-1024.png 2x"
                width={56}
                height={56}
                alt=""
                className="h-12 w-12 shrink-0 md:h-14 md:w-14"
              />
              <div>
                <h1 className="text-lg font-bold leading-tight text-navy">Department Files</h1>
                <p className="text-xs text-stone-600">QAR / NBA file tracking</p>
              </div>
            </div>

            {isAdmin && BACKEND === 'local' && (
              <div className="flex flex-wrap items-center gap-2">
                <ExportButton />
              </div>
            )}

            <div className="w-44">
              <div className="flex items-baseline justify-between">
                <span className="text-xs text-stone-600">
                  Overall<span className="ml-1 text-[11px]">All years</span>
                </span>
                <Pct score={overall} className="font-serif text-lg" />
              </div>
              <ProgressBar score={overall} />
              <BandLabel score={overall} />
            </div>
          </div>
        </div>
      </header>
      {children && (
        <div className="sticky top-0 z-20 bg-navy shadow-md print:hidden">
          <div className="mx-auto max-w-6xl px-2 sm:px-4">{children}</div>
        </div>
      )}
    </>
  )
}

export function Footer() {
  return (
    <footer className="bg-navy-deep text-white print:hidden">
      <div className="mx-auto flex max-w-6xl flex-col gap-1 px-4 py-4 text-xs sm:flex-row sm:items-center sm:justify-between">
        <p className="font-semibold">Maharaja Institute of Technology Mysore, Department of CSE</p>
        <p className="text-slate-300">
          Accreditation file tracking <span aria-hidden="true">&middot;</span> {new Date().getFullYear()}
        </p>
      </div>
    </footer>
  )
}
