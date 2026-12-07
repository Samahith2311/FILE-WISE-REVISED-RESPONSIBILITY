import type { AppState, DeptFile, Faculty } from '../types'
import { hasPerson, searchFaculty } from './faculty'

/**
 * The Files view's search over every file: code, title, maintainer, presented-in person and
 * description, ignoring case. Leading zeros in a code's number do not count, so "d1" finds D01.
 */
export function searchMatches(file: DeptFile, query: string): boolean {
  const q = query.trim().toLowerCase()
  const bare = (s: string) => s.replace(/(^|[a-z])0+(?=\d)/g, '$1')
  if (bare(file.code.toLowerCase()).includes(bare(q))) return true
  return [file.code, file.title, file.maintainer, file.presentedIn.person, file.description].some((v) => v.toLowerCase().includes(q))
}

/** What the search on every tab finds: people first, then files. */
export interface SearchResults {
  people: Faculty[]
  files: DeptFile[]
}

/**
 * The search on every tab. People are the whole teachers list (searchFaculty: name, then
 * designation; inactive people too); files are those searchMatches finds, in list order.
 * Only data already loaded for the signed-in user is read, and a person is returned as the
 * faculty record itself (id, name, designation, active): no emails or account details.
 * An empty query finds nothing.
 */
export function searchEverything(state: Pick<AppState, 'faculty' | 'files'>, query: string): SearchResults {
  if (!query.trim()) return { people: [], files: [] }
  return {
    people: searchFaculty(state.faculty, query),
    files: state.files.filter((f) => searchMatches(f, query)),
  }
}

/**
 * The files a teacher maintains: every file whose maintainer list holds their name (titles,
 * case and "(...)" notes ignored, as hasPerson does). Containers such as D13 hold no work of
 * their own and are left out, so the count matches "Maintains N files" elsewhere.
 */
export function maintainedBy(files: DeptFile[], name: string): DeptFile[] {
  return files.filter((f) => !f.container && hasPerson(f.maintainer, name))
}

/**
 * The Files tab's filters together: the file search box (searchMatches; blank means no
 * filter), the "Search faculty" pick (maintainedBy; null means no filter) and a domain
 * (null means every domain). A file must pass every filter that is set.
 */
export function filterFiles(
  files: DeptFile[],
  { query = '', person = null, domain = null }: { query?: string; person?: Pick<Faculty, 'name'> | null; domain?: DeptFile['domain'] | null },
): DeptFile[] {
  const base = person ? maintainedBy(files, person.name) : files
  return base.filter((f) => (!query.trim() || searchMatches(f, query)) && (!domain || f.domain === domain))
}
