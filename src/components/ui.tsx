import { AnimatePresence, m } from 'framer-motion'
import { useId, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { bandColor, bandFor, roundScore, sortYears, type BandColor } from '../lib/scoring'
import type { Period, Semester } from '../types'

// Band colours: Excellence green, Compliant blue, Moderate gaps amber, Intensive intervention crimson, no data grey.
// The crimson is deliberately not the brand coral, so it never reads as a button or decoration.
// Every bar sits next to its % and band label, so colour is never the only signal.
const BAR: Record<BandColor, string> = {
  green: 'bg-band-green',
  blue: 'bg-band-blue',
  amber: 'bg-band-amber',
  red: 'bg-band-red',
  grey: 'bg-slate-ink/40',
}

const TEXT: Record<BandColor, string> = {
  green: 'text-band-green',
  blue: 'text-band-blue',
  amber: 'text-band-amber-ink',
  red: 'text-band-red',
  grey: 'text-slate-ink',
}

/** Background class for a score's band, for dots and other small marks. */
export function bandBg(score: number | null): string {
  return BAR[bandColor(score)]
}

// Filled chips that carry text: white on green, blue and crimson, midnight on amber (all above 6:1).
// No data uses cream-deep with midnight text and a sand-strong edge, since slate on cream-deep is under 4.5:1.
const CHIP: Record<BandColor, string> = {
  green: 'bg-band-green text-white',
  blue: 'bg-band-blue text-white',
  amber: 'bg-band-amber text-midnight',
  red: 'bg-band-red text-white',
  grey: 'bg-cream-deep text-midnight ring-1 ring-inset ring-sand-strong',
}

/** Fill and text classes for a chip that shows a label on a score's band colour. */
export function bandChip(score: number | null): string {
  return CHIP[bandColor(score)]
}

export function pctText(score: number | null): string {
  const r = roundScore(score)
  return r === null ? '--' : `${r}%`
}

export function ProgressBar({ score, className = '' }: { score: number | null; className?: string }) {
  const width = score === null ? 0 : Math.max(0, Math.min(100, score))
  return (
    <div
      className={`h-1.5 w-full overflow-hidden rounded-full bg-cream-deep ${className}`}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={roundScore(score) ?? undefined}
      aria-valuetext={score === null ? 'No data' : pctText(score)}
    >
      <div className={`h-full rounded-full transition-[width] duration-500 ${BAR[bandColor(score)]}`} style={{ width: `${width}%` }} />
    </div>
  )
}

export function BandLabel({ score, className = '' }: { score: number | null; className?: string }) {
  const band = bandFor(score)
  return <span className={`text-xs font-medium ${TEXT[bandColor(score)]} ${className}`}>{band?.label ?? 'No data'}</span>
}

export function Pct({ score, className = '' }: { score: number | null; className?: string }) {
  return <span className={`tabular-nums font-semibold ${TEXT[bandColor(score)]} ${className}`}>{pctText(score)}</span>
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'dark' | 'outline' }) {
  const tones = {
    neutral: 'bg-cream text-midnight',
    dark: 'bg-midnight text-cream',
    outline: 'border border-sand-strong text-midnight',
  }
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${tones[tone]}`}>{children}</span>
}

/** Smooth height open/close. */
export function Collapse({ open, children, onExitComplete }: { open: boolean; children: ReactNode; onExitComplete?: () => void }) {
  return (
    <AnimatePresence initial={false} onExitComplete={onExitComplete}>
      {open && (
        <m.div
          key="collapse"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.24, ease: [0.2, 0, 0, 1] }}
          style={{ overflow: 'hidden' }}
        >
          {children}
        </m.div>
      )}
    </AnimatePresence>
  )
}

export function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={`h-4 w-4 shrink-0 text-slate-ink transition-transform duration-200 ${open ? 'rotate-90' : ''}`}
      aria-hidden="true"
    >
      <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

const SEMESTERS: Semester[] = ['Odd', 'Even']

/**
 * Compact academic year and semester picker for one view. "All years" hides the semester
 * toggle; picking a year from it starts at `currentSem`.
 */
export function PeriodPicker({
  years,
  value,
  currentSem,
  onChange,
  allowAll = true,
}: {
  years: string[]
  value: Period | 'all'
  currentSem: Semester
  onChange: (p: Period | 'all') => void
  /** False where one year and semester is needed. */
  allowAll?: boolean
}) {
  const id = useId()
  return (
    <div className="flex items-center gap-1.5 print:hidden">
      <label className="sr-only" htmlFor={id}>
        Academic year
      </label>
      <select
        id={id}
        className="rounded-lg border border-sand-strong bg-cream-light px-1.5 py-1 text-xs text-midnight focus-ring-light"
        value={value === 'all' ? 'all' : value.ay}
        onChange={(e) => {
          const ay = e.target.value
          onChange(ay === 'all' ? 'all' : { ay, sem: value === 'all' ? currentSem : value.sem })
        }}
      >
        {allowAll && <option value="all">All years</option>}
        {sortYears(years, true).map((ay) => (
          <option key={ay} value={ay}>
            AY {ay}
          </option>
        ))}
      </select>
      {value !== 'all' && (
        <div className="inline-flex rounded-full border border-sand-strong bg-cream-light p-0.5" role="group" aria-label="Semester">
          {SEMESTERS.map((sem) => (
            <button
              key={sem}
              type="button"
              aria-pressed={value.sem === sem}
              onClick={() => onChange({ ...value, sem })}
              className={`rounded-full px-2.5 py-0.5 text-xs transition-colors focus-ring-light ${
                value.sem === sem ? 'bg-midnight font-semibold text-cream' : 'text-midnight hover:bg-cream-deep/60'
              }`}
            >
              {sem}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export const inputClass =
  'w-full rounded-lg border border-sand-strong bg-cream-light px-2.5 py-1.5 text-sm text-midnight placeholder:text-slate-ink focus-ring-light'

export function Button({
  children,
  variant = 'secondary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'onDark' }) {
  // Coral always carries midnight text (white on coral fails contrast).
  const variants = {
    primary: 'bg-coral text-midnight hover:bg-coral/85 disabled:bg-sand disabled:text-slate-ink focus-ring-light',
    secondary:
      'border border-midnight bg-transparent text-midnight hover:bg-cream-deep/60 disabled:border-sand-strong disabled:text-slate-ink disabled:hover:bg-transparent focus-ring-light',
    danger: 'border border-band-red bg-white text-band-red hover:bg-band-red/8 focus-ring-light',
    ghost: 'text-midnight hover:bg-cream-deep/60 disabled:text-slate-ink focus-ring-light',
    onDark: 'border border-cream/60 text-cream hover:bg-cream/10 focus-ring-dark',
  }
  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed ${variants[variant]} ${className}`}
      {...props}
    >
      {children}
    </button>
  )
}
