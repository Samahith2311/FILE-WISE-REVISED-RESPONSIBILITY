/** The SAR template as nine criterion boxes, with the evidence status of every uploadable item. */
import { useState } from 'react'
import { summary } from '../data/sar_seed.json'
import { itemState, marksText, nodeHeading, submissionsByItem, type ItemState, type SarNode } from '../lib/sar'
import { useSar } from '../sarStore'
import { Panel } from './Insights'
import { DemoNotice, SarPanel, StatusChip } from './SarPanel'
import { Collapse, inputClass } from './ui'

interface Tree {
  children: Map<string, SarNode[]>
  state: (code: string) => ItemState
  /** Null when not searching; otherwise the codes to show. */
  shown: Set<string> | null
  open: (code: string) => void
}

/** Codes that match, everything under them, and their parents. */
function searchCodes(nodes: SarNode[], query: string): Set<string> | null {
  const q = query.trim().toLowerCase().replace(/\.$/, '')
  if (!q) return null
  const matches = nodes.filter((n) => n.code.startsWith(q) || n.title.toLowerCase().includes(q))
  const codes = new Set<string>()
  for (const m of matches) {
    for (const n of nodes) if (n.code === m.code || n.code.startsWith(`${m.code}.`) || m.code.startsWith(`${n.code}.`)) codes.add(n.code)
  }
  return codes
}

export function SarReport() {
  const { data, loadError } = useSar()
  const [query, setQuery] = useState('')
  const [openCriterion, setOpenCriterion] = useState<string | null>(null)
  const [panel, setPanel] = useState<string | null>(null)

  if (!data) {
    return loadError ? (
      <p role="alert" className="text-sm text-band-red">
        The SAR report could not be loaded: {loadError}
      </p>
    ) : (
      <p role="status" className="text-sm text-slate-ink">
        Loading the SAR report
      </p>
    )
  }

  const children = new Map<string, SarNode[]>()
  for (const n of data.nodes) {
    if (n.parentCode) children.set(n.parentCode, [...(children.get(n.parentCode) ?? []), n])
  }
  const byItem = submissionsByItem(data.submissions)
  const tree: Tree = {
    children,
    state: (code) => itemState(byItem.get(code) ?? []),
    shown: searchCodes(data.nodes, query),
    open: setPanel,
  }
  const criteria = data.nodes.filter((n) => n.level === 'criterion' && (!tree.shown || tree.shown.has(n.code)))

  return (
    <div className="space-y-4">
      <DemoNotice />
      <Summary />
      <input
        type="search"
        className={`${inputClass} sm:w-80`}
        placeholder="Search by code or title"
        aria-label="Search the SAR report"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {criteria.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-ink">Nothing matches "{query}".</p>
      ) : (
        <ul className="grid grid-cols-1 items-start gap-3 sm:grid-cols-3">
          {criteria.map((c) => {
            const uploadable = data.nodes.filter((n) => n.uploadable && n.code.startsWith(`${c.code}.`))
            return (
              <Criterion
                key={c.code}
                node={c}
                approved={uploadable.filter((n) => tree.state(n.code) === 'approved').length}
                total={uploadable.length}
                open={tree.shown !== null || openCriterion === c.code}
                onToggle={() => setOpenCriterion((cur) => (cur === c.code ? null : c.code))}
                tree={tree}
              />
            )
          })}
        </ul>
      )}
      {panel && <SarPanel code={panel} onClose={() => setPanel(null)} />}
    </div>
  )
}

/** The Criteria Summary table of the template. */
function Summary() {
  const groups = [
    { id: 'program', label: 'Program Level Criteria' },
    { id: 'institution', label: 'Institution Level Criteria' },
  ]
  return (
    <div className="max-w-md">
      <Panel title="Criteria Summary" subtitle="SAR, undergraduate engineering programs, Tier I">
        <div className="space-y-2 px-4 py-2">
          {groups.map((g) => (
            <table key={g.id} className="w-full text-xs">
              <caption className="pb-0.5 text-left font-semibold text-slate-ink">{g.label}</caption>
              <tbody className="divide-y divide-sand">
                {summary
                  .filter((s) => s.group === g.id)
                  .map((s) => (
                    <tr key={s.criterion}>
                      <td className="w-6 py-0.5 align-top font-semibold">{s.criterion}</td>
                      <th scope="row" className="py-0.5 text-left font-normal">
                        {s.name}
                      </th>
                      <td className="py-0.5 text-right align-top tabular-nums">{s.marks}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          ))}
        </div>
        <p className="flex justify-between border-t border-sand px-4 py-1.5 text-xs font-semibold">
          <span>Total marks</span>
          <span className="tabular-nums">{summary.reduce((sum, s) => sum + s.marks, 0)}</span>
        </p>
      </Panel>
    </div>
  )
}

function Criterion({
  node,
  approved,
  total,
  open,
  onToggle,
  tree,
}: {
  node: SarNode
  approved: number
  total: number
  open: boolean
  onToggle: () => void
  tree: Tree
}) {
  // Stays full width until the close animation ends.
  const [wide, setWide] = useState(false)
  if (open && !wide) setWide(true)
  const panelId = `sar-criterion-${node.code}`

  return (
    <li
      className={`overflow-hidden rounded-2xl border bg-white transition-colors ${
        open ? 'border-coral-ink ring-1 ring-coral-ink' : 'border-sand hover:border-sand-strong'
      } ${open || wide ? 'sm:col-span-3' : 'h-full'}`}
    >
      <h3>
        <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={panelId} className="flex w-full items-start gap-3 p-4 text-left focus-ring-inset">
          <span className="text-4xl font-semibold leading-none text-coral-ink" aria-hidden="true">
            {node.code}
          </span>
          <span className="min-w-0">
            <span className="block font-semibold leading-tight text-midnight">
              Criterion {node.code}: {node.title} ({node.marks})
            </span>
            <span className="mt-1 block text-xs text-slate-ink">
              {approved} of {total} approved
            </span>
          </span>
        </button>
      </h3>
      <div id={panelId}>
        <Collapse open={open} onExitComplete={() => setWide(false)}>
          <ul className="divide-y divide-sand border-t border-sand">
            {(tree.children.get(node.code) ?? [])
              .filter((n) => !tree.shown || tree.shown.has(n.code))
              .map((section) => (
                <Node key={section.code} node={section} tree={tree} />
              ))}
          </ul>
        </Collapse>
      </div>
    </li>
  )
}

/** A container shows its title and marks above its sub-items; a leaf is one item row. */
function Node({ node, tree }: { node: SarNode; tree: Tree }) {
  const all = tree.children.get(node.code)
  if (all) {
    return (
      <li className="px-4 py-3">
        <h4 className="text-sm font-semibold text-midnight">{nodeHeading(node)}</h4>
        <ul className="mt-1 divide-y divide-sand border-l-2 border-sand [&>li]:pr-0 [&>li]:pl-3">
          {all
            .filter((n) => !tree.shown || tree.shown.has(n.code))
            .map((child) => (
              <Node key={child.code} node={child} tree={tree} />
            ))}
        </ul>
      </li>
    )
  }
  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 flex-1 basis-56 text-sm font-semibold text-midnight">
          {node.code}. {node.title} ({marksText(node.marks)})
        </p>
        {node.uploadable && <StatusChip state={tree.state(node.code)} />}
      </div>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
        {node.uploadable && (
          <button
            type="button"
            onClick={() => tree.open(node.code)}
            aria-label={`Upload evidence for ${node.code}`}
            className="rounded text-left text-link underline-offset-2 hover:underline focus-visible:underline focus-ring-light"
          >
            {/* The table sections have no instruction text of their own. */}
            {node.description ?? 'Upload evidence'}
          </button>
        )}
        {node.info && <p className="text-slate-ink">{node.info}</p>}
      </div>
    </li>
  )
}
