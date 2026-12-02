import { useCallback, useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent } from 'react'
import { roundScore, type Scores } from '../lib/scoring'
import type { DeptFile } from '../types'
import { bandChip } from './ui'

/** Pointer hover waits this long before the panel opens, so passing over a box does not flash it. */
const HOVER_DELAY = 150

/**
 * Open state for the files panel under a domain box. It opens after a short hover, on keyboard
 * focus inside the box, or with the touch toggle; it closes when the pointer or focus leaves,
 * on Escape and on a click outside. After Escape it stays shut until the pointer or focus
 * leaves and comes back.
 */
export function usePeek() {
  const ref = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const dismissed = useRef(false)

  const shut = useCallback(() => {
    clearTimeout(timer.current)
    setOpen(false)
  }, [])

  useEffect(() => () => clearTimeout(timer.current), [])

  useEffect(() => {
    if (!open) return
    const onDown = (e: globalThis.PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) shut()
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [open, shut])

  const handlers = {
    onPointerEnter(e: PointerEvent<HTMLDivElement>) {
      if (e.pointerType === 'touch' || dismissed.current) return
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setOpen(true), HOVER_DELAY)
    },
    onPointerLeave(e: PointerEvent<HTMLDivElement>) {
      if (e.pointerType === 'touch') return
      dismissed.current = false
      shut()
    },
    // Keyboard focus only: a mouse click on the box must not pin the panel open.
    onFocus(e: FocusEvent<HTMLDivElement>) {
      if (dismissed.current || !e.target.matches(':focus-visible')) return
      clearTimeout(timer.current)
      setOpen(true)
    },
    onBlur(e: FocusEvent<HTMLDivElement>) {
      if (ref.current?.contains(e.relatedTarget as Node | null)) return
      dismissed.current = false
      shut()
    },
    onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
      if (e.key !== 'Escape' || !open) return
      e.stopPropagation()
      dismissed.current = true
      // Focus would be lost with the panel: hand it back to the box's main button.
      if (ref.current?.querySelector('[data-peek-panel]')?.contains(document.activeElement)) {
        ref.current.querySelector<HTMLButtonElement>('button')?.focus()
      }
      shut()
    },
  }

  return {
    ref,
    open,
    handlers,
    /** Closes and stays closed until the pointer or focus leaves the box. */
    dismiss: () => {
      dismissed.current = true
      shut()
    },
    toggle: () => {
      dismissed.current = false
      clearTimeout(timer.current)
      setOpen((o) => !o)
    },
  }
}

function percentWords(score: number | null): string {
  const r = roundScore(score)
  return r === null ? 'no data' : `${r} percent`
}

/**
 * The panel attached under a domain box: one chip per file (sub-parts included), coloured by
 * band, always labelled with the code. It overlays what is below, so nothing moves.
 */
export function FileChipsPanel({
  id,
  label,
  files,
  scores,
  active,
  onPick,
}: {
  id: string
  label: string
  files: DeptFile[]
  scores: Scores
  active: boolean
  onPick: (fileId: string) => void
}) {
  return (
    <div
      id={id}
      data-peek-panel
      role="group"
      aria-label={label}
      className={`absolute inset-x-0 top-full z-10 animate-panel-open rounded-b-2xl border border-t-0 bg-white shadow-md motion-reduce:animate-none ${
        active ? 'border-coral-ink' : 'border-sand-strong'
      }`}
    >
      <ul className="flex max-h-[40vh] flex-wrap content-start gap-1.5 overflow-y-auto p-3">
        {files.map((f) => {
          const score = scores.file.get(f.id) ?? null
          return (
            <li key={f.id}>
              <button
                type="button"
                onClick={() => onPick(f.id)}
                aria-label={`${f.code} ${f.title}, ${percentWords(score)}`}
                className={`rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums hover:ring-2 hover:ring-midnight focus-ring-light ${bandChip(score)}`}
              >
                {f.code}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
