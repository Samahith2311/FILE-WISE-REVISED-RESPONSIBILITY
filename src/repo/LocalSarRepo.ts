import { nodes } from '../data/sar_seed.json'
import { fileProblem, mimeOf, safeFileName, type SarNode, type SarNotification, type SarSubmission } from '../lib/sar'
import type { User } from '../types'
import { PermissionError } from './Repo'
import { NOTIFICATION_LIMIT, type Account, type SarData, type SarRepo, type UploadProgress, type UploadResult } from './SarRepo'

const STORAGE_KEY = 'dept-files:sar:v1'
const CHANNEL_NAME = 'dept-files-sar'

type Note = SarNotification & { userId: string }

interface Stored {
  submissions: SarSubmission[]
  notifications: Note[]
  /** User id to faculty id. */
  links: Record<string, string | null>
}

/**
 * The mock accounts of src/auth/mockAuth.ts, without passwords. Importing them from there
 * kept the passwords in the Supabase build.
 */
const demoUsers = (): User[] => [
  { id: 'u-admin', name: 'Department admin', role: 'admin' },
  { id: 'u-viewer1', name: 'Viewer one', role: 'viewer' },
  { id: 'u-viewer2', name: 'Viewer two', role: 'viewer' },
]

/**
 * The demo viewers' faculty links, until the admin changes them: Akshatha M and Bhavya H S
 * in src/data/seed.json. By id, so the faculty list stays out of the Supabase build.
 */
const demoLinks = (): Record<string, string | null> => ({
  'u-viewer1': '9882d110-bbbe-5d29-b9bb-01a2614688a3',
  'u-viewer2': '45579407-eccf-5ed7-b36a-5a171d05259d',
})

/**
 * Demo only. Rows live in localStorage; file contents stay in memory (other open tabs get a
 * copy) and are lost on refresh. The read and write rules mimic the database's, but nothing
 * here is secure.
 */
export class LocalSarRepo implements SarRepo {
  private readonly blobs = new Map<string, Blob>()
  private readonly listeners = new Set<(data: SarData) => void>()
  private readonly channel: BroadcastChannel | null

  constructor(private readonly currentUser: () => User | null) {
    this.channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL_NAME)
    this.channel?.addEventListener('message', (e: MessageEvent<{ id: string; blob: Blob } | null>) => {
      if (e.data) this.blobs.set(e.data.id, e.data.blob)
      else this.emit()
    })
  }

  async load(): Promise<SarData> {
    const user = this.currentUser()
    const stored = this.read()
    const admin = user?.role === 'admin'
    return {
      nodes: nodes.map((n) => ({ ...n }) as SarNode),
      submissions: stored.submissions.filter((s) => s.status !== 'rejected' || admin || s.uploadedBy === user?.id),
      notifications: stored.notifications.filter((n) => n.userId === user?.id).slice(0, NOTIFICATION_LIMIT),
      facultyId: (user && stored.links[user.id]) ?? null,
    }
  }

  subscribe(listener: (data: SarData) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  async uploadFiles(itemCode: string, files: File[], actor: User, onProgress?: UploadProgress): Promise<UploadResult[]> {
    if (!nodes.some((n) => n.code === itemCode && n.uploadable)) throw new Error('Evidence can only be uploaded to an uploadable SAR item.')
    return files.map((file, index) => {
      const problem = fileProblem(file)
      if (problem) return { name: file.name, error: problem }
      const id = crypto.randomUUID()
      const mime = mimeOf(file.name)!
      const blob = new Blob([file], { type: mime })
      const admin = actor.role === 'admin'
      const now = new Date().toISOString()
      this.write((s) => {
        s.submissions.unshift({
          id,
          itemCode,
          uploadedBy: actor.id,
          uploaderName: actor.name,
          filePath: `${itemCode}/${id}/${safeFileName(file.name)}`,
          fileName: file.name,
          mimeType: mime,
          size: file.size,
          status: admin ? 'approved' : 'pending',
          remarks: null,
          reviewerName: admin ? actor.name : null,
          reviewedAt: admin ? now : null,
          createdAt: now,
        })
        if (!admin) {
          for (const u of demoUsers().filter((u) => u.role === 'admin')) {
            s.notifications.unshift(note(u.id, id, 'submitted', `${actor.name} uploaded ${itemCode} - please review`))
          }
        }
      })
      this.blobs.set(id, blob)
      this.channel?.postMessage({ id, blob })
      onProgress?.(index, 1)
      return { name: file.name }
    })
  }

  async review(submissionId: string, approve: boolean, remarks: string, actor: User): Promise<void> {
    this.guard(actor)
    const text = remarks.trim()
    if (!approve && !text) throw new Error('Remarks are required to reject a file.')
    this.write((s) => {
      const row = s.submissions.find((x) => x.id === submissionId)
      if (row?.status !== 'pending') throw new Error('This file is no longer waiting for review.')
      row.status = approve ? 'approved' : 'rejected'
      row.remarks = text || null
      row.reviewerName = actor.name
      row.reviewedAt = new Date().toISOString()
      if (row.uploadedBy) {
        const message = approve ? `Approved: ${row.itemCode}` : `Rejected: ${row.itemCode} - ${text}`
        s.notifications.unshift(note(row.uploadedBy, row.id, row.status, message))
      }
    })
  }

  async withdraw(submissionId: string, actor: User): Promise<void> {
    this.remove(submissionId, (s) => s.uploadedBy === actor.id && s.status === 'pending', 'This file has already been reviewed, so it cannot be withdrawn.')
  }

  async deleteFile(submissionId: string, actor: User): Promise<void> {
    this.guard(actor)
    this.remove(submissionId, () => true, 'File not found.')
  }

  async getDownloadUrl(submissionId: string): Promise<string> {
    const blob = this.blobs.get(submissionId)
    if (!blob) throw new Error('Demo mode: this file is no longer in memory.')
    const url = URL.createObjectURL(blob)
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
    return url
  }

  async listNotifications(): Promise<SarNotification[]> {
    return (await this.load()).notifications
  }

  async markRead(ids: string[] | 'all'): Promise<void> {
    const userId = this.currentUser()?.id
    const wanted = ids === 'all' ? null : new Set(ids)
    this.write((s) => {
      for (const n of s.notifications) {
        if (n.userId === userId && !n.readAt && (!wanted || wanted.has(n.id))) n.readAt = new Date().toISOString()
      }
    })
  }

  async listAccounts(actor: User): Promise<Account[]> {
    this.guard(actor)
    const { links } = this.read()
    return demoUsers().map((u) => ({ userId: u.id, name: u.name, facultyId: links[u.id] ?? null }))
  }

  async setAccountFaculty(userId: string, facultyId: string | null, actor: User): Promise<void> {
    this.guard(actor)
    this.write((s) => {
      for (const [id, linked] of Object.entries(s.links)) if (facultyId && linked === facultyId) s.links[id] = null
      s.links[userId] = facultyId
    })
  }

  // ---------------------------------------------------------------------------

  private guard(actor: User): void {
    if (actor.role !== 'admin') throw new PermissionError()
  }

  private remove(id: string, allowed: (row: SarSubmission) => boolean, refused: string): void {
    this.write((s) => {
      const row = s.submissions.find((x) => x.id === id)
      if (!row || !allowed(row)) throw new Error(refused)
      s.submissions = s.submissions.filter((x) => x.id !== id)
      s.notifications = s.notifications.filter((n) => n.submissionId !== id)
    })
    this.blobs.delete(id)
  }

  private read(): Stored {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? (JSON.parse(raw) as Stored) : { submissions: [], notifications: [], links: demoLinks() }
  }

  /** Reads, changes and saves in one go; a throw from `change` saves nothing. */
  private write(change: (stored: Stored) => void): void {
    const stored = this.read()
    change(stored)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stored))
    this.emit()
    this.channel?.postMessage(null)
  }

  private emit(): void {
    void this.load().then((data) => {
      for (const l of this.listeners) l(data)
    })
  }
}

function note(userId: string, submissionId: string, kind: SarNotification['kind'], message: string): Note {
  return { id: crypto.randomUUID(), userId, submissionId, kind, message, readAt: null, createdAt: new Date().toISOString() }
}
