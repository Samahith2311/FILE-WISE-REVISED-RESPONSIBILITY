import { useCallback, useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent } from 'react'
import { roundScore, type Scores } from '../lib/scoring'
import type { DeptFile } from '../types'
import { BandLabel, bandChip, Pct, ProgressBar } from './ui'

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
    // Escape also closes a panel opened by hover while focus is elsewhere on the page. When
    // focus is inside the box, onKeyDown below handles it first and stops it here.
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return
      dismissed.current = true
      shut()
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, shut])

  const handlers = {
    onPointerEnter(e: PointerEvent<HTMLDivElement>) {
      if (e.pointerType === 'touch') return
      // Entering again ends a dismissal. Leave alone is not enough: when a chip click removes
      // the panel under the pointer, the browser may never send this box its pointerleave.
      dismissed.current = false
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setOpen(true), HOVER_DELAY)
    },
    onPointerLeave(e: PointerEvent<HTMLDivElement>) {
      if (e.pointerType === 'touch') return
      dismissed.current = false
      // Keyboard focus inside keeps it open (focus-within); blur closes it then.
      if (ref.current?.querySelector(':focus-visible')) {
        clearTimeout(timer.current)
        return
      }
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

/** Where the preview card sits inside the panel: under the chip, or over it near the viewport's foot. */
interface Preview {
  file: DeptFile
  left: number
  width: number
  top?: number
  bottom?: number
}

/** Room the preview needs below a chip; with less, it opens above. */
const PREVIEW_ROOM = 170

/**
 * The panel attached under a domain box: one chip per file (sub-parts included), coloured by
 * band, always labelled with the code. It overlays what is below, so nothing moves. Hovering
 * or focusing a chip shows a preview card; the card sits outside the scrolling list, so the
 * list's overflow never clips it.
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
  onPick: (file: DeptFile) => void
}) {
  const outer = useRef<HTMLDivElement>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const previewId = `${id}-preview`

  function show(file: DeptFile, chip: HTMLElement) {
    const box = outer.current?.getBoundingClientRect()
    if (!box) return
    const r = chip.getBoundingClientRect()
    const width = Math.min(256, box.width - 16)
    const left = Math.max(8, Math.min(r.left - box.left, box.width - width - 8))
    setPreview(
      window.innerHeight - r.bottom >= PREVIEW_ROOM
        ? { file, left, width, top: r.bottom - box.top + 6 }
        : { file, left, width, bottom: box.bottom - r.top + 6 },
    )
  }
  const hide = () => setPreview(null)
  const previewScore = preview ? (scores.file.get(preview.file.id) ?? null) : null

  return (
    <div
      ref={outer}
      id={id}
      data-peek-panel
      role="group"
      aria-label={label}
      className={`absolute inset-x-0 top-full z-10 animate-panel-open rounded-b-2xl border border-t-0 bg-white shadow-md motion-reduce:animate-none ${
        active ? 'border-coral-ink' : 'border-sand-strong'
      }`}
    >
      <ul onScroll={hide} className="flex max-h-[40vh] flex-wrap content-start gap-1.5 overflow-y-auto p-3">
        {files.map((f) => {
          const score = scores.file.get(f.id) ?? null
          return (
            <li key={f.id}>
              <button
                type="button"
                onClick={() => onPick(f)}
                onPointerEnter={(e) => show(f, e.currentTarget)}
                onPointerLeave={hide}
                onFocus={(e) => show(f, e.currentTarget)}
                onBlur={hide}
                aria-label={`${f.code} ${f.title}, ${percentWords(score)}`}
                aria-describedby={preview?.file.id === f.id ? previewId : undefined}
                className={`rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums hover:ring-2 hover:ring-midnight focus-ring-light ${bandChip(score)}`}
              >
                {f.code}
              </button>
            </li>
          )
        })}
      </ul>
      {preview && (
        <div
          id={previewId}
          role="tooltip"
          style={{ left: preview.left, width: preview.width, top: preview.top, bottom: preview.bottom }}
          className="pointer-events-none absolute z-10 rounded-xl border border-sand-strong bg-white p-3 text-left shadow-lg"
        >
          <p className="text-sm font-semibold leading-snug text-midnight">
            {preview.file.code} <span className="font-normal">{preview.file.title}</span>
          </p>
          {preview.file.description && <p className="mt-0.5 line-clamp-2 text-xs text-slate-ink">{preview.file.description}</p>}
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-[11px] text-slate-ink">All years</span>
            <Pct score={previewScore} className="text-sm" />
          </div>
          <ProgressBar score={previewScore} />
          <BandLabel score={previewScore} />
        </div>
      )}
    </div>
  )
}
