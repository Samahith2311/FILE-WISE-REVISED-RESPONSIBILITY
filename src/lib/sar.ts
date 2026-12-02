/** SAR report types and rules shared by the repos and the views. */

export type SarStatus = 'pending' | 'approved' | 'rejected'

export interface SarNode {
  code: string
  level: 'criterion' | 'section' | 'item'
  parentCode: string | null
  title: string
  marks: number
  description: string | null
  uploadable: boolean
  info: string | null
  order: number
}

export interface SarSubmission {
  id: string
  itemCode: string
  uploadedBy: string | null
  uploaderName: string
  filePath: string
  fileName: string
  mimeType: string
  size: number
  status: SarStatus
  remarks: string | null
  reviewerName: string | null
  reviewedAt: string | null
  createdAt: string
}

export interface SarNotification {
  id: string
  submissionId: string
  kind: 'submitted' | 'approved' | 'rejected'
  message: string
  readAt: string | null
  createdAt: string
}

export type ItemState = 'none' | 'pending' | 'approved' | 'rejected'

export const ITEM_STATE_LABELS: Record<ItemState, string> = {
  none: 'Not submitted',
  pending: 'On hold',
  approved: 'Approved',
  rejected: 'Rejected - re-upload needed',
}

/** On hold if any file is pending; else rejected if one is and none is approved; else approved if any is. */
export function itemState(files: Array<{ status: SarStatus }>): ItemState {
  const has = (status: SarStatus) => files.some((f) => f.status === status)
  if (has('pending')) return 'pending'
  if (has('approved')) return 'approved'
  return has('rejected') ? 'rejected' : 'none'
}

export function submissionsByItem(submissions: SarSubmission[]): Map<string, SarSubmission[]> {
  const map = new Map<string, SarSubmission[]>()
  for (const s of submissions) {
    const list = map.get(s.itemCode)
    if (list) list.push(s)
    else map.set(s.itemCode, [s])
  }
  return map
}

/** "1.1.1. Title (05)", as the template prints it. */
export function nodeHeading(node: Pick<SarNode, 'code' | 'title' | 'marks'>): string {
  return `${node.code}. ${node.title} (${marksText(node.marks)})`
}

export function marksText(marks: number): string {
  return String(marks).padStart(2, '0')
}

// The bucket (supabase/migrations/20261202000800_sar_storage.sql) enforces the same limits.
export const MAX_FILE_BYTES = 26214400

const OFFICE = 'application/vnd.openxmlformats-officedocument'
export const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: `${OFFICE}.wordprocessingml.document`,
  xls: 'application/vnd.ms-excel',
  xlsx: `${OFFICE}.spreadsheetml.sheet`,
  csv: 'text/csv',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: `${OFFICE}.presentationml.presentation`,
  txt: 'text/plain',
}

export const ACCEPT = Object.keys(MIME_BY_EXTENSION)
  .map((e) => `.${e}`)
  .join(',')

export const ALLOWED_TEXT = 'JPG, PNG, WebP, PDF, Word, Excel, CSV, PowerPoint or text files, up to 25 MB each.'

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase()
}

/** The type comes from the extension: browsers disagree on what a .csv or .docx is. */
export function mimeOf(name: string): string | undefined {
  const ext = extensionOf(name)
  return Object.hasOwn(MIME_BY_EXTENSION, ext) ? MIME_BY_EXTENSION[ext] : undefined
}

/** Why this file cannot be uploaded, or null when it can. */
export function fileProblem(file: { name: string; size: number }): string | null {
  if (!mimeOf(file.name)) return 'This file type is not allowed.'
  if (file.size > MAX_FILE_BYTES) return 'Larger than 25 MB.'
  if (file.size === 0) return 'The file is empty.'
  return null
}

/** A storage-safe name that keeps the extension. */
export function safeFileName(name: string): string {
  const ext = extensionOf(name)
  const base = name
    .slice(0, name.length - ext.length - 1)
    .normalize('NFKD')
    // Drop the accents NFKD split off, so "é" becomes "e" and not "e-".
    .replace(/\p{M}/gu, '')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
  return `${base || 'file'}.${ext}`
}

export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function dateText(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}
