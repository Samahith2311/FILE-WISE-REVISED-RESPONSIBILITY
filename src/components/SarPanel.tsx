/** The upload panel of one SAR item, with its files and the admin's review buttons. */
import { useEffect, useId, useRef, useState, type DragEvent, type FormEvent } from 'react'
import { ACCEPT, ALLOWED_TEXT, dateText, ITEM_STATE_LABELS, marksText, sizeText, type ItemState, type SarSubmission } from '../lib/sar'
import { BACKEND } from '../lib/supabase'
import { useSar } from '../sarStore'
import { useStore } from '../store'
import { Button, inputClass } from './ui'

const CHIP: Record<ItemState, string> = {
  none: 'border border-sand-strong text-midnight',
  pending: 'bg-band-amber text-midnight',
  approved: 'bg-band-green text-white',
  rejected: 'bg-band-red text-white',
}

export function StatusChip({ state, label = ITEM_STATE_LABELS[state] }: { state: ItemState; label?: string }) {
  return <span className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${CHIP[state]}`}>{label}</span>
}

export function DemoNotice() {
  if (BACKEND !== 'local') return null
  return (
    <p className="rounded-lg border border-sand-strong bg-cream-light px-3 py-2 text-xs text-midnight">
      Demo mode: files are not saved. Connect Supabase to store uploads.
    </p>
  )
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function SarPanel({ code, onClose }: { code: string; onClose: () => void }) {
  const { data } = useSar()
  const ref = useRef<HTMLDialogElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const titleId = useId()
  const node = data?.nodes.find((n) => n.code === code)

  useEffect(() => {
    if (node && !ref.current?.open) ref.current?.showModal()
  }, [node])

  if (!data || !node) return null
  const files = data.submissions.filter((s) => s.itemCode === code)

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      // A file dropped beside the drop zone must not replace the app with the file.
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => e.preventDefault()}
      className="m-auto max-h-[90vh] w-[min(40rem,calc(100vw-1rem))] overflow-y-auto rounded-2xl border border-sand-strong bg-white p-0 text-midnight shadow-lg backdrop:bg-midnight/40"
    >
      <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-sand bg-white px-4 py-3">
        <h2 id={titleId} className="min-w-0 font-semibold">
          {node.code}. {node.title} ({marksText(node.marks)})
        </h2>
        <Button variant="ghost" onClick={() => ref.current?.close()}>
          Close
        </Button>
      </div>
      <div className="space-y-4 px-4 py-3">
        {node.description && <p className="text-sm text-slate-ink">{node.description}</p>}
        <DemoNotice />
        <DropZone code={code} picker={picker} />
        <section aria-label="Uploaded files">
          <h3 className="mb-1 text-sm font-semibold">Files ({files.length})</h3>
          {files.length === 0 ? (
            <p className="text-sm text-slate-ink">No files yet.</p>
          ) : (
            <ul className="divide-y divide-sand rounded-xl border border-sand">
              {files.map((f) => (
                <FileEntry key={f.id} file={f} onUploadAgain={() => picker.current?.click()} />
              ))}
            </ul>
          )}
        </section>
      </div>
    </dialog>
  )
}

interface Progress {
  index: number
  total: number
  name: string
  fraction: number
}

function DropZone({ code, picker }: { code: string; picker: React.RefObject<HTMLInputElement | null> }) {
  const { act } = useSar()
  const [progress, setProgress] = useState<Progress | null>(null)
  const [errors, setErrors] = useState<string[]>([])
  const [done, setDone] = useState('')
  const [over, setOver] = useState(false)
  const hintId = useId()

  async function send(files: File[]) {
    if (files.length === 0 || progress) return
    setErrors([])
    setDone('')
    setProgress({ index: 0, total: files.length, name: files[0]!.name, fraction: 0 })
    try {
      const results = await act((repo, user) =>
        repo.uploadFiles(code, files, user, (index, fraction) =>
          setProgress({ index, total: files.length, name: files[index]!.name, fraction }),
        ),
      )
      setErrors(results.filter((r) => r.error).map((r) => `${r.name}: ${r.error}`))
      const saved = results.filter((r) => !r.error).length
      if (saved) setDone(`${saved} ${saved === 1 ? 'file' : 'files'} uploaded.`)
    } catch (e) {
      setErrors([message(e)])
    }
    setProgress(null)
  }

  const drop = (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    void send([...e.dataTransfer.files])
  }

  return (
    <div className="space-y-2">
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        className={`flex flex-col items-center gap-2 rounded-xl border-2 border-dashed px-4 py-5 text-center ${
          over ? 'border-coral-ink bg-coral/5' : 'border-sand-strong bg-cream-light'
        }`}
      >
        <p className="text-sm">Drag files here, or</p>
        <Button variant="primary" disabled={!!progress} aria-describedby={hintId} onClick={() => picker.current?.click()}>
          Choose files
        </Button>
        <input
          ref={picker}
          type="file"
          multiple
          accept={ACCEPT}
          className="hidden"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])]
            // Cleared so the same file can be chosen again.
            e.target.value = ''
            void send(files)
          }}
        />
        <p id={hintId} className="text-xs text-slate-ink">
          {ALLOWED_TEXT}
        </p>
      </div>
      {progress && (
        <div role="status" className="text-xs">
          <p className="break-all">
            Uploading {progress.index + 1} of {progress.total}: {progress.name} ({Math.round(progress.fraction * 100)}%)
          </p>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-cream-deep">
            <div className="h-full rounded-full bg-midnight transition-[width]" style={{ width: `${progress.fraction * 100}%` }} />
          </div>
        </div>
      )}
      {done && (
        <p role="status" className="text-sm text-band-green">
          {done}
        </p>
      )}
      {errors.length > 0 && (
        <ul role="alert" className="text-sm text-band-red">
          {errors.map((e) => (
            <li key={e} className="break-words">
              {e}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

const FILE_STATE: Record<SarSubmission['status'], string> = { pending: 'On hold', approved: 'Approved', rejected: 'Rejected' }

function FileEntry({ file, onUploadAgain }: { file: SarSubmission; onUploadAgain: () => void }) {
  const { act, downloadUrl } = useSar()
  const { user, isAdmin } = useStore()
  const [mode, setMode] = useState<'view' | 'reject' | 'delete'>('view')
  const [remarks, setRemarks] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const own = file.uploadedBy === user?.id
  const pending = file.status === 'pending'

  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try {
      await action()
      setMode('view')
    } catch (e) {
      setError(message(e))
    }
    setBusy(false)
  }

  async function download() {
    const url = await downloadUrl(file.id)
    const a = document.createElement('a')
    a.href = url
    a.target = '_blank'
    a.rel = 'noopener'
    // A demo blob link has no server header, so ask the browser to save it.
    if (url.startsWith('blob:')) a.download = file.fileName
    a.click()
  }

  const review = (approve: boolean) => run(() => act((repo, u) => repo.review(file.id, approve, approve ? '' : remarks, u)))

  function reject(e: FormEvent) {
    e.preventDefault()
    if (remarks.trim()) void review(false)
  }

  return (
    <li className="space-y-2 px-3 py-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-all text-sm font-semibold">{file.fileName}</p>
          <p className="text-xs text-slate-ink">
            {sizeText(file.size)} &middot; {file.uploaderName || 'Unknown'} &middot; {dateText(file.createdAt)}
          </p>
        </div>
        <StatusChip state={file.status} label={FILE_STATE[file.status]} />
      </div>
      {file.status === 'rejected' && (
        <p className="whitespace-pre-wrap break-words rounded-lg bg-band-red/8 px-2.5 py-1.5 text-sm">
          <span className="font-semibold">Remarks{file.reviewerName ? ` from ${file.reviewerName}` : ''}:</span> {file.remarks}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" className="underline" disabled={busy} onClick={() => void run(download)} aria-label={`Download ${file.fileName}`}>
          Download
        </Button>
        {isAdmin && pending && mode === 'view' && (
          <>
            <Button variant="primary" disabled={busy} onClick={() => void review(true)}>
              Approve
            </Button>
            <Button variant="danger" disabled={busy} onClick={() => setMode('reject')}>
              Reject
            </Button>
          </>
        )}
        {!isAdmin && own && pending && (
          <Button disabled={busy} onClick={() => void run(() => act((repo, u) => repo.withdraw(file.id, u)))}>
            Withdraw
          </Button>
        )}
        {!isAdmin && own && file.status === 'rejected' && (
          <Button variant="primary" onClick={onUploadAgain}>
            Upload again
          </Button>
        )}
        {isAdmin && mode === 'view' && (
          <Button variant="ghost" className="text-band-red" disabled={busy} onClick={() => setMode('delete')}>
            Delete
          </Button>
        )}
      </div>
      {mode === 'reject' && pending && (
        <form onSubmit={reject} className="space-y-2">
          <label className="block text-sm">
            Remarks (what was wrong, what to fix)
            <textarea autoFocus required rows={3} maxLength={1000} className={`${inputClass} mt-1`} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
          </label>
          <div className="flex gap-2">
            <Button type="submit" variant="danger" disabled={busy || !remarks.trim()}>
              Confirm rejection
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => setMode('view')}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {mode === 'delete' && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>Delete this file for good?</span>
          <Button variant="danger" disabled={busy} onClick={() => void run(() => act((repo, u) => repo.deleteFile(file.id, u)))}>
            Delete file
          </Button>
          <Button variant="ghost" disabled={busy} onClick={() => setMode('view')}>
            Keep it
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-band-red">
          {error}
        </p>
      )}
    </li>
  )
}
