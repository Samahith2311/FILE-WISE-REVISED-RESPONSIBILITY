import { useRef, useState } from 'react'
import { ATTENTION_THRESHOLD, roundScore, sortFiles, type Scores } from '../lib/scoring'
import { useStore } from '../store'
import type { DeptFile, Domain, DomainId } from '../types'
import { AddFileForm } from './AdminForms'
import { FileList, type FileFocus } from './FileList'
import { BandLabel, bandBg, Button, Collapse, inputClass, Pct, pctText, ProgressBar } from './ui'

export function DomainBoxes() {
  const { state, scoresFor, isAdmin } = useStore()
  const scores = scoresFor('all')
  const [adding, setAdding] = useState(false)
  const [openDomain, setOpenDomain] = useState<DomainId | null>(null)
  const [query, setQuery] = useState('')
  const [focus, setFocus] = useState<FileFocus | null>(null)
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

  const openFile = (domain: DomainId, fileId: string) => {
    setOpenDomain(domain)
    setQuery('')
    setAdding(false)
    setFocus((f) => ({ id: fileId, n: (f?.n ?? 0) + 1 }))
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        {state.domains.map((d) => (
          <DomainCard
            key={d.id}
            domain={d}
            files={sortFiles(state.files.filter((f) => f.domain === d.id))}
            scores={scores}
            active={openDomain === d.id}
            onToggle={() => toggle(d.id)}
            onOpenFile={(fileId) => openFile(d.id, fileId)}
          />
        ))}
      </div>

      <Collapse open={openDomain !== null}>
        {shown && (
          <section id="domain-panel" className="overflow-hidden rounded-lg border border-t-4 border-stone-200 border-t-navy bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 px-4 py-3">
              <h2 className="font-bold text-navy">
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
                {isAdmin && !adding && <Button onClick={() => setAdding(true)}>Add file</Button>}
              </div>
            </div>
            {isAdmin && adding && <AddFileForm key={shown} domain={shown} onDone={() => setAdding(false)} />}
            <FileList files={state.files.filter((f) => f.domain === shown)} query={query} focus={focus} />
          </section>
        )}
      </Collapse>
    </div>
  )
}

/**
 * One domain at a glance: score, a dot per file coloured by band, counts, and the three
 * lowest files. A click anywhere on the card opens the domain; the main button gives
 * keyboard access, and the chips open one file instead.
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
  onOpenFile: (fileId: string) => void
}) {
  const score = scores.domain[domain.id]
  const scoreOf = (f: DeptFile) => scores.file.get(f.id) ?? null
  const rounded = files.map((f) => roundScore(scoreOf(f))).filter((r): r is number => r !== null)
  const complete = rounded.filter((r) => r === 100).length
  const inProgress = rounded.filter((r) => r > 0 && r < 100).length
  const notStarted = rounded.filter((r) => r === 0).length
  const attention = rounded.filter((r) => r < ATTENTION_THRESHOLD).length
  const lowest = files
    .filter((f) => !f.container && scoreOf(f) !== null)
    .sort((a, b) => scoreOf(a)! - scoreOf(b)! || a.code.localeCompare(b.code))
    .slice(0, 3)

  return (
    <div
      onClick={onToggle}
      className={`cursor-pointer rounded-lg border border-l-4 bg-white p-4 shadow-sm transition ${
        active ? 'border-orange shadow-md' : 'border-stone-200 border-l-navy hover:border-orange/60 hover:border-l-orange hover:shadow-md'
      }`}
    >
      <button
        type="button"
        aria-expanded={active}
        aria-controls="domain-panel"
        className="block w-full rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange focus-visible:ring-offset-4"
      >
        <span className="flex items-start justify-between gap-3">
          <span className="flex min-w-0 items-center gap-3">
            <span className="font-serif text-4xl font-bold leading-none text-navy">{domain.id}</span>
            <span className="min-w-0">
              <span className="block min-w-0 overflow-hidden text-ellipsis whitespace-nowrap font-serif font-bold leading-tight text-navy-deep" title={`${domain.name} files`}>
                {domain.name} files
              </span>
              <span className="block overflow-hidden text-ellipsis whitespace-nowrap text-xs text-stone-600">
                {domain.range} &middot; {files.length} files
              </span>
            </span>
          </span>
          <Pct score={score} className="font-serif text-3xl leading-none" />
        </span>
        <ProgressBar score={score} className="mt-3" />
        <span className="mt-1 flex items-baseline justify-between gap-2">
          <BandLabel score={score} className="whitespace-nowrap" />
          <span className="whitespace-nowrap text-xs text-stone-600">All years</span>
        </span>
      </button>

      <div className="mt-3 flex flex-wrap gap-1">
        {files.map((f) => {
          const label = `${f.code} · ${pctText(scoreOf(f))}`
          return <span key={f.id} role="img" aria-label={label} title={label} className={`h-2.5 w-2.5 rounded-sm ${bandBg(scoreOf(f))}`} />
        })}
      </div>

      <p className="mt-2 text-xs text-stone-600">
        {complete} complete &middot; {inProgress} in progress &middot; {notStarted} not started
        {attention > 0 && <span className="font-semibold text-orange-ink"> &middot; {attention} need attention</span>}
      </p>

      {lowest.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-stone-600">Lowest:</span>
          {lowest.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onOpenFile(f.id)
              }}
              aria-label={`Open ${f.code}, ${pctText(scoreOf(f))}`}
              className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-white px-2 py-0.5 text-xs transition hover:border-orange focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange"
            >
              <span className="font-semibold text-navy-deep">{f.code}</span>
              <Pct score={scoreOf(f)} />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
