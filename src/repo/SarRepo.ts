import type { SarNode, SarNotification, SarSubmission } from '../lib/sar'
import type { User } from '../types'

/** The newest notifications loaded and counted. */
export const NOTIFICATION_LIMIT = 100

export interface SarData {
  nodes: SarNode[]
  /** Newest first. Only what the signed-in user may read. */
  submissions: SarSubmission[]
  /** The signed-in user's own, newest first, at most NOTIFICATION_LIMIT. */
  notifications: SarNotification[]
  /** The faculty member the signed-in account is linked to, or null. */
  facultyId: string | null
}

/** One sign-in account, for the admin's picker in the Faculty view. */
export interface Account {
  userId: string
  name: string
  facultyId: string | null
}

export interface UploadResult {
  name: string
  /** Set when this file was not saved. */
  error?: string
}

/** `index` counts the files being sent; `fraction` is 0 to 1 of that file. */
export type UploadProgress = (index: number, fraction: number) => void

/**
 * Everything the SAR report and the notifications read and write. Separate from Repo.
 * SupabaseSarRepo relies on row-level security; LocalSarRepo mimics it for the demo.
 */
export interface SarRepo {
  load(): Promise<SarData>
  /** Calls `listener` with fresh data after any change, from this tab or another. Returns an unsubscribe function. */
  subscribe(listener: (data: SarData) => void): () => void
  /** Sends the files one by one. A file that fails does not stop the others. */
  uploadFiles(itemCode: string, files: File[], actor: User, onProgress?: UploadProgress): Promise<UploadResult[]>
  /** Admin only. Rejecting needs remarks. */
  review(submissionId: string, approve: boolean, remarks: string, actor: User): Promise<void>
  /** The uploader takes back a file that is still waiting for review. */
  withdraw(submissionId: string, actor: User): Promise<void>
  /** Admin only. */
  deleteFile(submissionId: string, actor: User): Promise<void>
  /** A link that works for 60 seconds. */
  getDownloadUrl(submissionId: string): Promise<string>
  listNotifications(): Promise<SarNotification[]>
  markRead(ids: string[] | 'all'): Promise<void>
  /** Admin only. */
  listAccounts(actor: User): Promise<Account[]>
  /** Admin only. Links an account to a faculty member, or unlinks it with null. */
  setAccountFaculty(userId: string, facultyId: string | null, actor: User): Promise<void>
}
