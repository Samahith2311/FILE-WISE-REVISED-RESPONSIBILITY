import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { auth } from './auth'
import { isAdmin } from './lib/roles'
import { currentPeriod, filesByDomain, itemsByFile, scoreCache, type ScoreCache, type Scores } from './lib/scoring'
import { repo, type YearToAllResult } from './repo'
import type {
  AppState,
  ChecklistItem,
  CriteriaBulkPatch,
  CriterionPatch,
  DeptFile,
  DomainId,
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
} from './types'

export interface Actions {
  /** Resolves true when saved. `notify` emails the people the change adds or removes (see Repo). */
  updateFile(fileId: string, patch: FilePatch, notify: boolean): Promise<boolean>
  setStatus(itemId: string, period: Period, status: ItemStatus): Promise<void>
  /** Resolves true when saved. An empty remark removes it. */
  setRemark(fileId: string, period: Period, remark: string): Promise<boolean>
  setItemRemark(itemId: string, period: Period, remark: string): Promise<boolean>
  addItem(fileId: string, label: string): Promise<ChecklistItem | undefined>
  /** Resolves true when saved. */
  updateItem(itemId: string, patch: ItemPatch): Promise<boolean>
  /** Resolves true when deleted. */
  deleteItem(itemId: string): Promise<boolean>
  addFile(input: NewFileInput): Promise<DeptFile | undefined>
  deleteFile(fileId: string): Promise<void>
  /** Deletes the files, all or none; resolves to how many, or undefined if it failed (the error is shown). */
  deleteFiles(fileIds: string[]): Promise<number | undefined>
  /** Resolves true when saved. */
  /** Resolves true when removed. */
  removeFileYear(fileId: string, ay: string): Promise<boolean>
  /** Adds the year, with the chosen semesters, to every file that has years; undefined if it failed (the error is shown). */
  addYearToAllFiles(ay: string, semesters: Semester[]): Promise<YearToAllResult | undefined>
  /** Deletes the year from every file; resolves to how many files had it, or undefined if it failed (the error is shown). */
  deleteYearFromAllFiles(ay: string): Promise<number | undefined>
  addFaculty(name: string, designation: string): Promise<Faculty | undefined>
  updateFaculty(facultyId: string, patch: FacultyPatch): Promise<boolean>
  renameFaculty(facultyId: string, newName: string): Promise<boolean>
  reassignFaculty(changes: ReassignChange[], recordPrevious: boolean, notify: boolean): Promise<boolean>
  updateCriterion(criterionId: string, patch: CriterionPatch, notify: boolean): Promise<boolean>
  bulkUpdateFileCriteria(fileIds: string[], patch: CriteriaBulkPatch, notify: boolean): Promise<boolean>
}

interface Store {
  state: AppState | null
  user: User | null
  isAdmin: boolean
  /** The academic year and semester that contain today. */
  currentPeriod: Period
  /** Scores for one period, or 'all' for each file's total across its years. Computed once per state. Null until data is loaded. */
  scoresFor(period: Period | 'all'): Scores | null
  /** Lookups built once per change, so no row filters the whole list. */
  filesIn: Map<DomainId, DeptFile[]>
  itemsOf: Map<string, ChecklistItem[]>
  error: string | null
  clearError(): void
  actions: Actions
  signIn(username: string, password: string): Promise<void>
  signOut(): Promise<void>
}

const StoreContext = createContext<Store | null>(null)

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState | null>(null)
  const [user, setUser] = useState<User | null>(() => auth.current())
  const [error, setError] = useState<string | null>(null)

  // Live data for the signed-in user: initial load, then every change from anywhere.
  // Loaded per sign-in because Supabase only returns rows to signed-in users.
  const userId = user?.id
  useEffect(() => {
    if (!userId) {
      setState(null)
      return
    }
    let alive = true
    const off = repo.subscribe((s) => alive && setState(s))
    repo.load().then((s) => alive && setState(s), (e) => alive && setError(message(e)))
    return () => {
      alive = false
      off()
    }
  }, [userId])

  useEffect(
    () =>
      auth.onChange((u) => {
        setUser(u)
        setError(null)
      }),
    [],
  )

  const current = useMemo(() => currentPeriod(), [])
  // The previous cache lets a change rescore only the files it touched.
  const lastCache = useRef<ScoreCache | null>(null)
  const cache = useMemo(() => (lastCache.current = state ? scoreCache(state, current, lastCache.current) : null), [state, current])
  const filesIn = useMemo(() => filesByDomain(state?.files ?? []), [state?.files])
  const itemsOf = useMemo(() => itemsByFile(state?.items ?? []), [state?.items])

  const run = useCallback(async <T,>(fn: (actor: User) => Promise<T>): Promise<T | undefined> => {
    if (!user) {
      setError('Sign in first.')
      return undefined
    }
    try {
      return await fn(user)
    } catch (e) {
      setError(message(e))
      return undefined
    }
  }, [user])

  const actions = useMemo<Actions>(
    () => ({
      updateFile: async (id, patch, notify) => (await run((u) => repo.updateFile(id, patch, u, notify).then(() => true))) ?? false,
      setStatus: (itemId, period, status) => run((u) => repo.setStatus(itemId, period, status, u)),
      setRemark: async (fileId, period, remark) =>
        (await run((u) => repo.setRemark(fileId, period, remark, u).then(() => true))) ?? false,
      setItemRemark: async (itemId, period, remark) =>
        (await run((u) => repo.setItemRemark(itemId, period, remark, u).then(() => true))) ?? false,
      addItem: (fileId, label) => run((u) => repo.addItem(fileId, label, u)),
      updateItem: async (id, patch) => (await run((u) => repo.updateItem(id, patch, u).then(() => true))) ?? false,
      deleteItem: async (id) => (await run((u) => repo.deleteItem(id, u).then(() => true))) ?? false,
      addFile: (input) => run((u) => repo.addFile(input, u)),
      deleteFile: (id) => run((u) => repo.deleteFile(id, u)),
      deleteFiles: (ids) => run((u) => repo.deleteFiles(ids, u)),
      removeFileYear: async (fileId, ay) => (await run((u) => repo.removeFileYear(fileId, ay, u).then(() => true))) ?? false,
      addYearToAllFiles: (ay, semesters) => run((u) => repo.addYearToAllFiles(ay, semesters, u)),
      deleteYearFromAllFiles: (ay) => run((u) => repo.deleteYearFromAllFiles(ay, u)),
      addFaculty: (name, designation) => run((u) => repo.addFaculty(name, designation, u)),
      updateFaculty: async (id, patch) => (await run((u) => repo.updateFaculty(id, patch, u).then(() => true))) ?? false,
      renameFaculty: async (id, name) => (await run((u) => repo.renameFaculty(id, name, u).then(() => true))) ?? false,
      reassignFaculty: async (changes, recordPrevious, notify) =>
        (await run((u) => repo.reassignFaculty(changes, recordPrevious, u, notify).then(() => true))) ?? false,
      updateCriterion: async (id, patch, notify) => (await run((u) => repo.updateCriterion(id, patch, u, notify).then(() => true))) ?? false,
      bulkUpdateFileCriteria: async (ids, patch, notify) =>
        (await run((u) => repo.bulkUpdateFileCriteria(ids, patch, u, notify).then(() => true))) ?? false,
    }),
    [run],
  )

  const store = useMemo<Store>(
    () => ({
      state,
      user,
      isAdmin: isAdmin(user?.role),
      currentPeriod: current,
      scoresFor: (period) => cache?.(period) ?? null,
      filesIn,
      itemsOf,
      error,
      clearError: () => setError(null),
      actions,
      signIn: async (username, password) => {
        await auth.signIn(username, password)
      },
      signOut: () => auth.signOut(),
    }),
    [state, user, current, cache, filesIn, itemsOf, error, actions],
  )

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>
}

export function useStore(): Store {
  const store = useContext(StoreContext)
  if (!store) throw new Error('useStore must be used inside <StoreProvider>.')
  return store
}
