import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ROLE_NAMES } from '../../supabase/functions/_shared/people.ts'
import { auth } from '../auth'
import { isSuperAdmin } from '../lib/roles'
import { NOTIFICATION_LIMIT } from '../repo/SarRepo'
import { useSar } from '../sarStore'
import { useStore } from '../store'
import { ChangePassword } from './ChangePassword'
import { BandLabel, Badge, Button, Chevron, Pct, ProgressBar } from './ui'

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

/** Round college emblem with the app name. The strip above already names the college and department. */
function Brand() {
  return (
    <div className="flex shrink-0 items-center gap-2 md:gap-3">
      <img src="/brand/mit-logo.jpg" width={331} height={331} alt="" className="h-10 w-10 rounded-full md:h-12 md:w-12" />
      <span>
        <span className="block text-base font-semibold leading-tight text-midnight md:text-lg">Department Files</span>
        <span className="block text-xs leading-tight text-slate-ink">MIT Mysore</span>
      </span>
    </div>
  )
}

/** Unread count of the signed-in user's notifications; opens the Notifications tab. */
function Bell({ onClick, onDark = false }: { onClick: () => void; onDark?: boolean }) {
  const { unread } = useSar()
  // Only the newest notifications are loaded, so a full count means "at least".
  const label = unread >= NOTIFICATION_LIMIT ? '99+' : String(unread)
  // Rendered twice: beside the name from 640px up, and in the midnight bar on narrow screens,
  // where the top row has no room to spare.
  const look = onDark
    ? 'grid border-cream/60 text-cream hover:bg-cream/10 focus-ring-dark sm:hidden'
    : 'hidden border-sand-strong text-midnight hover:bg-cream-deep/60 focus-ring-light sm:grid'
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Notifications, ${unread} unread`}
      className={`relative h-10 w-10 shrink-0 place-items-center rounded-full border ${look}`}
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M18 9a6 6 0 1 0-12 0c0 6-2 7.5-2 7.5h16S18 15 18 9Z" />
        <path d="M10 20a2.2 2.2 0 0 0 4 0" />
      </svg>
      {unread > 0 && (
        <span
          className={`absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full px-1 text-[11px] font-semibold tabular-nums ${
            onDark ? 'bg-cream text-midnight' : 'bg-midnight text-cream'
          }`}
        >
          {label}
        </span>
      )}
    </button>
  )
}

/** The signed-in person. With passwords to change (not in the demo), their name opens a menu. */
function UserMenu() {
  const { user, isAdmin } = useStore()
  const [open, setOpen] = useState(false)
  const [changing, setChanging] = useState(false)
  const [changed, setChanged] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const menuId = useId()

  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      trigger.current?.focus()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  if (!user) return null
  const who = (
    <>
      <span className="block truncate text-sm font-semibold leading-tight" title={user.name}>
        {user.name}
      </span>
      <Badge tone={isAdmin ? 'dark' : 'outline'}>{isSuperAdmin(user.role) ? ROLE_NAMES.super_admin : isAdmin ? 'Admin' : 'View only'}</Badge>
    </>
  )
  if (!auth.changePassword) return <div className="min-w-0 text-right">{who}</div>

  return (
    <div ref={box} className="relative min-w-0">
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={menuId}
        className="flex max-w-full items-center gap-1 rounded-lg px-1.5 py-0.5 hover:bg-cream-deep/60 focus-ring-light"
      >
        <span className="min-w-0 text-right">{who}</span>
        <Chevron open={open} />
      </button>
      <div
        id={menuId}
        hidden={!open}
        className="absolute right-0 top-full z-30 mt-1 whitespace-nowrap rounded-xl border border-sand-strong bg-white p-1 shadow-lg"
      >
        <Button
          variant="ghost"
          onClick={() => {
            // Focus returns here when the dialog closes.
            trigger.current?.focus()
            setOpen(false)
            setChanged(false)
            setChanging(true)
          }}
        >
          Change password
        </Button>
      </div>
      {changing && <ChangePassword onClose={() => setChanging(false)} onChanged={() => setChanged(true)} />}
      {changed && (
        <div
          role="status"
          className="fixed bottom-4 left-1/2 z-30 flex w-max max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-3 rounded-xl border-l-4 border-band-green bg-midnight px-4 py-2 text-sm text-cream shadow-lg"
        >
          Password changed.
          <button type="button" onClick={() => setChanged(false)} className="rounded text-mist underline hover:text-cream focus-ring-dark">
            Dismiss
          </button>
        </div>
      )}
    </div>
  )
}

export function Header({ children, onNotifications }: { children?: ReactNode; onNotifications: () => void }) {
  const { user, scoresFor, signOut } = useStore()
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
            <Bell onClick={onNotifications} />
            <UserMenu />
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
                <p className="text-xs text-mist">SAR / NBA file tracking</p>
              </div>
            </div>

            <Bell onClick={onNotifications} onDark />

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
