/**
 * The search on every tab: a Search button in the view bar, Ctrl+K (Cmd+K on a Mac) or "/",
 * and a dialog that lists People first (the whole teachers list), then Files. Up and Down move,
 * Enter opens, Escape closes. It reads only what the signed-in user already has loaded, and
 * shows a person's name, designation and file count: never an email or account detail.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { hasPerson } from '../lib/faculty'
import { searchEverything } from '../lib/search'
import { useStore } from '../store'
import type { DeptFile, Faculty } from '../types'
import { Badge } from './ui'

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent)

/** True while focus is in a field, where "/" is typed rather than opening the search. */
function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

export function GlobalSearch({ onOpenPerson, onOpenFile }: { onOpenPerson: (facultyId: string) => void; onOpenFile: (file: DeptFile) => void }) {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return
      // Another dialog (a form, a confirmation) keeps the keyboard.
      if (document.querySelector('dialog[open]')) return
      const shortcut = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k'
      const slash = e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !typing(e.target)
      if (!shortcut && !slash) return
      e.preventDefault()
      setOpen(true)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-keyshortcuts={MAC ? 'Meta+K /' : 'Control+K /'}
        title={`Search teachers and files (${MAC ? '⌘K' : 'Ctrl+K'} or /)`}
        className="flex min-h-10 shrink-0 items-center gap-2 rounded-full border border-cream/30 px-3 text-sm text-mist-light transition-colors hover:bg-cream/8 hover:text-cream focus-ring-dark"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="6.5" />
          <path d="m16 16 4.5 4.5" />
        </svg>
        Search
        <kbd className="hidden rounded border border-cream/30 px-1.5 font-sans text-[11px] leading-5 md:inline">{MAC ? '⌘K' : 'Ctrl K'}</kbd>
      </button>
      {open && <SearchDialog onClose={() => setOpen(false)} onOpenPerson={onOpenPerson} onOpenFile={onOpenFile} />}
    </>
  )
}

type Option = { kind: 'person'; person: Faculty } | { kind: 'file'; file: DeptFile }

function SearchDialog({
  onClose,
  onOpenPerson,
  onOpenFile,
}: {
  onClose: () => void
  onOpenPerson: (facultyId: string) => void
  onOpenFile: (file: DeptFile) => void
}) {
  const { state } = useStore()
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)

  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal()
  }, [])

  const { people, files } = state ? searchEverything(state, query) : { people: [], files: [] }
  const options: Option[] = [...people.map((person) => ({ kind: 'person' as const, person })), ...files.map((file) => ({ kind: 'file' as const, file }))]
  const current = options.length ? Math.min(active, options.length - 1) : -1
  const optionId = (i: number) => `${id}-option-${i}`

  // Keep the highlighted result in sight as the arrows move it.
  useEffect(() => {
    if (current >= 0) document.getElementById(optionId(current))?.scrollIntoView({ block: 'nearest' })
  }, [current, query])

  const pick = (option: Option) => {
    ref.current?.close()
    if (option.kind === 'person') onOpenPerson(option.person.id)
    else onOpenFile(option.file)
  }

  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!options.length) return
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActive((current + step + options.length) % options.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const option = options[current]
      if (option) pick(option)
    }
  }

  const q = query.trim()
  const status = !state
    ? 'The lists are still loading.'
    : !q
      ? 'Type a teacher’s name or designation, or a file code or title.'
      : !options.length
        ? `No teacher or file matches "${q}".`
        : [
            people.length ? `${people.length} ${people.length === 1 ? 'person' : 'people'}` : '',
            files.length ? `${files.length} ${files.length === 1 ? 'file' : 'files'}` : '',
          ]
            .filter(Boolean)
            .join(' and ')

  const domainName = (file: DeptFile) => state?.domains.find((d) => d.id === file.domain)?.name ?? file.domain
  const maintains = (person: Faculty) => state?.files.filter((f) => !f.container && hasPerson(f.maintainer, person.name)).length ?? 0

  const row = (i: number) =>
    `flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-left ${i === current ? 'bg-cream-deep/70' : ''}`

  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-title`}
      onClose={onClose}
      // A click on the dimmed page around the box closes it.
      onClick={(e) => e.target === ref.current && ref.current?.close()}
      className="mx-auto mb-auto mt-[10vh] w-[min(40rem,calc(100vw-1rem))] overflow-hidden rounded-2xl border border-sand-strong bg-white p-0 text-midnight shadow-lg backdrop:bg-midnight/40 print:hidden"
    >
      <h2 id={`${id}-title`} className="sr-only">
        Search teachers and files
      </h2>
      <div className="flex items-center gap-2 border-b border-sand px-4">
        <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-slate-ink" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="6.5" />
          <path d="m16 16 4.5 4.5" />
        </svg>
        <input
          type="text"
          role="combobox"
          aria-expanded={options.length > 0}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={current >= 0 ? optionId(current) : undefined}
          aria-label="Search teachers and files"
          placeholder="Search teachers by name or designation, and files"
          autoComplete="off"
          spellCheck={false}
          className="min-w-0 flex-1 bg-transparent py-3.5 text-sm text-midnight outline-none placeholder:text-slate-ink"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setActive(0)
          }}
          onKeyDown={onKeyDown}
        />
        <kbd className="hidden shrink-0 rounded border border-sand-strong px-1.5 font-sans text-[11px] leading-5 text-slate-ink sm:inline">Esc</kbd>
      </div>

      <p role="status" className="px-4 py-2 text-xs text-slate-ink">
        {status}
      </p>

      <div id={`${id}-list`} role="listbox" aria-label="Search results" className="max-h-[60vh] overflow-y-auto empty:hidden">
        {people.length > 0 && (
          <ul role="group" aria-labelledby={`${id}-people`}>
            <li role="presentation" id={`${id}-people`} className="flex items-baseline justify-between gap-2 border-t border-sand px-4 py-2 text-sm font-semibold">
              People
              <span className="text-xs font-normal text-slate-ink">
                {people.length} {people.length === 1 ? 'match' : 'matches'}
              </span>
            </li>
            {people.map((person, i) => {
              const n = maintains(person)
              return (
                <li
                  key={person.id}
                  id={optionId(i)}
                  role="option"
                  aria-selected={i === current}
                  onPointerMove={() => i !== current && setActive(i)}
                  onClick={() => pick({ kind: 'person', person })}
                  className={row(i)}
                >
                  <span className="min-w-0">
                    <span className="flex items-center gap-2 font-semibold">
                      {person.name} {!person.active && <Badge tone="outline">Inactive</Badge>}
                    </span>
                    <span className="block text-xs text-slate-ink">{person.designation || 'No designation'}</span>
                  </span>
                  <span className="shrink-0 text-xs text-slate-ink">{n === 0 ? 'No files yet' : `Maintains ${n} ${n === 1 ? 'file' : 'files'}`}</span>
                </li>
              )
            })}
          </ul>
        )}
        {files.length > 0 && (
          <ul role="group" aria-labelledby={`${id}-files`}>
            <li role="presentation" id={`${id}-files`} className="flex items-baseline justify-between gap-2 border-t border-sand px-4 py-2 text-sm font-semibold">
              Files
              <span className="text-xs font-normal text-slate-ink">
                {files.length} {files.length === 1 ? 'match' : 'matches'}
              </span>
            </li>
            {files.map((file, j) => {
              const i = people.length + j
              return (
                <li
                  key={file.id}
                  id={optionId(i)}
                  role="option"
                  aria-selected={i === current}
                  onPointerMove={() => i !== current && setActive(i)}
                  onClick={() => pick({ kind: 'file', file })}
                  className={row(i)}
                >
                  <span className="flex min-w-0 items-baseline gap-3">
                    <span className="w-12 shrink-0 font-semibold">{file.code}</span>
                    <span className="truncate text-sm text-slate-ink" title={file.title}>
                      {file.title}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs text-slate-ink">{domainName(file)} files</span>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <p className="hidden gap-4 border-t border-sand bg-cream-light px-4 py-2 text-xs text-slate-ink sm:flex">
        <span>
          <kbd className="font-sans font-semibold">↑</kbd> <kbd className="font-sans font-semibold">↓</kbd> to move
        </span>
        <span>
          <kbd className="font-sans font-semibold">Enter</kbd> to open
        </span>
        <span>
          <kbd className="font-sans font-semibold">Esc</kbd> to close
        </span>
      </p>
    </dialog>
  )
}
