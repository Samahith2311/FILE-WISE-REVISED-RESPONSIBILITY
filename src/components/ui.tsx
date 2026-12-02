import { AnimatePresence, motion } from 'framer-motion'
import { useId, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { bandColor, bandFor, roundScore, type BandColor } from '../lib/scoring'
import type { Period, Semester } from '../types'

// Band colours: Excellence green, Compliant navy, Moderate gaps amber, Intensive intervention red, no data grey.
// The red is deliberately not the brand orange, so it never reads as decoration.
const BAR: Record<BandColor, string> = {
  green: 'bg-band-green',
  blue: 'bg-navy',
  amber: 'bg-amber',
  red: 'bg-band-red',
  grey: 'bg-stone-300',
}

const TEXT: Record<BandColor, string> = {
  green: 'text-band-green-ink',
  blue: 'text-navy',
  amber: 'text-band-amber-ink',
  red: 'text-band-red',
  grey: 'text-stone-600',
}

/** Background class for a score's band, for dots and other small marks. */
export function bandBg(score: number | null): string {
  return BAR[bandColor(score)]
}

export function pctText(score: number | null): string {
  const r = roundScore(score)
  return r === null ? '--' : `${r}%`
}

export function ProgressBar({ score, className = '' }: { score: number | null; className?: string }) {
  const width = score === null ? 0 : Math.max(0, Math.min(100, score))
  return (
    <div
      className={`h-1.5 w-full overflow-hidden rounded-full bg-stone-200 ${className}`}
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
    neutral: 'bg-stone-100 text-stone-700',
    dark: 'bg-navy text-white',
    outline: 'border border-navy/40 text-navy',
  }
  return <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-medium ${tones[tone]}`}>{children}</span>
}

/** Smooth height open/close. */
export function Collapse({ open, children, onExitComplete }: { open: boolean; children: ReactNode; onExitComplete?: () => void }) {
  return (
    <AnimatePresence initial={false} onExitComplete={onExitComplete}>
      {open && (
        <motion.div
          key="collapse"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.24, ease: [0.2, 0, 0, 1] }}
          style={{ overflow: 'hidden' }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  )
}

export function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={`h-4 w-4 shrink-0 text-navy/70 transition-transform duration-200 ${open ? 'rotate-90' : ''}`}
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
}: {
  years: string[]
  value: Period | 'all'
  currentSem: Semester
  onChange: (p: Period | 'all') => void
}) {
  const id = useId()
  return (
    <div className="flex items-center gap-1.5 print:hidden">
      <label className="sr-only" htmlFor={id}>
        Academic year
      </label>
      <select
        id={id}
        className="rounded-md border border-stone-300 bg-white px-1.5 py-1 text-xs text-navy-deep focus:border-navy focus:outline-none focus:ring-2 focus:ring-orange/50"
        value={value === 'all' ? 'all' : value.ay}
        onChange={(e) => {
          const ay = e.target.value
          onChange(ay === 'all' ? 'all' : { ay, sem: value === 'all' ? currentSem : value.sem })
        }}
      >
        <option value="all">All years</option>
        {[...years].sort().reverse().map((ay) => (
          <option key={ay} value={ay}>
            AY {ay}
          </option>
        ))}
      </select>
      {value !== 'all' && (
        <div className="inline-flex rounded-md border border-stone-300 bg-white p-0.5" role="group" aria-label="Semester">
          {SEMESTERS.map((sem) => (
            <button
              key={sem}
              type="button"
              aria-pressed={value.sem === sem}
              onClick={() => onChange({ ...value, sem })}
              className={`rounded px-2 py-0.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange ${
                value.sem === sem ? 'bg-navy font-semibold text-white' : 'text-stone-700 hover:bg-surface hover:text-navy'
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
  'w-full rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-navy-deep placeholder:text-stone-500 focus:border-navy focus:outline-none focus:ring-2 focus:ring-orange/50'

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
