/**
 * The Files tab's "Search faculty" box: type part of a teacher's name or designation and pick
 * one to show only the files they maintain. Up and Down move, Enter picks, Escape closes the
 * list, and Escape in an empty box drops the pick. It reads only the teachers list already
 * loaded for the signed-in user and shows a name, designation and file count: never an email
 * or account detail.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { searchFaculty } from '../lib/faculty'
import { maintainedBy } from '../lib/search'
import { useStore } from '../store'
import type { Faculty } from '../types'
import { Badge, inputClass } from './ui'

export function FacultyFilter({ picked, onPick }: { picked: Faculty | null; onPick: (person: Faculty | null) => void }) {
  const { state } = useStore()
  const id = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)

  const people = state ? searchFaculty(state.faculty, query) : []
  const shown = open && query.trim() !== ''
  const current = people.length ? Math.min(active, people.length - 1) : -1
  const optionId = (i: number) => `${id}-option-${i}`
  const maintains = (person: Faculty) => (state ? maintainedBy(state.files, person.name).length : 0)

  // Keep the highlighted teacher in sight as the arrows move it.
  useEffect(() => {
    if (shown && current >= 0) document.getElementById(optionId(current))?.scrollIntoView({ block: 'nearest' })
  }, [shown, current, query])

  const pick = (person: Faculty) => {
    onPick(person)
    setQuery('')
    setOpen(false)
    setActive(0)
  }

  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!shown) {
        setOpen(true)
        return
      }
      if (!people.length) return
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActive((current + step + people.length) % people.length)
    } else if (e.key === 'Enter') {
      if (!shown) return
      e.preventDefault()
      const person = people[current]
      if (person) pick(person)
    } else if (e.key === 'Escape') {
      // One step back at a time: close the list, then empty the box, then drop the pick.
      if (shown) setOpen(false)
      else if (query) setQuery('')
      else if (picked) onPick(null)
      else return
      e.preventDefault()
    }
  }

  return (
    <div
      className="relative min-w-0 flex-1 basis-60 sm:max-w-xs"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false)
      }}
    >
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-expanded={shown}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={shown && current >= 0 ? optionId(current) : undefined}
        aria-label="Search faculty"
        placeholder="Search faculty"
        autoComplete="off"
        spellCheck={false}
        className={`${inputClass} ${query ? 'pr-9' : ''}`}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setOpen(true)
          setActive(0)
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
      />
      {query && (
        <button
          type="button"
          onClick={() => {
            setQuery('')
            inputRef.current?.focus()
          }}
          aria-label="Clear faculty search"
          className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-lg text-slate-ink hover:text-midnight focus-ring-inset"
        >
          <span aria-hidden="true" className="text-lg leading-none">
            &times;
          </span>
        </button>
      )}
      {shown && (
        <div className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-xl border border-sand-strong bg-white shadow-lg">
          <p role="status" className="border-b border-sand px-3 py-2 text-xs text-slate-ink">
            {people.length === 0
              ? `No teacher matches "${query.trim()}".`
              : `${people.length} ${people.length === 1 ? 'teacher' : 'teachers'}`}
          </p>
          <ul
            id={`${id}-list`}
            role="listbox"
            aria-label="Teachers"
            // Keep focus in the box while a teacher is clicked or tapped.
            onPointerDown={(e) => e.preventDefault()}
            className="max-h-[min(20rem,50vh)] overflow-y-auto empty:hidden"
          >
            {people.map((person, i) => {
              const n = maintains(person)
              return (
                <li
                  key={person.id}
                  id={optionId(i)}
                  role="option"
                  aria-selected={i === current}
                  onPointerMove={() => i !== current && setActive(i)}
                  onClick={() => pick(person)}
                  className={`flex min-h-11 cursor-pointer items-center justify-between gap-3 px-3 py-2 text-left ${i === current ? 'bg-cream-deep/70' : ''}`}
                >
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-x-2 text-sm font-semibold text-midnight">
                      {person.name} {!person.active && <Badge tone="outline">Inactive</Badge>}
                    </span>
                    <span className="block text-xs text-slate-ink">{person.designation || 'No designation'}</span>
                  </span>
                  <span className="shrink-0 text-xs text-slate-ink">{n === 0 ? 'No files' : `${n} ${n === 1 ? 'file' : 'files'}`}</span>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}
