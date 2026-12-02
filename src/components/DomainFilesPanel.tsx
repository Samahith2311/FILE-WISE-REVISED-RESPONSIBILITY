import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent, type RefObject } from 'react'
import { roundScore, type Scores } from '../lib/scoring'
import type { DeptFile } from '../types'
import { BandLabel, bandChip, Pct, ProgressBar } from './ui'

/** Pointer hover waits this long before the panel opens, so passing over a box does not flash it. */
const HOVER_DELAY = 150
/** After the pointer leaves the enlarged box, it waits this long before closing. */
const CLOSE_DELAY = 120

/**
 * Open state for the enlarged domain box with its file chips. It opens after a short hover, on keyboard
 * focus inside the box, or with the touch toggle; it closes shortly after the pointer leaves, when focus leaves,
 * on Escape and on a click outside. After Escape it stays shut until the pointer or focus
 * leaves and comes back. Without `hover` (touch and narrow screens) only the toggle opens it.
 */
export function usePeek(hover: boolean) {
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
      if (!hover || e.pointerType === 'touch') return
      // Entering again ends a dismissal. Leave alone is not enough: when a chip click removes
      // the panel under the pointer, the browser may never send this box its pointerleave.
      dismissed.current = false
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setOpen(true), HOVER_DELAY)
    },
    onPointerLeave(e: PointerEvent<HTMLDivElement>) {
      if (!hover || e.pointerType === 'touch') return
      dismissed.current = false
      // Keyboard focus inside keeps it open (focus-within); blur closes it then.
      clearTimeout(timer.current)
      if (ref.current?.querySelector(':focus-visible')) return
      // A short grace period: crossing the card's edge and coming straight back does not close it.
      timer.current = setTimeout(() => setOpen(false), CLOSE_DELAY)
    },
    // Keyboard focus only: a mouse click on the box must not pin the panel open.
    onFocus(e: FocusEvent<HTMLDivElement>) {
      if (!hover || dismissed.current || !e.target.matches(':focus-visible')) return
      clearTimeout(timer.current)
      setOpen(true)
    },
    onBlur(e: FocusEvent<HTMLDivElement>) {
      if (ref.current?.contains(e.relatedTarget as Node | null)) return
      dismissed.current = false
      // The pointer still on the enlarged box keeps it open; leaving closes it then.
      if (hover && ref.current?.matches(':hover')) return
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

/**
 * True where the domain box grows over the grid on hover: a pointer that hovers and a screen at
 * least 640px wide. Elsewhere the "Files" toggle opens the chips inside the box, in the page flow.
 */
export function useHoverLayout(): boolean {
  const query = '(hover: hover) and (min-width: 640px)'
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const onChange = () => setMatches(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return matches
}

function percentWords(score: number | null): string {
  const r = roundScore(score)
  return r === null ? 'no data' : `${r} percent`
}


/** How far the enlarged card rises above the box's top edge, in px. */
const LIFT = 12
/** The enlarged card's width as a share of the box's own width. */
const GROW = 1.4
const DURATION = 200
const EASE = 'cubic-bezier(0.2, 0, 0, 1)'

interface Rect {
  left: number
  top: number
  width: number
  height: number
}

const px = (r: Rect) => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` })

/**
 * Where the enlarged card sits, relative to the box's place in the grid: wider, raised a little,
 * centred, but never past the grid's edges. The first box grows to the right, the last to the left.
 */
function targetOf(wrap: HTMLElement): Pick<Rect, 'left' | 'top' | 'width'> {
  const own = wrap.getBoundingClientRect()
  const grid = (wrap.parentElement ?? wrap).getBoundingClientRect()
  const width = Math.min(Math.round(own.width * GROW), Math.floor(grid.width))
  const centred = Math.round((own.width - width) / 2)
  const left = Math.max(grid.left - own.left, Math.min(centred, grid.right - own.left - width))
  return { left: Math.round(left), top: -LIFT, width }
}

/**
 * Lifts a domain box out of the grid while it is open: its place keeps the box's height, and
 * the same card grows over it to the enlarged size, then shrinks back before it drops into the
 * grid again. Real left, top, width and height are animated (never a scale), so text stays sharp.
 * Returns the height the box's place keeps, or null while the card is in the grid.
 */
export function useLift(
  open: boolean,
  wrap: RefObject<HTMLDivElement | null>,
  card: RefObject<HTMLDivElement | null>,
  scroller: RefObject<HTMLElement | null>,
): number | null {
  const [footprint, setFootprint] = useState<number | null>(null)
  const lifted = footprint !== null

  // Measure the box while it is still in the grid, then lift it, all before paint.
  useLayoutEffect(() => {
    if (open && !lifted && wrap.current) setFootprint(wrap.current.offsetHeight)
  }, [open, lifted, wrap])

  useLayoutEffect(() => {
    const el = card.current
    const w = wrap.current
    if (!el || !w) return
    if (!lifted) {
      el.getAnimations().forEach((a) => a.cancel())
      el.style.removeProperty('left')
      el.style.removeProperty('top')
      el.style.removeProperty('width')
      el.style.removeProperty('height')
      return
    }
    const home: Rect = { left: 0, top: 0, width: w.offsetWidth, height: footprint }
    // Start from where the card is now: its place in the grid, or mid-way through the last animation.
    let from = home
    if (el.style.width) {
      const cs = getComputedStyle(el)
      from = { left: parseFloat(cs.left), top: parseFloat(cs.top), width: parseFloat(cs.width), height: parseFloat(cs.height) }
    }
    el.getAnimations().forEach((a) => a.cancel())
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    if (open) {
      const t = targetOf(w)
      Object.assign(el.style, { left: `${t.left}px`, top: `${t.top}px`, width: `${t.width}px` })
      el.style.removeProperty('height')
      if (reduce) return
      const to = { ...t, height: el.offsetHeight }
      // The list would show a scrollbar while the card is still short.
      const list = scroller.current
      if (list) list.style.overflowY = 'hidden'
      el.animate([px(from), px(to)], { duration: DURATION, easing: EASE }).onfinish = () => {
        if (list) list.style.removeProperty('overflow-y')
      }
    } else {
      if (reduce) {
        setFootprint(null)
        return
      }
      el.animate([px(from), px(home)], { duration: DURATION, easing: EASE, fill: 'forwards' }).onfinish = () =>
        setFootprint(null)
    }
  }, [open, lifted, footprint, wrap, card, scroller])

  return footprint
}

/** Where the preview card sits inside the domain card: under the chip, or over it near the viewport's foot. */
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
 * The file chips that take the place of the dots in an open domain card: one per file (sub-parts
 * included), coloured by band, always labelled with the code. Hovering or focusing a chip shows a
 * preview card, placed in the domain card (`card`) outside the scrolling list, so the list's
 * overflow never clips it.
 */
export function FileChips({
  id,
  label,
  files,
  scores,
  card,
  listRef,
  hint,
  onPick,
}: {
  id: string
  label: string
  files: DeptFile[]
  scores: Scores
  card: RefObject<HTMLDivElement | null>
  listRef: RefObject<HTMLUListElement | null>
  /** The muted line under the chips. */
  hint: string
  onPick: (file: DeptFile) => void
}) {
  const [preview, setPreview] = useState<Preview | null>(null)
  const previewId = `${id}-preview`

  function show(file: DeptFile, chip: HTMLElement) {
    const box = card.current?.getBoundingClientRect()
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
    <>
      <div id={id} data-peek-panel role="group" aria-label={label} className="-mx-1 mt-2 flex min-h-0 animate-chips-in flex-col motion-reduce:animate-none">
        <ul ref={listRef} onScroll={hide} className="flex min-h-0 flex-wrap content-start gap-1.5 overflow-y-auto p-1">
          {files.map((f) => {
            const score = scores.file.get(f.id) ?? null
            return (
              <li key={f.id}>
                <button
                  type="button"
                  onClick={(e) => {
                    // The card's own click opens the domain; a chip goes further, to its file.
                    e.stopPropagation()
                    onPick(f)
                  }}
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
        <p className="mt-1 shrink-0 px-1 text-[11px] text-slate-ink">{hint}</p>
      </div>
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
    </>
  )
}
