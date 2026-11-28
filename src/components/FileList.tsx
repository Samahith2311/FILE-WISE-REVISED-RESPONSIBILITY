import { useMemo, useState } from 'react'
import { periodLabel, periodsUpTo, remarkKey, sortFiles } from '../lib/scoring'
import { useStore } from '../store'
import type { ChecklistItem, DeptFile, Period } from '../types'
import { Checklist, RemarkBox } from './Checklist'
import { FileDetails, presentedInText } from './FileDetails'
import { Badge, BandLabel, Chevron, Collapse, Pct, ProgressBar } from './ui'

export function matchesQuery(file: DeptFile, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return [file.code, file.title, file.maintainer].some((v) => v.toLowerCase().includes(q))
}

/** Ordered list of file rows. Container files (D13) expand into their own list. */
export function FileList({ files, query = '' }: { files: DeptFile[]; query?: string }) {
  const { state } = useStore()
  if (!state) return null

  type Row = { file: DeptFile; children: DeptFile[] | null; forceOpen: boolean }
  const rows = sortFiles(files).flatMap((file): Row[] => {
    if (file.container) {
      const children = sortFiles(state.files.filter((f) => f.domain === file.container))
      const matching = children.filter((f) => matchesQuery(f, query))
      const selfMatch = matchesQuery(file, query)
      if (!selfMatch && matching.length === 0) return []
      return [{ file, children: selfMatch ? children : matching, forceOpen: !!query.trim() && !selfMatch && matching.length > 0 }]
    }
    return matchesQuery(file, query) ? [{ file, children: null, forceOpen: false }] : []
  })

  if (rows.length === 0) {
    return <p className="px-4 py-6 text-center text-sm text-stone-600">No files match "{query}".</p>
  }

  return (
    <ul className="divide-y divide-stone-200">
      {rows.map(({ file, children, forceOpen }) => (
        <FileRow key={file.id} file={file} childFiles={children} forceOpen={forceOpen} query={query} />
      ))}
    </ul>
  )
}

const muted = <span className="text-stone-600">--</span>

function FileRow({
  file,
  childFiles,
  forceOpen,
  query,
}: {
  file: DeptFile
  childFiles: DeptFile[] | null
  forceOpen: boolean
  query: string
}) {
  const { currentPeriod, scoresFor } = useStore()
  const [open, setOpen] = useState(false)
  const expanded = open || forceOpen
  const score = (currentPeriod && scoresFor(currentPeriod)?.file.get(file.id)) ?? null
  const panelId = `file-panel-${file.id}`
  const presented = presentedInText(file)

  return (
    <li className={`border-l-4 transition-colors ${expanded ? 'border-l-navy' : 'border-l-transparent'}`}>
      <button
        type="button"
        onClick={() => setOpen(!expanded)}
        aria-expanded={expanded}
        aria-controls={panelId}
        className="grid w-full grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-2 px-4 py-3 text-left transition-colors hover:bg-surface focus-visible:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange sm:grid-cols-[auto_minmax(0,1fr)_9rem_9rem_10rem]"
      >
        <span className="pt-1.5">
          <Chevron open={expanded} />
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-serif text-xl font-bold leading-tight text-navy-deep">{file.code}</span>
            {file.group && <Badge tone="outline">Part of {file.group}</Badge>}
            {file.container && <Badge>{childFiles ? `${childFiles.length} files` : 'Container'}</Badge>}
          </div>
          <p className="text-sm font-semibold text-navy-deep">
            {file.title}
            {file.proposedTitle && <span className="font-normal italic text-stone-600"> (proposed part title)</span>}
          </p>
          {file.description && <p className="text-xs text-stone-600">{file.description}</p>}
        </div>
        <div className="col-start-2 min-w-0 text-sm sm:col-start-auto">
          <span className="block text-[11px] text-stone-600">Maintainer</span>
          <span className="block truncate text-stone-800" title={file.maintainer}>
            {file.maintainer || muted}
          </span>
        </div>
        <div className="col-start-2 min-w-0 text-sm sm:col-start-auto">
          <span className="block text-[11px] text-stone-600">Presented in</span>
          <span className="block truncate text-stone-800" title={presented}>
            {presented || muted}
          </span>
        </div>
        <div className="col-start-2 sm:col-start-auto">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[11px] text-stone-600">{currentPeriod ? periodLabel(currentPeriod) : ''}</span>
            <Pct score={score} />
          </div>
          <ProgressBar score={score} />
          <BandLabel score={score} />
        </div>
      </button>

      <Collapse open={expanded}>
        <div id={panelId} className="space-y-4 border-t border-stone-200 bg-surface px-4 py-4 sm:pl-11">
          <FileDetails file={file} />
          {childFiles ? (
            <div className="overflow-hidden rounded-md border border-l-4 border-stone-200 border-l-navy bg-white">
              <FileList files={childFiles} query={query} />
            </div>
          ) : (
            <PeriodList file={file} />
          )}
        </div>
      </Collapse>
    </li>
  )
}

/** One row per period, newest first, each opening into that period's checklist and remark. */
function PeriodList({ file }: { file: DeptFile }) {
  const { state, currentPeriod } = useStore()
  const items = useMemo(
    () => (state?.items ?? []).filter((i) => i.fileId === file.id).sort((a, b) => a.order - b.order),
    [state?.items, file.id],
  )
  if (!state || !currentPeriod) return null
  const periods = periodsUpTo(state.academicYears, currentPeriod)

  return (
    <section>
      <h4 className="mb-2 text-sm font-bold text-navy">
        Checklist by period <span className="font-normal font-sans text-stone-600">({items.length} items)</span>
      </h4>
      <ul className="divide-y divide-stone-200 overflow-hidden rounded-md border border-stone-200 bg-white">
        {periods.map((p, i) => (
          <PeriodRow key={periodLabel(p)} file={file} period={p} items={items} defaultOpen={i === 0} />
        ))}
      </ul>
    </section>
  )
}

function PeriodRow({ file, period, items, defaultOpen }: { file: DeptFile; period: Period; items: ChecklistItem[]; defaultOpen: boolean }) {
  const { state, scoresFor } = useStore()
  const [open, setOpen] = useState(defaultOpen)
  const score = scoresFor(period)?.file.get(file.id) ?? null
  const remark = state?.remarks[remarkKey(file.id, period)] ?? ''
  const panelId = `period-${file.id}-${period.ay}-${period.sem}`

  return (
    <li>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={panelId}
        className="grid w-full grid-cols-[auto_minmax(0,1fr)_3.5rem] items-center gap-x-3 px-3 py-2 text-left transition-colors hover:bg-surface focus-visible:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange sm:grid-cols-[auto_minmax(0,1fr)_12rem_3.5rem]"
      >
        <Chevron open={open} />
        <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-navy-deep">
          {periodLabel(period)}
          {defaultOpen && <Badge tone="outline">Current</Badge>}
          {remark && <RemarkMarker />}
        </span>
        <span className="hidden sm:block">
          <ProgressBar score={score} />
        </span>
        <Pct score={score} className="text-right text-sm" />
      </button>
      <Collapse open={open}>
        <div id={panelId} className="space-y-3 border-t border-stone-100 bg-surface/60 px-3 py-3">
          <div>
            <ProgressBar score={score} />
            <BandLabel score={score} />
          </div>
          <Checklist items={items} fileId={file.id} period={period} />
          <RemarkBox fileId={file.id} period={period} remark={remark} score={score} />
        </div>
      </Collapse>
    </li>
  )
}

function RemarkMarker() {
  return (
    <span className="inline-flex text-orange" title="Has a remark">
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden="true">
        <path
          d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </svg>
      <span className="sr-only">Has a remark</span>
    </span>
  )
}
