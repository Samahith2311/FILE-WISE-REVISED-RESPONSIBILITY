import type {
  AppState,
  ChecklistItem,
  CriteriaBulkPatch,
  CriterionPatch,
  DeptFile,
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

/** What Add year (to every file) did: how many files gained the year, and how many already had it. */
export interface YearToAllResult {
  added: number
  skipped: number
}

/** The activity log keeps at most this many entries, newest first. */
export const ACTIVITY_LIMIT = 500

export class PermissionError extends Error {
  constructor(message = 'Only the admin can make changes.') {
    super(message)
    this.name = 'PermissionError'
  }
}

/**
 * Every read and write in the app goes through this interface.
 *
 * LocalRepo implements it today (localStorage + BroadcastChannel). A SupabaseRepo
 * can replace it later without touching any component: see src/repo/index.ts.
 *
 * Each write takes the acting user. Implementations must refuse writes from
 * non-admins (LocalRepo checks the role; Supabase enforces it with row-level security)
 * and append an entry to the activity log.
 */
export interface Repo {
  /** Returns the full current state. */
  load(): Promise<AppState>
  /** Calls `listener` with the new state after any change, from this tab or another. Returns an unsubscribe function. */
  subscribe(listener: (state: AppState) => void): () => void

  /**
   * `notify` emails the people this change adds or removes; without it the change is silent.
   * Never stored. Local mode sends no email and ignores it.
   */
  updateFile(fileId: string, patch: FilePatch, actor: User, notify: boolean): Promise<void>
  setStatus(itemId: string, period: Period, status: ItemStatus, actor: User): Promise<void>
  /** Sets the remark on a file for one period. An empty remark (after trimming) removes it. */
  setRemark(fileId: string, period: Period, remark: string, actor: User): Promise<void>
  /** Sets the remark on one checklist item for one period (at most 500 characters). An empty remark removes it. */
  setItemRemark(itemId: string, period: Period, remark: string, actor: User): Promise<void>
  addItem(fileId: string, label: string, actor: User): Promise<ChecklistItem>
  updateItem(itemId: string, patch: ItemPatch, actor: User): Promise<void>
  deleteItem(itemId: string, actor: User): Promise<void>

  // Admin housekeeping (Phase 5).
  addFile(input: NewFileInput, actor: User): Promise<DeptFile>
  deleteFile(fileId: string, actor: User): Promise<void>
  /**
   * Deletes the files with their items, statuses, remarks and years, all or none, with one log
   * entry. Refused if any is a container (D13) or not found. Returns how many were deleted.
   */
  deleteFiles(fileIds: string[], actor: User): Promise<number>
  /**
   * Adds one year, tracked in the given semesters (Odd, Even or both), to every file that has
   * years (all but containers), in one atomic step with one log entry. An existing year
   * (checkYearLabel) fills only the files that lack it; files that have it are skipped. When
   * none gains it, nothing changes and nothing is logged. Returns how many gained it and
   * were skipped.
   */
  addYearToAllFiles(ay: string, semesters: Semester[], actor: User): Promise<YearToAllResult>
  /**
   * Deletes one year (yearToDelete) from the catalogue and every file, with its statuses, item
   * remarks and file remarks, in one atomic step with one log entry. Containers are untouched;
   * a file may be left with no years. Returns how many files had the year.
   */
  deleteYearFromAllFiles(ay: string, actor: User): Promise<number>
  /** Removes a year from one file's list. Its statuses and remarks are kept but no longer count. */
  removeFileYear(fileId: string, ay: string, actor: User): Promise<void>

  // Faculty and criteria. The bulk actions must apply all of their changes or none.
  addFaculty(name: string, designation: string, actor: User): Promise<Faculty>
  updateFaculty(facultyId: string, patch: FacultyPatch, actor: User): Promise<void>
  /** Renames the person in the faculty list and in every file and criterion that names them. */
  renameFaculty(facultyId: string, newName: string, actor: User): Promise<void>
  /** Applies the ticked changes. With recordPrevious, each old maintainer becomes the previous maintainer. */
  /** `notify`: as on updateFile, here and on the two below. */
  reassignFaculty(changes: ReassignChange[], recordPrevious: boolean, actor: User, notify: boolean): Promise<void>
  updateCriterion(criterionId: string, patch: CriterionPatch, actor: User, notify: boolean): Promise<void>
  bulkUpdateFileCriteria(fileIds: string[], patch: CriteriaBulkPatch, actor: User, notify: boolean): Promise<void>
}
