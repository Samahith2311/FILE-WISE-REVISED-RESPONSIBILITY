/** The signed-in person's work to do and the updates they have received. */
import { useState, type ReactNode } from 'react'
import { dateText, nodeHeading, type SarNotification, type SarSubmission } from '../lib/sar'
import { facultyTasks, itemsWithoutFiles, needsAttention, needsReupload, pendingFiles, waitingText } from '../lib/tasks'
import { useSar } from '../sarStore'
import { useStore } from '../store'
import type { DeptFile, Period } from '../types'
import { Panel, useScoredFiles } from './Insights'
import { DemoNotice, SarPanel } from './SarPanel'
import { BandLabel, Button, Chevron, Collapse, Pct, PeriodPicker } from './ui'

const UPDATES_PAGE = 20

interface Links {
  openItem: (code: string) => void
  openFile: (file: DeptFile) => void
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const empty = (text: string) => <p className="px-4 py-3 text-sm text-slate-ink">{text}</p>
const linkClass = 'rounded text-left text-sm font-semibold text-link underline-offset-2 hover:underline focus-visible:underline focus-ring-light'

export function Notifications({ onOpenFile }: { onOpenFile: (file: DeptFile) => void }) {
  const { data, loadError } = useSar()
  const { isAdmin } = useStore()
  const [panel, setPanel] = useState<string | null>(null)
  const links: Links = { openItem: setPanel, openFile: onOpenFile }

  if (!data) {
    return loadError ? (
      <p role="alert" className="text-sm text-band-red">
        Notifications could not be loaded: {loadError}
      </p>
    ) : (
      <p role="status" className="text-sm text-slate-ink">
        Loading notifications
      </p>
    )
  }

  return (
    <div className="space-y-4">
      <DemoNotice />
      {isAdmin ? <AdminWork {...links} /> : <TeacherWork {...links} />}
      <Updates openItem={setPanel} />
      {panel && <SarPanel code={panel} onClose={() => setPanel(null)} />}
    </div>
  )
}

/** "1.1.2. State PEOs of the Program (05)", or the code alone if the template no longer has it. */
function useItemTitle() {
  const { data } = useSar()
  return (code: string) => {
    const node = data?.nodes.find((n) => n.code === code)
    return node ? nodeHeading(node) : code
  }
}

function Summary({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="text-sm font-semibold text-midnight">
      {children}
    </p>
  )
}

function Heading({ children }: { children: ReactNode }) {
  return <h3 className="border-t border-sand bg-cream-light px-4 py-2 text-sm font-semibold first:border-t-0">{children}</h3>
}

function TeacherWork({ openItem, openFile }: Links) {
  const { data } = useSar()
  const { state, user, currentPeriod, scoresFor } = useStore()
  const title = useItemTitle()
  const [period, setPeriod] = useState<Period>(currentPeriod)
  if (!data || !state || !user) return null

  const rejected = needsReupload(data.submissions, user.id)
  const waiting = pendingFiles(data.submissions, user.id)
  const tasks = facultyTasks(state, data.facultyId, period, scoresFor(period)?.file ?? new Map())

  return (
    <>
      <Summary>
        {rejected.length} {rejected.length === 1 ? 'needs' : 'need'} action, {waiting.length} waiting on review
        {tasks?.length ? `, ${plural(tasks.length, 'department file')} incomplete` : ''}
      </Summary>
      <Panel title="Work to do">
        {rejected.length === 0 && waiting.length === 0 && tasks?.length === 0 && empty('Nothing waiting for you.')}
        <Heading>Rejected, upload again ({rejected.length})</Heading>
        {rejected.length === 0 ? (
          empty('No rejected files.')
        ) : (
          <ul className="divide-y divide-sand">
            {rejected.map((s) => (
              <li key={s.id} className="space-y-1 px-4 py-3">
                <button type="button" className={linkClass} onClick={() => openItem(s.itemCode)}>
                  {title(s.itemCode)}
                </button>
                <p className="whitespace-pre-wrap break-words text-sm">{s.remarks}</p>
                <p className="break-all text-xs text-slate-ink">
                  {s.fileName} &middot; rejected by {s.reviewerName || 'the admin'}
                  {s.reviewedAt ? ` on ${dateText(s.reviewedAt)}` : ''}
                </p>
                <Button variant="primary" onClick={() => openItem(s.itemCode)}>
                  Upload again
                </Button>
              </li>
            ))}
          </ul>
        )}
        <Heading>On hold, waiting for review ({waiting.length})</Heading>
        {waiting.length === 0 ? (
          empty('No files waiting for review.')
        ) : (
          <ul className="divide-y divide-sand">
            {waiting.map((s) => (
              <li key={s.id} className="px-4 py-2.5">
                <button type="button" className={linkClass} onClick={() => openItem(s.itemCode)}>
                  {title(s.itemCode)}
                </button>
                <p className="break-all text-xs text-slate-ink">
                  {s.fileName} &middot; uploaded {dateText(s.createdAt)}
                </p>
              </li>
            ))}
          </ul>
        )}
        <Heading>Department files</Heading>
        {tasks === null ? (
          empty('Your account is not linked to a faculty member yet. Ask the admin.')
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
              <p className="text-xs text-slate-ink">Files you maintain or present with items left. Read only.</p>
              <PeriodPicker
                years={state.academicYears}
                value={period}
                currentSem={currentPeriod.sem}
                allowAll={false}
                onChange={(p) => p !== 'all' && setPeriod(p)}
              />
            </div>
            {tasks.length === 0 ? (
              empty(`Nothing left in ${period.ay} ${period.sem}.`)
            ) : (
              <ul className="divide-y divide-sand">
                {tasks.map((t) => (
                  <FileTaskRow
                    key={t.file.id}
                    file={t.file}
                    score={t.score}
                    note={`${plural(t.left, 'item')} left${t.presenting ? ' · Presenting' : ''}`}
                    onOpen={openFile}
                  />
                ))}
              </ul>
            )}
          </>
        )}
      </Panel>
    </>
  )
}

function FileTaskRow({ file, score, note, onOpen }: { file: DeptFile; score: number | null; note: string; onOpen: (file: DeptFile) => void }) {
  return (
    <li className="flex items-center justify-between gap-3 px-4 py-2.5">
      <div className="min-w-0">
        <button type="button" className={`${linkClass} break-words`} onClick={() => onOpen(file)}>
          {file.code} {file.title}
        </button>
        <p className="text-xs text-slate-ink">{note}</p>
      </div>
      <div className="shrink-0 text-right">
        <Pct score={score} />
        <BandLabel score={score} className="hidden sm:block" />
      </div>
    </li>
  )
}

function AdminWork({ openItem, openFile }: Links) {
  const { data } = useSar()
  const title = useItemTitle()
  const scored = useScoredFiles('all')
  if (!data) return null

  const waiting = pendingFiles(data.submissions)
  const missing = itemsWithoutFiles(data.nodes, data.submissions)
  const missingCount = [...missing.values()].reduce((n, list) => n + list.length, 0)
  const attention = needsAttention(scored)

  return (
    <>
      <Summary>
        {waiting.length} waiting for your review, {plural(missingCount, 'SAR item')} without a file, {plural(attention.length, 'department file')} below target
      </Summary>
      <Panel title="Work to do">
        <Heading>SAR files on hold, oldest first ({waiting.length})</Heading>
        {waiting.length === 0 ? (
          empty('Nothing waiting for you.')
        ) : (
          <ul className="divide-y divide-sand">
            {waiting.map((s) => (
              <ReviewRow key={s.id} file={s} title={title(s.itemCode)} openItem={openItem} />
            ))}
          </ul>
        )}
        <Fold label={`SAR items with no file yet (${missingCount})`}>
          {missingCount === 0 ? (
            empty('Every item has a file.')
          ) : (
            <ul className="divide-y divide-sand">
              {[...missing].map(([criterion, nodes]) => (
                <li key={criterion} className="px-4 py-2.5">
                  <p className="text-sm font-semibold">
                    Criterion {criterion} ({nodes.length})
                  </p>
                  <ul className="mt-1 space-y-1">
                    {nodes.map((n) => (
                      <li key={n.code}>
                        <button type="button" className={`${linkClass} font-normal`} onClick={() => openItem(n.code)}>
                          {nodeHeading(n)}
                        </button>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </Fold>
        <Fold label={`Department files that need attention (${attention.length})`}>
          {attention.length === 0 ? (
            empty('Every scored file is on target.')
          ) : (
            <ul className="divide-y divide-sand">
              {attention.map(({ file, score }) => (
                <FileTaskRow key={file.id} file={file} score={score} note={file.maintainer} onOpen={openFile} />
              ))}
            </ul>
          )}
        </Fold>
      </Panel>
    </>
  )
}

function ReviewRow({ file, title, openItem }: { file: SarSubmission; title: string; openItem: (code: string) => void }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
      <div className="min-w-0 flex-1 basis-56">
        <p className="text-sm font-semibold">{title}</p>
        <p className="break-all text-xs text-slate-ink">
          {file.uploaderName || 'Unknown'} &middot; {file.fileName} &middot; waiting {waitingText(file.createdAt)}
        </p>
      </div>
      <Button variant="primary" onClick={() => openItem(file.itemCode)} aria-label={`Review ${file.fileName} for ${file.itemCode}`}>
        Review
      </Button>
    </li>
  )
}

/** A group that starts collapsed. */
function Fold({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="border-t border-sand">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex w-full items-center gap-2 bg-cream-light px-4 py-2.5 text-left text-sm font-semibold focus-ring-inset"
        >
          <Chevron open={open} />
          {label}
        </button>
      </h3>
      <Collapse open={open}>{children}</Collapse>
    </div>
  )
}

function Updates({ openItem }: { openItem: (code: string) => void }) {
  const { data, unread, act } = useSar()
  const [shown, setShown] = useState(UPDATES_PAGE)
  const [error, setError] = useState('')
  if (!data) return null
  const list = data.notifications

  async function markRead(ids: string[] | 'all') {
    setError('')
    try {
      await act((repo) => repo.markRead(ids))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  function open(n: SarNotification) {
    if (!n.readAt) void markRead([n.id])
    const code = data?.submissions.find((s) => s.id === n.submissionId)?.itemCode
    if (code) openItem(code)
  }

  return (
    <Panel
      title="Updates"
      subtitle={`${unread} unread`}
      aside={
        <Button variant="secondary" disabled={unread === 0} onClick={() => void markRead('all')}>
          Mark all as read
        </Button>
      }
    >
      {error && (
        <p role="alert" className="px-4 py-2 text-sm text-band-red">
          {error}
        </p>
      )}
      {list.length === 0 ? (
        empty('No updates yet.')
      ) : (
        <ul className="divide-y divide-sand">
          {list.slice(0, shown).map((n) => (
            <li key={n.id} className={`flex items-start gap-2 border-l-4 px-3 py-2.5 ${n.readAt ? 'border-l-transparent' : 'border-l-coral bg-coral/8'}`}>
              <button type="button" onClick={() => open(n)} className="min-w-0 flex-1 rounded text-left focus-ring-light">
                <span className={`block break-words text-sm ${n.readAt ? '' : 'font-semibold'}`}>
                  {!n.readAt && <span className="sr-only">Unread: </span>}
                  {n.message}
                </span>
                <span className="block text-xs text-slate-ink">{dateText(n.createdAt)}</span>
              </button>
              {!n.readAt && (
                <Button variant="ghost" className="text-xs" onClick={() => void markRead([n.id])}>
                  Mark read
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {list.length > shown && (
        <div className="border-t border-sand px-4 py-2 text-center">
          <Button onClick={() => setShown(shown + UPDATES_PAGE)}>Load more</Button>
        </div>
      )}
    </Panel>
  )
}
