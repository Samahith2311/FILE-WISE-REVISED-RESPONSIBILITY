import type { SupabaseClient } from '@supabase/supabase-js'
import { fileProblem, mimeOf, safeFileName, type SarNode, type SarNotification, type SarSubmission } from '../lib/sar'
import type { User } from '../types'
import { PermissionError } from './Repo'
import { NOTIFICATION_LIMIT, type Account, type SarData, type SarRepo, type UploadProgress, type UploadResult } from './SarRepo'

const BUCKET = 'sar-evidence'
/** PostgREST returns at most 1000 rows per request. */
const PAGE = 1000

export const SAR_COLUMNS = {
  sar_nodes: 'code, level, parent_code, title, marks, description, uploadable, info, sort_order',
  sar_submissions:
    'id, item_code, uploaded_by, uploader_name, file_path, file_name, mime_type, size_bytes, status, remarks, reviewer_name, reviewed_at, created_at',
  sar_notifications: 'id, submission_id, kind, message, read_at, created_at',
  profiles: 'faculty_id',
}

type Row = Record<string, unknown>

function fail(error: { code?: string; message: string }): never {
  if (error.code === '42501') throw new PermissionError('You do not have permission to do that.')
  throw new Error(error.message)
}

const toNode = (r: Row): SarNode => ({
  code: r.code as string,
  level: r.level as SarNode['level'],
  parentCode: r.parent_code as string | null,
  title: r.title as string,
  marks: r.marks as number,
  description: r.description as string | null,
  uploadable: r.uploadable as boolean,
  info: r.info as string | null,
  order: r.sort_order as number,
})

const toSubmission = (r: Row): SarSubmission => ({
  id: r.id as string,
  itemCode: r.item_code as string,
  uploadedBy: r.uploaded_by as string | null,
  uploaderName: r.uploader_name as string,
  filePath: r.file_path as string,
  fileName: r.file_name as string,
  mimeType: r.mime_type as string,
  size: Number(r.size_bytes),
  status: r.status as SarSubmission['status'],
  remarks: r.remarks as string | null,
  reviewerName: r.reviewer_name as string | null,
  reviewedAt: r.reviewed_at as string | null,
  createdAt: r.created_at as string,
})

const toNotification = (r: Row): SarNotification => ({
  id: r.id as string,
  submissionId: r.submission_id as string,
  kind: r.kind as SarNotification['kind'],
  message: r.message as string,
  readAt: r.read_at as string | null,
  createdAt: r.created_at as string,
})

/**
 * SAR data in Supabase. Who may read and write what is enforced by the policies in
 * supabase/migrations (sar_*); there are no role checks to rely on here.
 */
export class SupabaseSarRepo implements SarRepo {
  /** The template changes only when sar_seed.sql is run again, so it is read once. */
  private nodes: SarNode[] | null = null

  constructor(private readonly sb: SupabaseClient) {}

  async load(): Promise<SarData> {
    const [nodes, submissions, notifications, facultyId] = await Promise.all([
      this.loadNodes(),
      this.loadSubmissions(),
      this.listNotifications(),
      this.loadFacultyId(),
    ])
    return { nodes, submissions, notifications, facultyId }
  }

  subscribe(listener: (data: SarData) => void): () => void {
    let timer: ReturnType<typeof setTimeout> | undefined
    let newest = 0
    let closed = false
    // Any change reloads: simple, and only the newest answer is used.
    const refresh = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        const seq = ++newest
        this.load().then(
          (data) => !closed && seq === newest && listener(data),
          (e) => console.error('SAR reload failed', e),
        )
      }, 100)
    }
    // A new name each time: a channel still closing under the old one would be handed back, already subscribed.
    const channel = this.sb
      .channel(`sar-${crypto.randomUUID()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sar_submissions' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sar_notifications' }, refresh)
      // Also fires after a reconnect, which covers changes missed while offline.
      .subscribe((status) => status === 'SUBSCRIBED' && refresh())
    return () => {
      closed = true
      clearTimeout(timer)
      void this.sb.removeChannel(channel)
    }
  }

  async uploadFiles(itemCode: string, files: File[], _actor: User, onProgress?: UploadProgress): Promise<UploadResult[]> {
    const results: UploadResult[] = []
    for (const [index, file] of files.entries()) {
      try {
        await this.uploadOne(itemCode, file, (fraction) => onProgress?.(index, fraction))
        results.push({ name: file.name })
      } catch (e) {
        results.push({ name: file.name, error: e instanceof Error ? e.message : String(e) })
      }
    }
    return results
  }

  async review(submissionId: string, approve: boolean, remarks: string): Promise<void> {
    const { error } = await this.sb.rpc('review_submission', { p_id: submissionId, p_approve: approve, p_remarks: remarks })
    if (error) fail(error)
  }

  async withdraw(submissionId: string): Promise<void> {
    await this.remove(submissionId, 'This file has already been reviewed, so it cannot be withdrawn.')
  }

  async deleteFile(submissionId: string): Promise<void> {
    await this.remove(submissionId, 'Not deleted: the file was not found or you do not have permission.')
  }

  async getDownloadUrl(submissionId: string): Promise<string> {
    const { data: row, error } = await this.sb.from('sar_submissions').select('file_path, file_name').eq('id', submissionId).single()
    if (error) fail(error)
    // `download` makes Storage send it as an attachment, never as a page to render.
    const signed = await this.sb.storage.from(BUCKET).createSignedUrl(row.file_path as string, 60, { download: row.file_name as string })
    if (signed.error) throw new Error(signed.error.message)
    return signed.data.signedUrl
  }

  async listNotifications(): Promise<SarNotification[]> {
    const { data, error } = await this.sb
      .from('sar_notifications')
      .select(SAR_COLUMNS.sar_notifications)
      .order('created_at', { ascending: false })
      .order('id')
      .limit(NOTIFICATION_LIMIT)
    if (error) fail(error)
    return (data as unknown as Row[]).map(toNotification)
  }

  async markRead(ids: string[] | 'all'): Promise<void> {
    if (ids !== 'all' && ids.length === 0) return
    // Row-level security keeps this to the user's own rows; the grant keeps it to read_at.
    let query = this.sb.from('sar_notifications').update({ read_at: new Date().toISOString() }).is('read_at', null)
    if (ids !== 'all') query = query.in('id', ids)
    const { error } = await query
    if (error) fail(error)
  }

  async listAccounts(): Promise<Account[]> {
    const { data, error } = await this.sb.rpc('list_accounts')
    if (error) fail(error)
    return (data as Row[]).map((r) => ({ userId: r.user_id as string, name: r.display_name as string, facultyId: r.faculty_id as string | null }))
  }

  async setAccountFaculty(userId: string, facultyId: string | null): Promise<void> {
    const { error } = await this.sb.rpc('set_profile_faculty', { p_user_id: userId, p_faculty_id: facultyId })
    if (error) fail(error)
  }

  // ---------------------------------------------------------------------------

  private async loadFacultyId(): Promise<string | null> {
    const session = await this.sb.auth.getSession()
    const userId = session.data.session?.user.id
    if (!userId) return null
    const { data, error } = await this.sb.from('profiles').select(SAR_COLUMNS.profiles).eq('user_id', userId).maybeSingle()
    if (error) fail(error)
    return (data as unknown as Row | null)?.faculty_id as string | null
  }

  private async loadNodes(): Promise<SarNode[]> {
    if (this.nodes) return this.nodes
    const { data, error } = await this.sb.from('sar_nodes').select(SAR_COLUMNS.sar_nodes).order('sort_order')
    if (error) fail(error)
    if (data.length === 0) throw new Error('The SAR template is not loaded yet. Run supabase/sar_seed.sql.')
    return (this.nodes = (data as unknown as Row[]).map(toNode))
  }

  private async loadSubmissions(): Promise<SarSubmission[]> {
    const rows: Row[] = []
    for (;;) {
      const { data, error } = await this.sb
        .from('sar_submissions')
        .select(SAR_COLUMNS.sar_submissions)
        .order('created_at', { ascending: false })
        .order('id')
        .range(rows.length, rows.length + PAGE - 1)
      if (error) fail(error)
      rows.push(...(data as unknown as Row[]))
      if (data.length < PAGE) return rows.map(toSubmission)
    }
  }

  /** Object first, then the row. If the row is refused, the object is removed again. */
  private async uploadOne(itemCode: string, file: File, onFraction: (fraction: number) => void): Promise<void> {
    const problem = fileProblem(file)
    if (problem) throw new Error(problem)
    const mime = mimeOf(file.name)!
    const id = crypto.randomUUID()
    const path = `${itemCode}/${id}/${safeFileName(file.name)}`
    await this.send(path, new Blob([file], { type: mime }), onFraction)
    const { error } = await this.sb
      .from('sar_submissions')
      .insert({ id, item_code: itemCode, file_path: path, file_name: file.name, mime_type: mime, size_bytes: file.size })
    if (error) {
      await this.sb.storage.from(BUCKET).remove([path])
      fail(error)
    }
  }

  /**
   * The same request storage-js makes for a Blob, sent with XMLHttpRequest because fetch
   * cannot report upload progress.
   */
  private async send(path: string, blob: Blob, onFraction: (fraction: number) => void): Promise<void> {
    const { data } = await this.sb.auth.getSession()
    if (!data.session) throw new Error('Sign in again to upload.')
    const form = new FormData()
    form.append('cacheControl', '3600')
    form.append('', blob)
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      const url = path.split('/').map(encodeURIComponent).join('/')
      const base = import.meta.env.VITE_SUPABASE_URL!.replace(/\/+$/, '')
      xhr.open('POST', `${base}/storage/v1/object/${BUCKET}/${url}`)
      xhr.setRequestHeader('authorization', `Bearer ${data.session!.access_token}`)
      xhr.setRequestHeader('apikey', import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY!)
      xhr.setRequestHeader('x-upsert', 'false')
      xhr.upload.onprogress = (e) => e.lengthComputable && onFraction(e.loaded / e.total)
      xhr.onerror = () => reject(new Error('Upload failed. Check your connection and try again.'))
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) return resolve()
        let message = ''
        try {
          message = (JSON.parse(xhr.responseText) as { message?: string }).message ?? ''
        } catch {
          // not JSON: use the status below
        }
        reject(new Error(message || `Upload failed (${xhr.status}).`))
      }
      xhr.send(form)
    })
  }

  /** Row first (row-level security decides), then its object. */
  private async remove(submissionId: string, refused: string): Promise<void> {
    const { data, error } = await this.sb.from('sar_submissions').delete().eq('id', submissionId).select('file_path')
    if (error) fail(error)
    const path = data[0]?.file_path as string | undefined
    if (!path) throw new Error(refused)
    const removed = await this.sb.storage.from(BUCKET).remove([path])
    if (removed.error) console.error('The record was deleted but its stored file was not', removed.error)
  }
}
