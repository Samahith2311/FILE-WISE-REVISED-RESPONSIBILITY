import type { AppState, CriteriaBulkPatch, ReassignChange } from '../types'

/**
 * People are stored as text in files ("Bhavya H S, Shalini M K", "Akshatha M (proposed)").
 * These helpers match names ignoring honorifics, case and "(...)" notes, so "Mr. Sharath"
 * and "Sharath" are the same person. supabase/migrations mirror these rules in SQL.
 */
const HONORIFIC = /^(prof|mr|ms|mrs|dr)\.?\s+/i

export function nameKey(name: string): string {
  return name.replace(/\([^)]*\)/g, '').trim().replace(HONORIFIC, '').trim().toLowerCase()
}

function splitPeople(text: string): string[] {
  return text
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
}

export function hasPerson(text: string, name: string): boolean {
  const key = nameKey(name)
  return splitPeople(text).some((p) => nameKey(p) === key)
}

/** Lower case, with runs of spaces made one and the ends trimmed. */
function squash(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase()
}

/**
 * The people whose name holds `query`, ignoring case, extra spaces and a leading
 * honorific ("dr akshatha" finds "Akshatha M"). Best match first: the whole name, then a
 * name that starts with the query, then one with a word that does, then any other; ties
 * by name. Everyone in the list counts, files or no files.
 */
export function searchPeople<T extends { name: string }>(people: T[], query: string): T[] {
  const q = squash(query)
  if (!q) return []
  const bare = nameKey(q)
  const rank = (name: string): number => {
    const full = squash(name)
    // The name as typed, and both sides without honorifics or "(...)" notes.
    const pairs = bare ? [[full, q], [nameKey(full), bare]] : [[full, q]]
    let best = -1
    for (const [text, needle] of pairs as Array<[string, string]>) {
      const r =
        text === needle ? 0
        : text.startsWith(needle) ? 1
        : text.split(' ').some((word) => word.startsWith(needle)) ? 2
        : text.includes(needle) ? 3
        : -1
      if (r >= 0 && (best < 0 || r < best)) best = r
    }
    return best
  }
  return people
    .map((person) => ({ person, r: rank(person.name) }))
    .filter((x) => x.r >= 0)
    .sort((a, b) => a.r - b.r || a.person.name.localeCompare(b.person.name))
    .map((x) => x.person)
}

/**
 * The teachers list search used by the Faculty tab and the search on every tab: people whose
 * name matches come first, in searchPeople's order; then people whose designation holds the
 * query, by name. Case and extra spaces do not matter. Inactive people count too. An empty
 * query finds no one; callers show the whole list instead.
 */
export function searchFaculty<T extends { name: string; designation: string }>(people: T[], query: string): T[] {
  const q = squash(query)
  if (!q) return []
  const byName = searchPeople(people, q)
  const named = new Set(byName)
  const byDesignation = people
    .filter((p) => !named.has(p) && squash(p.designation).includes(q))
    .sort((a, b) => a.name.localeCompare(b.name))
  return [...byName, ...byDesignation]
}

/** Replaces `from` with `to` in a comma list, keeping notes like "(proposed)" and dropping duplicates. */
export function replacePerson(text: string, from: string, to: string): string {
  const fromKey = nameKey(from)
  const toKey = nameKey(to)
  const out: string[] = []
  for (const part of splitPeople(text)) {
    const key = nameKey(part)
    const next = key === fromKey ? `${to.trim()}${/\s*\([^)]*\)\s*$/.exec(part)?.[0] ?? ''}` : part
    if (key === fromKey && out.some((p) => nameKey(p) === toKey)) continue
    if (key !== fromKey && key === toKey && out.some((p) => nameKey(p) === toKey)) continue
    out.push(next)
  }
  return out.join(', ')
}

type Draft = Pick<AppState, 'files' | 'criteria'>

/** Renames a person everywhere a file or criterion mentions them. Returns the codes of changed files. */
export function applyRename(s: Draft, oldName: string, newName: string): string[] {
  const codes: string[] = []
  for (const f of s.files) {
    if (![f.maintainer, f.previousMaintainer, f.presentedIn.person].some((t) => hasPerson(t, oldName))) continue
    const before = JSON.stringify([f.maintainer, f.previousMaintainer, f.presentedIn.person])
    f.maintainer = replacePerson(f.maintainer, oldName, newName)
    f.previousMaintainer = replacePerson(f.previousMaintainer, oldName, newName)
    f.presentedIn = { ...f.presentedIn, person: replacePerson(f.presentedIn.person, oldName, newName) }
    if (JSON.stringify([f.maintainer, f.previousMaintainer, f.presentedIn.person]) !== before) codes.push(f.code)
  }
  for (const c of s.criteria) c.coordinator = replacePerson(c.coordinator, oldName, newName)
  return codes
}

/** Moves files from one maintainer to another. Returns the codes of changed files. */
export function applyReassign(s: Draft, changes: ReassignChange[], recordPrevious: boolean): string[] {
  const codes: string[] = []
  for (const ch of changes) {
    const f = s.files.find((x) => x.id === ch.fileId)
    if (!f || !ch.to.trim() || !hasPerson(f.maintainer, ch.from)) continue
    f.maintainer = replacePerson(f.maintainer, ch.from, ch.to)
    if (recordPrevious) f.previousMaintainer = ch.from.trim()
    codes.push(f.code)
  }
  return codes
}

/** Sets presented-in and adds or removes related criteria on many files. Returns the codes of changed files. */
export function applyBulkCriteria(s: Draft, fileIds: string[], patch: CriteriaBulkPatch): string[] {
  const ids = new Set(fileIds)
  const codes: string[] = []
  for (const f of s.files) {
    if (!ids.has(f.id) || f.container) continue
    if (patch.criteria !== undefined) f.presentedIn = { ...f.presentedIn, criteria: patch.criteria }
    if (patch.person !== undefined) f.presentedIn = { ...f.presentedIn, person: patch.person.trim() }
    if (patch.proposed !== undefined) f.presentedIn = { ...f.presentedIn, proposed: patch.proposed }
    const related = new Set(f.relatedCriteria)
    for (const c of patch.addRelated ?? []) related.add(c)
    for (const c of patch.removeRelated ?? []) related.delete(c)
    f.relatedCriteria = [...related].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)))
    codes.push(f.code)
  }
  return codes
}
