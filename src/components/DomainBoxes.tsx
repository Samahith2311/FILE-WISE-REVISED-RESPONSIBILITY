import { useEffect, useRef, useState } from 'react'
import { hasPerson, searchFaculty } from '../lib/faculty'
import { filterFiles, maintainedBy } from '../lib/search'
import { ATTENTION_THRESHOLD, roundScore, type Scores } from '../lib/scoring'
import { useStore } from '../store'
import type { DeptFile, Domain, DomainId, Faculty } from '../types'
import { FacultyFilter } from './FacultyFilter'
import { FileChips, useHoverLayout, useLift, usePeek } from './DomainFilesPanel'
import { FileList, searchMatches, type FileFocus } from './FileList'
import { AddFileForm, AddYearDialog, DeleteDialog, DeleteFilesDialog, DeleteYearDialog, Lazy, SettingsMenu } from './lazy'
import { Badge, BandLabel, bandBg, Collapse, inputClass, Pct, pctText, ProgressBar } from './ui'

/**
 * `initialFile` opens its domain and tile when the view is entered from a link elsewhere.
 * `onOpenPerson` opens a faculty member (by id) picked from the search's People results.
 */
export function DomainBoxes({ initialFile, onOpenPerson }: { initialFile?: DeptFile | null; onOpenPerson: (facultyId: string) => void }) {
  const { state, scoresFor, filesIn, isAdmin } = useStore()
  const scores = scoresFor('all')
  const [adding, setAdding] = useState(false)
  const [openDomain, setOpenDomain] = useState<DomainId | null>(initialFile?.domain ?? null)
  const [query, setQuery] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  const searching = query.trim() !== ''
  // The teacher picked in "Search faculty" (a faculty id): only the files they maintain show.
  const [personId, setPersonId] = useState<string | null>(null)
  const [focus, setFocus] = useState<FileFocus | null>(initialFile ? { id: initialFile.id, n: 1 } : null)
  // Global Edit mode: open files become editable in place. Admin only; viewers never see Settings.
  const [editMode, setEditMode] = useState(false)
  const canEdit = isAdmin && editMode
  const [addingYear, setAddingYear] = useState(false)
  // Settings > Delete: the chooser, then the dialog picked in it.
  const [deleting, setDeleting] = useState<'choose' | 'files' | 'year' | null>(null)
  // A short result line after a delete, cleared after a few seconds.
  const [notice, setNotice] = useState<string | null>(null)
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 5000)
    return () => clearTimeout(timer)
  }, [notice])
  // Keep the last domain rendered while the panel animates closed.
  const lastDomain = useRef<DomainId | null>(null)
  if (openDomain) lastDomain.current = openDomain
  const shown = openDomain ?? lastDomain.current
  if (!state || !scores) return null
  // Looked up by id, so a rename shows at once; someone removed from the list drops the filter.
  const person = (personId && state.faculty.find((p) => p.id === personId)) || null
  // Either filter on: the results list replaces the domain panel.
  const filtering = searching || person !== null

  const pickPerson = (picked: Faculty | null) => {
    setPersonId(picked?.id ?? null)
    setFocus(null)
  }

  // A new query forgets the linked file, so its tile does not jump into view among the results.
  const search = (value: string) => {
    setQuery(value)
    setFocus(null)
  }

  // During a search a box leaves it and shows its domain, even if that domain was already open.
  // With a teacher picked, a box narrows their files to its domain instead (a second click
  // widens them again), and the file search stays: every filter applies together.
  const toggle = (id: DomainId) => {
    if (person) {
      setOpenDomain((cur) => (cur === id ? null : id))
      setFocus(null)
      return
    }
    setOpenDomain((cur) => (cur === id && !searching ? null : id))
    search('')
  }

  /**
   * A chip in a domain box's files panel: opens the domain (without closing it if it is open)
   * and asks that file's tile to open, scroll into view and take focus. The search is cleared
   * when its results do not hold the file.
   */
  const openFile = (domain: DomainId, file: DeptFile) => {
    setOpenDomain(domain)
    if (searching && !searchMatches(file, query)) setQuery('')
    setFocus((f) => ({ id: file.id, n: (f?.n ?? 0) + 1 }))
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-sand bg-white px-4 py-3">
        <div className="relative min-w-0 flex-1 basis-60 sm:max-w-md">
          <input
            ref={searchRef}
            type="search"
            className={`${inputClass} pr-9 [&::-webkit-search-cancel-button]:appearance-none`}
            placeholder="Search files by code, title or person, and people by name"
            aria-label="Search files and people"
            value={query}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return
              e.preventDefault()
              search('')
            }}
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                search('')
                searchRef.current?.focus()
              }}
              aria-label="Clear search"
              className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-lg text-slate-ink hover:text-midnight focus-ring-inset"
            >
              <span aria-hidden="true" className="text-lg leading-none">
                &times;
              </span>
            </button>
          )}
        </div>
        <FacultyFilter picked={person} onPick={pickPerson} />
        {isAdmin && (
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <p role="status" className="text-sm font-semibold text-midnight empty:hidden">
              {notice}
            </p>
            {canEdit && <Badge tone="dark">Edit on</Badge>}
            <Lazy>
              <SettingsMenu
                items={[
                  { label: 'Edit', checked: editMode, onSelect: () => setEditMode((on) => !on) },
                  { label: 'Add year', onSelect: () => setAddingYear(true) },
                  { label: 'Add file', onSelect: () => setAdding(true) },
                  { label: 'Delete', onSelect: () => setDeleting('choose') },
                ]}
              />
              {addingYear && <AddYearDialog onDone={() => setAddingYear(false)} />}
              {deleting === 'choose' && <DeleteDialog onPick={(choice) => setDeleting(choice ?? null)} />}
              {deleting === 'files' && (
                <DeleteFilesDialog
                  onDone={(n) => {
                    setDeleting(null)
                    if (n !== undefined) setNotice(`Deleted ${n} ${n === 1 ? 'file' : 'files'}`)
                  }}
                />
              )}
              {deleting === 'year' && (
                <DeleteYearDialog
                  onDone={(done) => {
                    setDeleting(null)
                    if (done) setNotice(`Deleted year ${done.year} from ${done.files} ${done.files === 1 ? 'file' : 'files'}`)
                  }}
                />
              )}
            </Lazy>
          </div>
        )}
        {person && <FacultyChip person={person} files={maintainedBy(state.files, person.name).length} onRemove={() => pickPerson(null)} />}
      </div>

      {isAdmin && adding && (
        <Lazy>
          <AddFileForm
            initialDomain={openDomain ?? 'D'}
            onDone={(created) => {
              setAdding(false)
              // Show the new file in its domain.
              if (created) openFile(created.domain, created)
            }}
          />
        </Lazy>
      )}

      {/* A box opened in place by its Files toggle grows alone; its neighbours keep their height. */}
      <div className="grid gap-3 sm:grid-cols-3 has-[[data-inline-open]]:items-start">
        {state.domains.map((d) => (
          <DomainCard
            key={d.id}
            domain={d}
            files={person ? filterFiles(filesIn.get(d.id) ?? [], { person }) : (filesIn.get(d.id) ?? [])}
            scores={scores}
            active={person ? openDomain === d.id : !searching && openDomain === d.id}
            onToggle={() => toggle(d.id)}
            onOpenFile={(file) => openFile(d.id, file)}
          />
        ))}
      </div>

      {filtering && (
        <SearchResults
          query={query}
          person={person}
          domain={person ? openDomain : null}
          focus={focus}
          canEdit={canEdit}
          onOpenPerson={onOpenPerson}
        />
      )}

      {/* Hidden, not removed, while filtering: open tiles and unsaved edits are still there afterwards. */}
      <div hidden={filtering}>
      <Collapse open={openDomain !== null}>
        {shown && (
          <section id="domain-panel" className="overflow-hidden rounded-2xl border border-sand bg-white">
            <div className="border-b border-sand px-4 py-3">
              <h2 className="font-semibold text-midnight">
                {state.domains.find((d) => d.id === shown)?.name} files
              </h2>
            </div>
            <FileList files={filesIn.get(shown) ?? []} focus={searching ? null : focus} canEdit={canEdit} />
          </section>
        )}
      </Collapse>
      </div>
    </div>
  )
}

/** "2 people and 5 files match", "1 file matches", or the empty-state line. */
function resultSummary(people: number, files: number, query: string): string {
  if (people === 0 && files === 0) return `No files or people match "${query.trim()}".`
  const parts = [
    people ? `${people} ${people === 1 ? 'person' : 'people'}` : '',
    files ? `${files} ${files === 1 ? 'file' : 'files'}` : '',
  ].filter(Boolean)
  return `${parts.join(' and ')} ${people + files === 1 ? 'matches' : 'match'}`
}

/**
 * With a teacher picked: "3 files assigned to Akshatha M", "2 of 7 files assigned to Akshatha M
 * match", or the empty state, which says why nothing shows.
 */
function facultySummary(person: Faculty, shown: number, total: number, query: string, domainName: string | null): string {
  const q = query.trim()
  const where = `${q ? ` match "${q}"` : ''}${domainName ? ` in ${domainName} files` : ''}`
  if (total === 0) return `No files assigned to ${person.name}.`
  if (shown === 0) return `No files assigned to ${person.name}${where}.`
  const of = shown === total ? `${total}` : `${shown} of ${total}`
  return `${of} ${total === 1 ? 'file' : 'files'} assigned to ${person.name}${where}`
}

/** The removable "Faculty: name" chip under the toolbar, with how many files the teacher maintains. */
function FacultyChip({ person, files, onRemove }: { person: Faculty; files: number; onRemove: () => void }) {
  return (
    <div className="flex basis-full flex-wrap items-center gap-2">
      <span className="inline-flex min-h-9 max-w-full items-center gap-1 rounded-full border border-midnight bg-cream pl-3 text-sm text-midnight">
        <span className="min-w-0 truncate">
          Faculty: <span className="font-semibold">{person.name}</span>
        </span>
        {!person.active && <Badge tone="outline">Inactive</Badge>}
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove faculty filter ${person.name}`}
          title="Show all files"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-ink hover:text-midnight focus-ring-inset"
        >
          <span aria-hidden="true" className="text-lg leading-none">
            &times;
          </span>
        </button>
      </span>
      <span className="text-xs text-slate-ink">
        {files === 0 ? 'No files' : `${files} ${files === 1 ? 'file' : 'files'}`}
      </span>
    </div>
  )
}

/**
 * Faculty whose name or designation matches, best first, under People; then every file in D, A and P that
 * matches, as the usual tiles. A files held in D13 are results of their own. With a teacher picked in
 * "Search faculty", only files they maintain show, narrowed to `domain` when a box was clicked.
 */
function SearchResults({
  query,
  person,
  domain,
  focus,
  canEdit,
  onOpenPerson,
}: {
  query: string
  person: Faculty | null
  domain: DomainId | null
  focus: FileFocus | null
  canEdit: boolean
  onOpenPerson: (facultyId: string) => void
}) {
  const { state } = useStore()
  const matches = filterFiles(state?.files ?? [], { query, person, domain })
  const people = query.trim() ? searchFaculty(state?.faculty ?? [], query) : []
  const total = person ? maintainedBy(state?.files ?? [], person.name).length : 0
  const domainName = domain ? (state?.domains.find((d) => d.id === domain)?.name ?? domain) : null
  const countWord = person && !query.trim() ? (n: number) => (n === 1 ? 'file' : 'files') : (n: number) => (n === 1 ? 'match' : 'matches')
  return (
    <section aria-label={person ? `Files assigned to ${person.name}` : 'Search results'} className="overflow-hidden rounded-2xl border border-sand bg-white">
      <p role="status" className="border-b border-sand px-4 py-3 text-sm font-semibold text-midnight">
        {person ? facultySummary(person, matches.length, total, query, domainName) : resultSummary(people.length, matches.length, query)}
      </p>
      {people.length > 0 && (
        <div>
          <h3 className="flex items-baseline justify-between gap-2 px-4 py-2 text-sm font-semibold text-midnight">
            People
            <span className="text-xs font-normal text-slate-ink">
              {people.length} {people.length === 1 ? 'match' : 'matches'}
            </span>
          </h3>
          <ul className="divide-y divide-sand border-t border-sand">
            {people.map((person) => {
              const maintains = state?.files.filter((f) => !f.container && hasPerson(f.maintainer, person.name)).length ?? 0
              return (
                <li key={person.id}>
                  <button
                    type="button"
                    onClick={() => onOpenPerson(person.id)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-cream focus-ring-inset"
                  >
                    <span className="min-w-0">
                      <span className="flex items-center gap-2 font-semibold text-midnight">
                        {person.name} {!person.active && <Badge tone="outline">Inactive</Badge>}
                      </span>
                      <span className="block text-xs text-slate-ink">{person.designation || 'No designation'}</span>
                    </span>
                    <span className="shrink-0 text-xs text-slate-ink">
                      {maintains === 0 ? 'No files yet' : `Maintains ${maintains} ${maintains === 1 ? 'file' : 'files'}`}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {state?.domains.map((d) => {
        const files = matches.filter((f) => f.domain === d.id)
        if (files.length === 0) return null
        return (
          <div key={d.id} className="border-t border-sand first-of-type:border-t-0">
            <h3 className="flex items-baseline justify-between gap-2 px-4 py-2 text-sm font-semibold text-midnight">
              {d.name} files
              <span className="text-xs font-normal text-slate-ink">
                {files.length} {countWord(files.length)}
              </span>
            </h3>
            <FileList files={files} focus={focus} canEdit={canEdit} />
          </div>
        )
      })}
    </section>
  )
}

/**
 * One domain at a glance: score, a dot per file coloured by band, and counts. A click
 * anywhere on the card opens the domain; the main button gives keyboard access. Hover,
 * keyboard focus or the touch "Files" toggle lifts the card out of the grid and grows it over
 * its place, with a chip per file where the dots were.
 */
function DomainCard({
  domain,
  files,
  scores,
  active,
  onToggle,
  onOpenFile,
}: {
  domain: Domain
  files: DeptFile[]
  scores: Scores
  active: boolean
  onToggle: () => void
  onOpenFile: (file: DeptFile) => void
}) {
  const score = scores.domain[domain.id]
  const scoreOf = (f: DeptFile) => scores.file.get(f.id) ?? null
  const rounded = files.map((f) => roundScore(scoreOf(f))).filter((r): r is number => r !== null)
  const complete = rounded.filter((r) => r === 100).length
  const inProgress = rounded.filter((r) => r > 0 && r < 100).length
  const notStarted = rounded.filter((r) => r === 0).length
  const attention = rounded.filter((r) => r < ATTENTION_THRESHOLD).length
  const hoverLayout = useHoverLayout()
  const peek = usePeek(hoverLayout)
  const card = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const footprint = useLift(peek.open && hoverLayout, peek.ref, card, list)
  const lifted = footprint !== null
  // While the card shrinks back after closing, it already shows the dots again.
  const showChips = peek.open && (lifted || !hoverLayout)
  const panelId = `domain-files-${domain.id}`

  return (
    <div
      ref={peek.ref}
      className="relative"
      style={lifted ? { height: footprint } : undefined}
      data-inline-open={showChips && !hoverLayout ? '' : undefined}
      {...peek.handlers}
    >
      <div
        ref={card}
        onClick={onToggle}
        className={`cursor-pointer rounded-2xl border bg-white p-4 transition motion-reduce:transition-none ${
          lifted ? 'absolute z-[12] flex max-h-[75vh] flex-col shadow-xl' : 'relative h-full'
        } ${active ? 'border-coral-ink ring-1 ring-coral-ink' : lifted ? 'border-sand-strong' : 'border-sand hover:border-sand-strong'}`}
      >
        <button
          type="button"
          aria-expanded={active}
          aria-controls="domain-panel"
          className="block w-full shrink-0 rounded-md text-left focus-ring-light"
        >
          <span className="flex items-start justify-between gap-3">
            <span className="flex min-w-0 items-center gap-3">
              <span className="text-4xl font-semibold leading-none text-coral-ink">{domain.id}</span>
              <span className="min-w-0">
                <span className="block min-w-0 overflow-hidden text-ellipsis whitespace-nowrap font-semibold leading-tight text-midnight" title={`${domain.name} files`}>
                  {domain.name} files
                </span>
                <span className="block overflow-hidden text-ellipsis whitespace-nowrap text-xs text-slate-ink">
                  {domain.range} &middot; {files.length} {files.length === 1 ? 'file' : 'files'}
                </span>
              </span>
            </span>
            <Pct score={score} className="text-3xl leading-none" />
          </span>
          <ProgressBar score={score} className="mt-3" />
          <span className="mt-1 flex items-baseline justify-between gap-2">
            <BandLabel score={score} className="whitespace-nowrap" />
            <span className="whitespace-nowrap text-xs text-slate-ink">All years</span>
          </span>
        </button>

        {showChips ? (
          <FileChips
            id={panelId}
            label={`${domain.name} files, ${files.length} ${files.length === 1 ? 'file' : 'files'}`}
            files={files}
            scores={scores}
            card={card}
            listRef={list}
            hint={hoverLayout ? 'Hover a file for details. Click to open.' : 'Tap a file to open.'}
            onPick={(file) => {
              peek.dismiss()
              onOpenFile(file)
            }}
          />
        ) : (
          <div className="mt-3 flex shrink-0 flex-wrap gap-1">
            {files.map((f) => {
              const label = `${f.code} · ${pctText(scoreOf(f))}`
              return <span key={f.id} role="img" aria-label={label} title={label} className={`h-2.5 w-2.5 rounded-sm ${bandBg(scoreOf(f))}`} />
            })}
          </div>
        )}

        <div className="mt-2 flex shrink-0 items-start justify-between gap-2">
          <p className="text-xs text-slate-ink">
            {complete} complete &middot; {inProgress} in progress &middot; {notStarted} not started
            {attention > 0 && <span className="font-semibold text-coral-ink"> &middot; {attention} need attention</span>}
          </p>
          {/* Touch and narrow screens: this toggle opens the same chips inside the box, in the page flow. */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              peek.toggle()
            }}
            aria-expanded={peek.open}
            aria-controls={panelId}
            className="hidden shrink-0 items-center rounded-full border border-midnight px-2.5 py-1 text-xs font-semibold text-midnight focus-ring-light max-sm:inline-flex [@media(hover:none)]:inline-flex"
          >
            Files
          </button>
        </div>
      </div>
    </div>
  )
}
