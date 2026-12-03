/** Turns an AppState into SQL for Supabase. Used by build_seed_sql.ts. */
import { semestersOf } from '../src/lib/scoring'
import { fileToRow, itemToRow } from '../src/repo/supabaseMap'
import type { AppState } from '../src/types'

type Val = string | number | boolean | null | string[]

function lit(v: Val): string {
  if (v === null) return 'null'
  if (typeof v === 'boolean' || typeof v === 'number') return String(v)
  if (Array.isArray(v)) return v.length ? `array[${v.map(lit).join(', ')}]::text[]` : `'{}'::text[]`
  return `'${v.replace(/'/g, "''")}'`
}

function insert(table: string, rows: Array<Record<string, Val>>, tail: string): string {
  if (rows.length === 0) return ''
  const cols = Object.keys(rows[0]!)
  const out: string[] = []
  for (let i = 0; i < rows.length; i += 200) {
    const values = rows.slice(i, i + 200).map((r) => `  (${cols.map((c) => lit(r[c] ?? null)).join(', ')})`)
    out.push(`insert into public.${table} (${cols.join(', ')}) values\n${values.join(',\n')}${tail ? `\n${tail}` : ''};`)
  }
  return out.join('\n')
}

/** The seed leaves semesters to the column default (both); replace keeps each year's own. */
function fileYearRows(s: AppState, years: Set<string>, fileIds: Set<string>, withSemesters: boolean): Array<Record<string, Val>> {
  return Object.entries(s.fileYears ?? {}).flatMap(([file_id, ays]) =>
    fileIds.has(file_id)
      ? ays
          .filter((ay) => years.has(ay))
          .map((ay): Record<string, Val> => (withSemesters ? { file_id, ay, semesters: semestersOf(s, file_id, ay) } : { file_id, ay }))
      : [],
  )
}

/** Splits `${id}|${ay}|${sem}`; the year label may itself hold a "|". */
function splitKey(key: string): [string, string, string] {
  const first = key.indexOf('|')
  const last = key.lastIndexOf('|')
  return [key.slice(0, first), key.slice(first + 1, last), key.slice(last + 1)]
}

/**
 * seed:    adds the starting data; rows that already exist are left alone.
 * replace: deletes all file data (not profiles or users) and loads the state, statuses and log included.
 */
export function stateToSql(s: AppState, mode: 'seed' | 'replace'): string {
  const tail = mode === 'seed' ? 'on conflict do nothing' : ''
  const itemIds = new Set(s.items.map((i) => i.id))
  const fileIds = new Set(s.files.map((f) => f.id))
  const parts: string[] = ['begin;']

  if (mode === 'replace') {
    parts.push(
      '-- Replaces all file data. Profiles and sign-in accounts are not touched.',
      'delete from public.activity_log;',
      'delete from public.file_remarks;',
      'delete from public.file_years;',
      'delete from public.item_status;',
      'delete from public.checklist_items;',
      'delete from public.files;',
      'delete from public.criteria;',
      'delete from public.faculty;',
      'delete from public.academic_years;',
    )
  }

  parts.push(
    insert('academic_years', s.academicYears.map((ay) => ({ ay })), tail),
    insert('faculty', s.faculty.map((f) => ({ id: f.id, name: f.name, designation: f.designation, active: f.active })), tail),
    insert('criteria', s.criteria.map((c) => ({ id: c.id, title: c.title, coordinator: c.coordinator })), tail),
    insert('files', s.files.map((f) => ({ ...fileToRow(f) })), tail),
    insert('file_years', fileYearRows(s, new Set(s.academicYears), fileIds, mode === 'replace'), tail),
    insert('checklist_items', s.items.map((i) => ({ ...itemToRow(i) })), tail),
  )

  if (mode === 'replace') {
    const years = new Set(s.academicYears)
    // One row per item and period with a status, a remark or both (a remark alone is Not completed).
    const itemRemarks = s.itemRemarks ?? {}
    const keys = [...new Set([...Object.keys(s.statuses), ...Object.keys(itemRemarks)])]
    const statuses = keys.flatMap((key) => {
      const [item_id, ay, sem] = splitKey(key)
      const row = { item_id, ay, sem, status: s.statuses[key] ?? 'not_completed', remark: itemRemarks[key] ?? null }
      return itemIds.has(item_id) && years.has(ay) ? [row] : []
    })
    parts.push(insert('item_status', statuses, ''))
    const remarks = Object.entries(s.remarks ?? {}).flatMap(([key, remark]) => {
      const [file_id, ay, sem] = splitKey(key)
      return fileIds.has(file_id) && years.has(ay) ? [{ file_id, ay, sem, remark }] : []
    })
    parts.push(insert('file_remarks', remarks, ''))
    const log = [...s.activity].reverse().map((a) => ({
      at: a.at,
      who: a.who,
      what: a.what,
      file_id: a.fileId && fileIds.has(a.fileId) ? a.fileId : null,
      file_codes: a.fileCodes ?? [],
    }))
    parts.push(insert('activity_log', log, ''))
  }

  parts.push('commit;')
  return parts.filter(Boolean).join('\n\n') + '\n'
}
