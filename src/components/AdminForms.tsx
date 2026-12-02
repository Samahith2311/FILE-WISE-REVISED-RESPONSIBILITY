import { useState, type FormEvent } from 'react'
import { useStore } from '../store'
import type { DomainId } from '../types'
import { StaffDatalist } from './FileDetails'
import { Button, inputClass } from './ui'

function nextCode(codes: string[], domain: DomainId): string {
  const nums = codes.map((c) => Number(/^[ADP](\d+)/.exec(c)?.[1] ?? 0))
  return `${domain}${String(Math.max(0, ...nums) + 1).padStart(2, '0')}`
}

/** Domain panel action: add a file to the open domain. */
export function AddFileForm({ domain, onDone }: { domain: DomainId; onDone: () => void }) {
  const { state, actions } = useStore()
  const [code, setCode] = useState(() => nextCode(state?.files.filter((f) => f.domain === domain).map((f) => f.code) ?? [], domain))
  const [title, setTitle] = useState('')
  const [maintainer, setMaintainer] = useState('')

  async function add(e: FormEvent) {
    e.preventDefault()
    const created = await actions.addFile({ code, domain, title, maintainer })
    if (created) onDone()
  }

  return (
    <form onSubmit={add} className="grid gap-2 border-b border-stone-200 bg-surface px-4 py-3 sm:grid-cols-[7rem_1fr_1fr_auto]">
      <StaffDatalist />
      <input className={inputClass} value={code} onChange={(e) => setCode(e.target.value)} aria-label="File code" required />
      <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" aria-label="Title" required />
      <input
        className={inputClass}
        value={maintainer}
        onChange={(e) => setMaintainer(e.target.value)}
        placeholder="Maintainer"
        aria-label="Maintainer"
        list="staff-suggestions"
      />
      <div className="flex gap-2">
        <Button type="submit" variant="primary">
          Add file
        </Button>
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

/** Local mode only: downloads all data so it can be moved to Supabase (scripts/import_local_export.ts). */
export function ExportButton() {
  const { state } = useStore()
  if (!state) return null

  function download() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `department-files-export-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <Button variant="onDark" onClick={download}>
      Export data (JSON)
    </Button>
  )
}
