import type { RealtimeChannel, RealtimePostgresChangesPayload, SupabaseClient } from '@supabase/supabase-js'
// Named import: the build keeps only this key, not the whole seed.
import { domains } from '../data/seed.json'
import { nameKey } from '../lib/faculty'
import { isAdmin } from '../lib/roles'
import { defaultFileYears, putSemesters, remarkKey, sortYears, statusKey, yearKey } from '../lib/scoring'
import type {
  AppState,
  ChecklistItem,
  CriteriaBulkPatch,
  CriterionPatch,
  DeptFile,
  Domain,
  Faculty,
  FacultyPatch,
  FilePatch,
  ItemPatch,
  ItemStatus,
  NewFileInput,
  Period,
  ReassignChange,
  Semester,
  User,
} from '../types'
import { STATE_VERSION } from './initialState'
import { ACTIVITY_LIMIT, PermissionError, type Repo, type YearToAllResult } from './Repo'
import { checkItemRemark, checkSemesters, checkYearLabel, filesToDelete, newFile, yearToDelete } from './shared'
import {
  COLUMNS,
  fileToRow,
  filePatchToRow,
  itemPatchToRow,
  toActivity,
  toCriterion,
  toFaculty,
  toFile,
  toItem,
  type ActivityRow,
  type CriterionRow,
  type FacultyRow,
  type FileRow,
  type FileYearRow,
  type ItemRow,
  type RemarkRow,
  type StatusRow,
} from './supabaseMap'

const TABLES = ['academic_years', 'faculty', 'criteria', 'files', 'checklist_items', 'item_status', 'file_remarks', 'file_years', 'activity_log'] as const
type Table = (typeof TABLES)[number]
type Row = Record<string, unknown>
/** One row change: `row` is the new row, or null for a delete (then `old` holds the primary key). */
type Change = [table: Table, row: object | null, old: object]
interface DbError {
  code?: string
  message: string
}

/** PostgREST returns at most 1000 rows per request. */
const PAGE = 1000

function fail(error: DbError): never {
  if (error.code === '42501') throw new PermissionError()
  throw new Error(error.message)
}

/**
 * Records one request as a performance measure `sb:<table>` with its row count, for the
 * DevTools Performance panel or performance.getEntriesByType('measure'). Nothing is logged.
 */
async function timed<R extends { data: unknown }>(table: Table, query: PromiseLike<R>): Promise<R> {
  const start = performance.now()
  const result = await query
  performance.measure(`sb:${table}`, { start, detail: { rows: Array.isArray(result.data) ? result.data.length : 0 } })
  return result
}

/**
 * Repo backed by Supabase. Row-level security in supabase/migrations enforces
 * "read: signed-in users, write: admin only"; the role check here only gives a
 * clearer message.
 *
 * Live updates: one realtime channel listens to postgres_changes on every table and
 * applies each row change to the cached state. Every (re)subscribe triggers a full
 * reload, which also covers changes missed while offline or during a channel error.
 * Events are queued and applied together on the emit timer (or when the state is next
 * read), so a burst of a thousand costs one copy of each map, not a thousand.
 *
 * Writes update the cache only after Supabase returns the saved row. Bulk actions
 * run as Postgres functions (one transaction each) and are followed by a reload.
 *
 * Each write is one request. Database triggers add its activity_log row in the same
 * transaction (supabase/migrations/20261126001700_activity_triggers.sql); the row
 * reaches the cache through realtime like any other change.
 */
export class SupabaseRepo implements Repo {
  private state: AppState | null = null
  private loading: Promise<AppState> | null = null
  private channel: RealtimeChannel | null = null
  private readonly listeners = new Set<(state: AppState) => void>()
  /** Bumped on sign-out; results of fetches started before that are dropped. */
  private epoch = 0
  /** Only the newest fetch may replace the state. */
  private fetchSeq = 0
  /** Realtime changes received while a fetch runs, replayed onto its result. */
  private buffer: Change[] | null = null
  /** Changes not yet applied to the state, in the order they arrived. */
  private queue: Change[] = []
  private emitTimer: ReturnType<typeof setTimeout> | null = null

  constructor(private readonly sb: SupabaseClient) {
    // Sign-out closes the realtime channel and drops the cached data.
    sb.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') setTimeout(() => void this.close(), 0)
    })
  }

  load(): Promise<AppState> {
    this.openChannel()
    this.flush()
    if (this.state) return Promise.resolve(this.state)
    if (!this.loading) {
      const epoch = this.epoch
      const run = async (): Promise<AppState> => {
        // A newer fetch (e.g. the reload on SUBSCRIBED) may supersede ours; wait for a state.
        while (!this.state && epoch === this.epoch) await this.snapshot()
        this.flush()
        if (!this.state) throw new Error('Signed out.')
        return this.state
      }
      const start = performance.now()
      const loading: Promise<AppState> = run().finally(() => {
        performance.measure('sb:load', { start })
        if (this.loading === loading) this.loading = null
      })
      this.loading = loading
    }
    return this.loading
  }

  subscribe(listener: (state: AppState) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  async updateFile(fileId: string, patch: FilePatch, actor: User, notify: boolean): Promise<void> {
    const keys = Object.keys(patch) as Array<keyof FilePatch>
    if (keys.length === 0) return
    this.guard(actor)
    // A plain update sends no email; only the RPC turns notification on for its transaction.
    const row = await this.one<FileRow>(
      notify
        ? this.sb.rpc('update_file_notify', { p_file_id: fileId, p_patch: filePatchToRow(patch) })
        : this.sb.from('files').update({ ...filePatchToRow(patch), updated_at: new Date().toISOString() }).eq('id', fileId).select(),
    )
    this.apply('files', row)
  }

  async setStatus(itemId: string, period: Period, status: ItemStatus, actor: User): Promise<void> {
    this.guard(actor)
    const { data } = await this.sb.auth.getSession()
    const row = await this.one<StatusRow>(
      this.sb
        .from('item_status')
        .upsert(
          { item_id: itemId, ay: period.ay, sem: period.sem, status, updated_at: new Date().toISOString(), updated_by: data.session?.user.id ?? null },
          { onConflict: 'item_id,ay,sem' },
        )
        .select(),
    )
    this.apply('item_status', row)
  }

  async setItemRemark(itemId: string, period: Period, remark: string, actor: User): Promise<void> {
    this.guard(actor)
    const text = checkItemRemark(remark)
    const { data } = await this.sb.auth.getSession()
    const stamp = { updated_at: new Date().toISOString(), updated_by: data.session?.user.id ?? null }
    const where = { item_id: itemId, ay: period.ay, sem: period.sem }
    if (!text) {
      // Clearing updates an existing row only, so no status row is created just to say "no remark".
      const { data: rows, error } = await this.sb.from('item_status').update({ remark: null, ...stamp }).match(where).select()
      if (error) fail(error)
      for (const row of (rows ?? []) as StatusRow[]) this.apply('item_status', row)
      return
    }
    // Only these columns are sent: an existing row keeps its status, a new one starts as Not completed.
    const row = await this.one<StatusRow>(
      this.sb.from('item_status').upsert({ ...where, remark: text, ...stamp }, { onConflict: 'item_id,ay,sem' }).select(),
    )
    this.apply('item_status', row)
  }

  async setRemark(fileId: string, period: Period, remark: string, actor: User): Promise<void> {
    this.guard(actor)
    const text = remark.trim()
    if (!text) {
      // Clearing a remark deletes its row; clearing one that is not there does nothing.
      const { data, error } = await this.sb.from('file_remarks').delete().eq('file_id', fileId).eq('ay', period.ay).eq('sem', period.sem).select()
      if (error) fail(error)
      for (const row of (data ?? []) as RemarkRow[]) this.apply('file_remarks', null, row)
      return
    }
    const { data } = await this.sb.auth.getSession()
    const row = await this.one<RemarkRow>(
      this.sb
        .from('file_remarks')
        .upsert(
          { file_id: fileId, ay: period.ay, sem: period.sem, remark: text, updated_at: new Date().toISOString(), updated_by: data.session?.user.id ?? null },
          { onConflict: 'file_id,ay,sem' },
        )
        .select(),
    )
    this.apply('file_remarks', row)
  }

  async addItem(fileId: string, label: string, actor: User): Promise<ChecklistItem> {
    this.guard(actor)
    const file = this.requireFile(fileId)
    if (file.container) throw new Error(`${file.code} is a container and has no checklist.`)
    const order = Math.max(0, ...this.cached().items.filter((i) => i.fileId === fileId).map((i) => i.order)) + 1
    const row = await this.one<ItemRow>(
      this.sb
        .from('checklist_items')
        .insert({ id: `${file.code}-${crypto.randomUUID().slice(0, 8)}`, file_id: fileId, sort_order: order, label: label.trim() })
        .select(),
    )
    this.apply('checklist_items', row)
    return toItem(row)
  }

  async updateItem(itemId: string, patch: ItemPatch, actor: User): Promise<void> {
    this.guard(actor)
    const row = await this.one<ItemRow>(this.sb.from('checklist_items').update(itemPatchToRow(patch)).eq('id', itemId).select())
    this.apply('checklist_items', row)
  }

  async deleteItem(itemId: string, actor: User): Promise<void> {
    this.guard(actor)
    const row = await this.one<ItemRow>(this.sb.from('checklist_items').delete().eq('id', itemId).select())
    this.apply('checklist_items', null, row)
  }

  async addFile(input: NewFileInput, actor: User): Promise<DeptFile> {
    this.guard(actor)
    const file = newFile(input, this.cached().files)
    const row = await this.one<FileRow>(this.sb.from('files').insert(fileToRow(file)).select())
    this.apply('files', row)
    // Two requests, so one log row for the file and one for its years.
    const years = defaultFileYears()
    await this.ensureYears(years)
    const rows = await this.many<FileYearRow>(this.sb.from('file_years').insert(years.map((ay) => ({ file_id: file.id, ay }))).select())
    for (const r of rows) this.apply('file_years', r)
    return toFile(row)
  }

  async deleteFile(fileId: string, actor: User): Promise<void> {
    this.guard(actor)
    const file = this.requireFile(fileId)
    if (file.container) throw new Error(`${file.code} holds the ${file.container} files and cannot be deleted.`)
    const row = await this.one<FileRow>(this.sb.from('files').delete().eq('id', fileId).select())
    this.apply('files', null, row)
  }

  async deleteFiles(fileIds: string[], actor: User): Promise<number> {
    this.guard(actor)
    filesToDelete(this.cached().files, fileIds) // the same refusals as the database, before the request
    const { data, error } = await this.sb.rpc('delete_files', { p_file_ids: fileIds })
    if (error) fail(error)
    await this.reload()
    return data as number
  }

  async addYearToAllFiles(ay: string, semesters: Semester[], actor: User): Promise<YearToAllResult> {
    this.guard(actor)
    const year = checkYearLabel(ay, this.cached().academicYears)
    const { data, error } = await this.sb.rpc('add_year_to_all_files', { p_ay: year, p_semesters: checkSemesters(semesters) })
    if (error) fail(error)
    await this.reload()
    return data as YearToAllResult
  }

  async deleteYearFromAllFiles(ay: string, actor: User): Promise<number> {
    this.guard(actor)
    const { year } = yearToDelete(this.cached(), ay) // the same refusals as the database, before the request
    const { data, error } = await this.sb.rpc('delete_year_from_all_files', { p_ay: year })
    if (error) fail(error)
    await this.reload()
    return data as number
  }

  async removeFileYear(fileId: string, ay: string, actor: User): Promise<void> {
    this.guard(actor)
    const row = await this.one<FileYearRow>(this.sb.from('file_years').delete().eq('file_id', fileId).eq('ay', ay).select())
    this.apply('file_years', null, row)
  }

  async addFaculty(name: string, designation: string, actor: User): Promise<Faculty> {
    this.guard(actor)
    const clean = name.trim()
    if (!clean) throw new Error('Enter a name.')
    if (this.cached().faculty.some((f) => nameKey(f.name) === nameKey(clean))) throw new Error(`${clean} is already in the faculty list.`)
    const row = await this.one<FacultyRow>(this.sb.from('faculty').insert({ name: clean, designation: designation.trim() }).select())
    this.apply('faculty', row)
    return toFaculty(row)
  }

  async updateFaculty(facultyId: string, patch: FacultyPatch, actor: User): Promise<void> {
    this.guard(actor)
    const row = await this.one<FacultyRow>(this.sb.from('faculty').update(patch).eq('id', facultyId).select())
    this.apply('faculty', row)
  }

  async renameFaculty(facultyId: string, newName: string, actor: User): Promise<void> {
    await this.rpc(actor, 'rename_faculty', { p_faculty_id: facultyId, p_new_name: newName })
  }

  async reassignFaculty(changes: ReassignChange[], recordPrevious: boolean, actor: User, notify: boolean): Promise<void> {
    await this.rpc(actor, 'reassign_faculty', { p_changes: changes, p_record_previous: recordPrevious, p_notify: notify })
  }

  async updateCriterion(criterionId: string, patch: CriterionPatch, actor: User, notify: boolean): Promise<void> {
    this.guard(actor)
    const row = await this.one<CriterionRow>(
      notify
        ? this.sb.rpc('update_criterion_notify', { p_criterion_id: criterionId, p_title: patch.title ?? null, p_coordinator: patch.coordinator ?? null })
        : this.sb
            .from('criteria')
            .update({
              ...(patch.title !== undefined && { title: patch.title.trim() }),
              ...(patch.coordinator !== undefined && { coordinator: patch.coordinator.trim() }),
            })
            .eq('id', criterionId)
            .select(),
    )
    this.apply('criteria', row)
  }

  async bulkUpdateFileCriteria(fileIds: string[], patch: CriteriaBulkPatch, actor: User, notify: boolean): Promise<void> {
    await this.rpc(actor, 'bulk_update_file_criteria', { p_file_ids: fileIds, p_patch: patch, p_notify: notify })
  }

  // ---------------------------------------------------------------------------

  private guard(actor: User): void {
    if (!isAdmin(actor.role)) throw new PermissionError()
  }

  private cached(): AppState {
    this.flush()
    if (!this.state) throw new Error('Data is not loaded yet.')
    return this.state
  }

  private requireFile(fileId: string): DeptFile {
    const file = this.cached().files.find((f) => f.id === fileId)
    if (!file) throw new Error(`File ${fileId} not found.`)
    return file
  }

  /** Adds the years the catalogue lacks, in one request. */
  private async ensureYears(years: string[]): Promise<void> {
    const missing = years.filter((y) => !this.cached().academicYears.includes(y))
    if (missing.length === 0) return
    const rows = await this.many<{ ay: string }>(
      this.sb.from('academic_years').upsert(missing.map((ay) => ({ ay })), { onConflict: 'ay', ignoreDuplicates: true }).select(),
    )
    for (const r of rows) this.apply('academic_years', r)
  }

  /** Runs one write and returns the saved row. No row back means RLS hid it or it was gone. */
  private async one<T>(query: PromiseLike<{ data: T[] | null; error: DbError | null }>): Promise<T> {
    const row = (await this.many(query))[0]
    if (!row) throw new Error('Not saved: the record was not found or you do not have permission.')
    return row
  }

  /** Runs one write and returns every saved row. */
  private async many<T>(query: PromiseLike<{ data: T[] | null; error: DbError | null }>): Promise<T[]> {
    const { data, error } = await query
    if (error) fail(error)
    return data ?? []
  }

  /** Bulk actions: one Postgres transaction each (which also writes the log), then a full reload. */
  private async rpc(actor: User, fn: string, args: Record<string, unknown>): Promise<void> {
    this.guard(actor)
    const { error } = await this.sb.rpc(fn, args)
    if (error) fail(error)
    await this.reload()
  }

  private async fetchAll(): Promise<AppState> {
    const [years, faculty, criteria, files, items, statuses, remarks, fileYearRows, activity] = await Promise.all([
      this.all<{ ay: string }>('academic_years', ['ay']),
      this.all<FacultyRow>('faculty', ['name']),
      this.all<CriterionRow>('criteria', ['id']),
      this.all<FileRow>('files', ['sort_order', 'id']),
      this.all<ItemRow>('checklist_items', ['file_id', 'sort_order', 'id']),
      this.all<StatusRow>('item_status', ['item_id', 'ay', 'sem']),
      this.all<RemarkRow>('file_remarks', ['file_id', 'ay', 'sem']),
      this.all<FileYearRow>('file_years', ['file_id', 'ay']),
      timed('activity_log', this.sb.from('activity_log').select(COLUMNS.activity_log).order('at', { ascending: false }).order('id', { ascending: false }).limit(ACTIVITY_LIMIT)),
    ])
    if (activity.error) fail(activity.error)
    const statusMap: Record<string, ItemStatus> = {}
    const itemRemarks: Record<string, string> = {}
    for (const r of statuses) {
      const k = statusKey(r.item_id, { ay: r.ay, sem: r.sem })
      statusMap[k] = r.status
      if (r.remark) itemRemarks[k] = r.remark
    }
    const remarkMap: Record<string, string> = {}
    for (const r of remarks) remarkMap[remarkKey(r.file_id, { ay: r.ay, sem: r.sem })] = r.remark
    const fileYears: Record<string, string[]> = {}
    const fileYearSemesters: Record<string, Semester[]> = {}
    for (const r of fileYearRows) {
      ;(fileYears[r.file_id] ??= []).push(r.ay)
      putSemesters(fileYearSemesters, r.file_id, r.ay, r.semesters)
    }
    for (const id in fileYears) fileYears[id] = sortYears(fileYears[id]!)
    return {
      version: STATE_VERSION,
      academicYears: sortYears(years.map((y) => y.ay)),
      fileYears,
      fileYearSemesters,
      domains: domains as Domain[],
      files: files.map(toFile),
      items: items.map(toItem),
      faculty: faculty.map(toFaculty),
      criteria: criteria.map(toCriterion).sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1))),
      statuses: statusMap,
      remarks: remarkMap,
      itemRemarks,
      activity: ((activity.data ?? []) as ActivityRow[]).map(toActivity),
    }
  }

  /**
   * Pages until the exact total (counted with the first page) is reached, so a table that
   * fits one page costs one request, and a project max_rows below PAGE cannot cut the
   * data short. An empty page also ends it, in case rows were deleted meanwhile.
   */
  private async all<T>(table: Table, order: string[]): Promise<T[]> {
    const rows: T[] = []
    let total: number | null = null
    for (;;) {
      let query = this.sb.from(table).select(COLUMNS[table], rows.length === 0 ? { count: 'exact' } : undefined)
      for (const column of order) query = query.order(column)
      const { data, error, count } = await timed(table, query.range(rows.length, rows.length + PAGE - 1))
      if (error) fail(error)
      total ??= count
      rows.push(...(data as unknown as T[]))
      if (data.length === 0 || (total !== null && rows.length >= total)) return rows
    }
  }

  /**
   * Fetches everything and makes it the state, then replays realtime changes that
   * arrived meanwhile (each carries the full new row, so replaying in order is safe).
   * Returns null when a newer fetch or a sign-out made this result stale.
   */
  private async snapshot(): Promise<AppState | null> {
    const seq = ++this.fetchSeq
    const epoch = this.epoch
    this.buffer ??= []
    try {
      const fresh = await this.fetchAll()
      if (seq !== this.fetchSeq || epoch !== this.epoch) return null
      const events = this.buffer ?? []
      this.buffer = null
      this.queue = [] // meant for the replaced state: what the fetch missed is in the buffer
      this.state = changeAll(fresh, events)
      return this.state
    } catch (e) {
      if (seq === this.fetchSeq) this.buffer = null
      throw e
    }
  }

  private async reload(): Promise<void> {
    try {
      if (await this.snapshot()) this.emit()
    } catch (e) {
      console.error('Reload from Supabase failed', e)
    }
  }

  private openChannel(): void {
    if (this.channel) return
    let channel = this.sb.channel('dept-files')
    for (const table of TABLES) {
      channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, (p: RealtimePostgresChangesPayload<Row>) =>
        p.eventType === 'DELETE' ? this.receive(table, null, p.old) : this.receive(table, p.new),
      )
    }
    this.channel = channel.subscribe((status) => {
      // Fires again after every reconnect. CHANNEL_ERROR and TIMED_OUT are retried by
      // supabase-js; the reload then runs on the next SUBSCRIBED.
      if (status !== 'SUBSCRIBED') return
      // During the first load, reload after it: starting now would discard the fetch in
      // flight and keep the screen empty until a later one finishes.
      const reload = () => (this.channel === channel ? this.reload() : undefined)
      void (this.loading ? this.loading.then(reload, reload) : reload())
    })
  }

  private async close(): Promise<void> {
    const channel = this.channel
    this.epoch++
    this.fetchSeq++
    this.channel = null
    this.state = null
    this.loading = null
    this.buffer = null
    this.queue = []
    if (channel) await this.sb.removeChannel(channel)
  }

  /** A write this browser made and the database confirmed: in the cached state at once. */
  private apply(table: Table, row: object | null, old: object = {}): void {
    this.receive(table, row, old)
    this.flush()
  }

  /** Queues one change (a realtime event, or a write on its way through apply) and notifies listeners soon. */
  private receive(table: Table, row: object | null, old: object = {}): void {
    this.buffer?.push([table, row, old])
    if (!this.state) return
    this.queue.push([table, row, old])
    this.scheduleEmit()
  }

  /** Applies everything queued to the cached state in one pass. */
  private flush(): void {
    if (!this.state || this.queue.length === 0) return
    this.state = changeAll(this.state, this.queue)
    this.queue = []
  }

  /** Coalesces bursts of events (bulk actions, imports) into one render. */
  private scheduleEmit(): void {
    this.emitTimer ??= setTimeout(() => {
      this.emitTimer = null
      this.emit()
    }, 30)
  }

  private emit(): void {
    this.flush()
    const s = this.state
    if (s) for (const l of this.listeners) l(s)
  }
}

/** Returns the state with the changes applied in order. `s` and its maps are left as they were. */
function changeAll(s: AppState, changes: Change[]): AppState {
  const owned = new Set<object>()
  return changes.reduce((state, c) => change(state, c, owned), s)
}

/** The map itself if this pass already copied it (nobody else holds it yet), else a copy. */
function own<T extends object>(map: T, owned: Set<object>): T {
  if (owned.has(map)) return map
  const copy = { ...map }
  owned.add(copy)
  return copy
}

/** Returns the state with one row change applied. Applying a change twice is harmless. */
function change(s: AppState, [table, row, old]: Change, owned: Set<object>): AppState {
  const key = (row ?? old) as Row
  const id = String(key.id)
  let next: AppState
  switch (table) {
    case 'files': {
      const files = replaceById(s.files, row && toFile(row as unknown as FileRow), id).sort((a, b) => a.order - b.order)
      const gone = row ? [] : s.items.filter((i) => i.fileId === id).map((i) => i.id)
      next = {
        ...s,
        files,
        items: row ? s.items : s.items.filter((i) => i.fileId !== id),
        statuses: dropStatuses(s.statuses, gone, owned),
        itemRemarks: dropStatuses(s.itemRemarks, gone, owned),
        remarks: row ? s.remarks : drop(s.remarks, (k) => k.startsWith(`${id}|`), owned),
        fileYears: row ? s.fileYears : drop(s.fileYears, (k) => k === id, owned),
        fileYearSemesters: row ? s.fileYearSemesters : drop(s.fileYearSemesters, (k) => k.startsWith(`${id}|`), owned),
      }
      break
    }
    case 'checklist_items': {
      const items = replaceById(s.items, row && toItem(row as unknown as ItemRow), id).sort((a, b) => a.order - b.order)
      next = {
        ...s,
        items,
        statuses: row ? s.statuses : dropStatuses(s.statuses, [id], owned),
        itemRemarks: row ? s.itemRemarks : dropStatuses(s.itemRemarks, [id], owned),
      }
      break
    }
    case 'faculty':
      next = { ...s, faculty: replaceById(s.faculty, row && toFaculty(row as unknown as FacultyRow), id).sort((a, b) => a.name.localeCompare(b.name)) }
      break
    case 'criteria':
      next = {
        ...s,
        criteria: replaceById(s.criteria, row && toCriterion(row as unknown as CriterionRow), id).sort(
          (a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)),
        ),
      }
      break
    case 'item_status': {
      const k = statusKey(String(key.item_id), { ay: String(key.ay), sem: key.sem as Semester })
      const r = row as StatusRow | null
      const statuses = own(s.statuses, owned)
      const itemRemarks = own(s.itemRemarks, owned)
      if (r) statuses[k] = r.status
      else delete statuses[k]
      if (r?.remark) itemRemarks[k] = r.remark
      else delete itemRemarks[k]
      next = { ...s, statuses, itemRemarks }
      break
    }
    case 'file_remarks': {
      const k = remarkKey(String(key.file_id), { ay: String(key.ay), sem: key.sem as Semester })
      const remarks = own(s.remarks, owned)
      if (row) remarks[k] = (row as RemarkRow).remark
      else delete remarks[k]
      next = { ...s, remarks }
      break
    }
    case 'file_years': {
      const fileId = String(key.file_id)
      const ay = String(key.ay)
      const rest = (s.fileYears[fileId] ?? []).filter((y) => y !== ay)
      const fileYears = own(s.fileYears, owned)
      fileYears[fileId] = row ? sortYears([...rest, ay]) : rest
      const fileYearSemesters = own(s.fileYearSemesters, owned)
      if (row) putSemesters(fileYearSemesters, fileId, ay, (row as FileYearRow).semesters)
      else delete fileYearSemesters[yearKey(fileId, ay)]
      next = { ...s, fileYears, fileYearSemesters }
      break
    }
    case 'academic_years': {
      const ay = String(key.ay)
      const rest = s.academicYears.filter((y) => y !== ay)
      next = { ...s, academicYears: row ? sortYears([...rest, ay]) : rest }
      break
    }
    case 'activity_log': {
      const entry = row && toActivity(row as unknown as ActivityRow)
      const rest = s.activity.filter((a) => a.id !== id)
      next = { ...s, activity: entry ? [entry, ...rest].sort((a, b) => b.at.localeCompare(a.at)).slice(0, ACTIVITY_LIMIT) : rest }
      break
    }
  }
  return next
}

function replaceById<T extends { id: string }>(list: T[], item: T | null, id: string): T[] {
  const rest = list.filter((x) => x.id !== id)
  return item ? [...rest, item] : rest
}

/** Removes the keys `gone` matches. The map is copied only if there is something to remove. */
function drop<T>(map: Record<string, T>, gone: (key: string) => boolean, owned: Set<object>): Record<string, T> {
  const keys = Object.keys(map).filter(gone)
  if (keys.length === 0) return map
  const copy = own(map, owned)
  for (const k of keys) delete copy[k]
  return copy
}

/** Drops the entries (statuses or item remarks) of deleted items. */
function dropStatuses<T>(map: Record<string, T>, itemIds: string[], owned: Set<object>): Record<string, T> {
  if (itemIds.length === 0) return map
  const ids = new Set(itemIds)
  return drop(map, (k) => ids.has(k.split('|')[0] ?? ''), owned)
}
