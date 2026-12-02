import { useRef, useState } from 'react'
import { ATTENTION_THRESHOLD, roundScore, type Scores } from '../lib/scoring'
import { useStore } from '../store'
import type { DeptFile, Domain, DomainId } from '../types'
import { FileChips, useHoverLayout, useLift, usePeek } from './DomainFilesPanel'
import { FileList, matchesQuery, type FileFocus } from './FileList'
import { AddFileForm, AddYearDialog, Lazy, SettingsMenu } from './lazy'
import { Badge, BandLabel, bandBg, Collapse, inputClass, Pct, pctText, ProgressBar } from './ui'

/** `initialFile` opens its domain and tile when the view is entered from a link elsewhere. */
export function DomainBoxes({ initialFile }: { initialFile?: DeptFile | null }) {
  const { state, scoresFor, filesIn, isAdmin } = useStore()
  const scores = scoresFor('all')
  const [adding, setAdding] = useState(false)
  const [openDomain, setOpenDomain] = useState<DomainId | null>(initialFile?.domain ?? null)
  const [query, setQuery] = useState('')
  const [focus, setFocus] = useState<FileFocus | null>(initialFile ? { id: initialFile.id, n: 1 } : null)
  // Global Edit mode: open files become editable in place. Admin only; viewers never see Settings.
  const [editMode, setEditMode] = useState(false)
  const canEdit = isAdmin && editMode
  const [addingYear, setAddingYear] = useState(false)
  // Keep the last domain rendered while the panel animates closed.
  const lastDomain = useRef<DomainId | null>(null)
  if (openDomain) lastDomain.current = openDomain
  const shown = openDomain ?? lastDomain.current
  if (!state || !scores) return null

  const toggle = (id: DomainId) => {
    setOpenDomain((cur) => (cur === id ? null : id))
    setQuery('')
    setAdding(false)
    setFocus(null)
  }

  /**
   * A chip in a domain box's files panel: opens the domain (without closing it if it is open)
   * and asks that file's tile to open, scroll into view and take focus. The search is cleared
   * when it would hide the file.
   */
  const openFile = (domain: DomainId, file: DeptFile) => {
    if (openDomain !== domain) {
      setOpenDomain(domain)
      setQuery('')
      setAdding(false)
    } else if (!matchesQuery(file, query)) {
      setQuery('')
    }
    setFocus((f) => ({ id: file.id, n: (f?.n ?? 0) + 1 }))
  }

  return (
    <div className="space-y-4">
      {/* A box opened in place by its Files toggle grows alone; its neighbours keep their height. */}
      <div className="grid gap-3 sm:grid-cols-3 has-[[data-inline-open]]:items-start">
        {state.domains.map((d) => (
          <DomainCard
            key={d.id}
            domain={d}
            files={filesIn.get(d.id) ?? []}
            scores={scores}
            active={openDomain === d.id}
            onToggle={() => toggle(d.id)}
            onOpenFile={(file) => openFile(d.id, file)}
          />
        ))}
      </div>

      <Collapse open={openDomain !== null}>
        {shown && (
          <section id="domain-panel" className="overflow-hidden rounded-2xl border border-sand bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sand px-4 py-3">
              <h2 className="font-semibold text-midnight">
                {state.domains.find((d) => d.id === shown)?.name} files
              </h2>
              <div className="flex w-full gap-2 sm:w-auto">
                <input
                  type="search"
                  className={`${inputClass} sm:w-72`}
                  placeholder="Search code, title or maintainer"
                  aria-label="Search files"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {isAdmin && (
                  <div className="flex shrink-0 items-center gap-2">
                    {canEdit && <Badge tone="dark">Edit on</Badge>}
                    <Lazy>
                      <SettingsMenu
                        items={[
                          { label: 'Edit', checked: editMode, onSelect: () => setEditMode((on) => !on) },
                          { label: 'Add year', onSelect: () => setAddingYear(true) },
                          { label: 'Add file', onSelect: () => setAdding(true) },
                        ]}
                      />
                      {addingYear && <AddYearDialog onDone={() => setAddingYear(false)} />}
                    </Lazy>
                  </div>
                )}
              </div>
            </div>
            {isAdmin && adding && (
              <Lazy>
                <AddFileForm key={shown} domain={shown} onDone={() => setAdding(false)} />
              </Lazy>
            )}
            <FileList files={filesIn.get(shown) ?? []} query={query} focus={focus} canEdit={canEdit} />
          </section>
        )}
      </Collapse>
    </div>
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
                  {domain.range} &middot; {files.length} files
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
            label={`${domain.name} files, ${files.length} files`}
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
