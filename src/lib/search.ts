import type { AppState, DeptFile, Faculty } from '../types'
import { searchFaculty } from './faculty'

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
