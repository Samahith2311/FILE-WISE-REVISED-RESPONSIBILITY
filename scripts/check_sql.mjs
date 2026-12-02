/**
 * Offline check of supabase/migrations and supabase/seed.sql on real Postgres (PGlite),
 * with small stand-ins for Supabase's auth schema, roles and realtime publication.
 * Checks row-level security (a viewer's writes are refused by the database), the RPCs,
 * the activity-log triggers and the locked log, and the seed. It does not replace
 * running the advisors on the real project.
 * Run: npm run check:sql
 */
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { COLUMNS } from '../src/repo/supabaseMap.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const dir = process.argv[2] ?? join(root, 'supabase/migrations')
const db = new PGlite()

await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  create publication supabase_realtime;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  alter default privileges in schema public grant all on sequences to anon, authenticated;
`)

for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
  try {
    await db.exec(readFileSync(join(dir, f), 'utf8'))
    console.log('applied', f)
  } catch (e) {
    console.error('FAILED', f, e.message)
    process.exit(1)
  }
}

const ADMIN = '00000000-0000-0000-0000-00000000000a'
const VIEWER = '00000000-0000-0000-0000-00000000000b'
await db.exec(`
  insert into auth.users values ('${ADMIN}'), ('${VIEWER}');
  insert into public.profiles values ('${ADMIN}', 'Department admin', 'admin'), ('${VIEWER}', 'Viewer one', 'viewer');
  insert into public.academic_years (ay) values ('2026-27') on conflict do nothing; -- the backfill migration already added it
  insert into public.faculty (name) values ('Akshatha M'), ('Gagan P'), ('Mr. Sharath');
  insert into public.criteria values ('C7', 'Facilities', 'Akshatha M'), ('C9', 'Support', 'Santosh E');
  insert into public.files (id, code, domain, sort_order, title, maintainer, presented_criteria, presented_person, related_criteria, container) values
    ('A13', 'A13', 'A', 13000, 'Internal assessment records', 'Akshatha M', 'C3', 'Malashree M S', '{}', null),
    ('A14', 'A14', 'A', 14000, 'Final CIE marks', 'Akshatha M', 'C3', 'Malashree M S', '{}', null),
    ('D03', 'D03', 'D', 3000, 'Inward register', 'Mr. Sharath', 'C9', 'Santosh E', '{C9}', null),
    ('D13', 'D13', 'D', 13000, 'Academic files', 'Lokesh T P', '', '', '{}', 'A'),
    ('D32', 'D32', 'D', 32000, 'Board of Examiners', 'Akshatha M (proposed)', 'C3', 'Malashree M S', '{C9}', null);
  insert into public.checklist_items (id, file_id, sort_order, label) values ('A13-i1', 'A13', 1, 'Data collected');
  insert into public.file_remarks (file_id, ay, sem, remark) values ('A13', '2026-27', 'Odd', 'Waiting for the HoD signature');
  insert into public.file_years (file_id, ay) values ('A13', '2026-27');
`)

async function as(user, fn) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${user}', false);`)
  try {
    return await fn()
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`)
  }
}
const one = async (sql) => (await db.query(sql)).rows[0]
let n = 0
const ok = (name) => console.log(`  ok  ${++n} ${name}`)
async function rejects(sql, code) {
  try {
    await db.exec(sql)
  } catch (e) {
    if (code) assert.equal(e.code, code, `${sql}: expected ${code}, got ${e.code} ${e.message}`)
    return e
  }
  assert.fail(`expected an error from: ${sql}`)
}
/** Runs sql and returns the activity_log rows it added. */
async function logged(sql) {
  const { m } = await one(`select coalesce(max(id), 0)::int m from public.activity_log`)
  await db.exec(sql)
  return (await db.query(`select who, what, file_id, file_codes from public.activity_log where id > ${m} order by id`)).rows
}
const entry = (what, file_id = null, file_codes = []) => ({ who: 'Department admin', what, file_id, file_codes })
const LOG_WRITES = [
  `insert into public.activity_log (what) values ('forged')`,
  `update public.activity_log set what = 'edited'`,
  `delete from public.activity_log`,
  `truncate public.activity_log`,
  `select private.log_activity('forged', null, '{}')`,
]

// name helpers match src/lib/faculty.ts cases
assert.equal((await one(`select public.replace_person('Mr. Sharath', 'Sharath', 'Sagar') r`)).r, 'Sagar')
assert.equal((await one(`select public.replace_person('Akshatha M (proposed)', 'Akshatha M', 'Gagan P') r`)).r, 'Gagan P (proposed)')
assert.equal((await one(`select public.replace_person('Bhavya H S, Shalini M K', 'Bhavya H S', 'Shalini M K') r`)).r, 'Shalini M K')
assert.equal((await one(`select public.replace_person('C7 Team', 'Akshatha M', 'Gagan P') r`)).r, 'C7 Team')
assert.equal((await one(`select public.name_key('Dr. Akshath M J (proposed)') r`)).r, 'akshath m j')
assert.equal((await one(`select public.replace_person('Gagan P' || chr(160), 'Gagan P', 'Lokesh T P') r`)).r, 'Lokesh T P')
await rejects(`insert into public.faculty (name) values ('Sharath')`, '23505') // same person as 'Mr. Sharath'
ok('name helpers match the JS rules')

// viewer is refused by the database
await as(VIEWER, async () => {
  await rejects(`insert into public.files (id, code, domain, sort_order, title) values ('A99','A99','A',99000,'x')`, '42501')
  const upd = await db.query(`update public.files set title = 'hacked' where id = 'A13' returning id`)
  assert.equal(upd.rows.length, 0)
  await rejects(`insert into public.item_status (item_id, ay, sem, status) values ('A13-i1','2026-27','Odd','completed')`, '42501')
  await rejects(`insert into public.item_status (item_id, ay, sem, remark) values ('A13-i1','2026-27','Even','forged')`, '42501')
  assert.equal((await db.query(`update public.item_status set remark = 'hacked' returning item_id`)).rows.length, 0)
  await rejects(`insert into public.file_remarks (file_id, ay, sem, remark) values ('A14','2026-27','Odd','forged')`, '42501')
  assert.equal((await db.query(`update public.file_remarks set remark = 'hacked' returning file_id`)).rows.length, 0)
  assert.equal((await db.query(`delete from public.file_remarks returning file_id`)).rows.length, 0)
  assert.equal((await one(`select remark from public.file_remarks where file_id = 'A13'`)).remark, 'Waiting for the HoD signature')
  await rejects(`insert into public.file_years (file_id, ay) values ('A14', '2026-27')`, '42501')
  assert.equal((await db.query(`delete from public.file_years returning file_id`)).rows.length, 0)
  await rejects(`select public.rename_faculty((select id from public.faculty where name='Gagan P'), 'X')`, '42501')
  await rejects(`select public.reassign_faculty('[{"fileId":"A13","from":"Akshatha M","to":"X"}]', true)`, '42501')
  await rejects(`select public.bulk_update_file_criteria(array['A13'], '{"criteria":"C1"}')`, '42501')
  await rejects(`select public.add_academic_year('2027-28')`, '42501')
  await rejects(`select public.add_year_to_all_files('2027-28')`, '42501')
  const del = await db.query(`delete from public.files returning id`)
  assert.equal(del.rows.length, 0)
  const prof = await db.query(`select * from public.profiles`)
  assert.equal(prof.rows.length, 1)
  assert.equal(prof.rows[0].role, 'viewer')
  const role = await db.query(`update public.profiles set role = 'admin' returning user_id`)
  assert.equal(role.rows.length, 0)
  assert.equal((await one(`select count(*)::int c from public.files`)).c, 5)
  for (const sql of LOG_WRITES) await rejects(sql, '42501')
})
assert.equal((await one(`select title from public.files where id='A13'`)).title, 'Internal assessment records')
assert.equal((await one(`select role from public.profiles where user_id='${VIEWER}'`)).role, 'viewer')
assert.equal((await one(`select count(*)::int c from public.activity_log`)).c, 0)
assert.equal((await one(`select remark from public.file_remarks where file_id = 'A13'`)).remark, 'Waiting for the HoD signature')
assert.equal((await one(`select count(*)::int c from public.file_years`)).c, 1)
ok('viewer writes (remarks and file years included), RPCs and log writes are refused; viewer reads files, remarks, file years and only its own profile')

await db.exec(`set role anon;`)
assert.equal((await db.query(`select * from public.files`)).rows.length, 0)
await rejects(`select public.is_admin()`, '42501')
await rejects(`select private.log_activity('forged', null, '{}')`, '42501')
await db.exec(`reset role;`)
// rpc() and REST only reach exposed schemas (public); log_activity exists only in private.
const priv = await one(`select
  has_schema_privilege('anon', 'private', 'usage') anon_usage,
  has_function_privilege('anon', 'private.log_activity(text, text, text[])', 'execute') anon_exec,
  (select count(*)::int from pg_proc where proname = 'log_activity' and pronamespace <> 'private'::regnamespace) elsewhere`)
assert.deepEqual(priv, { anon_usage: false, anon_exec: false, elsewhere: 0 })
ok('anon sees nothing and cannot call functions; private.log_activity is not in an exposed schema')

// Each admin edit writes exactly one log row, in the same transaction as the edit.
await as(ADMIN, async () => {
  assert.deepEqual(
    await logged(`update public.files set title = 'Final CIE marks list', notes = 'n', updated_at = now() where id = 'A14'`),
    [entry('Edited title, notes of A14', 'A14')],
  )
  const same = await one(`select (select xmin::text from public.files where id = 'A14') = (select xmin::text from public.activity_log order by id desc limit 1) v`)
  assert.equal(same.v, true, 'log row and edit share one transaction')
  assert.deepEqual(
    await logged(`update public.files set description = 'Final CIE marks of every course' where id = 'A14'`),
    [entry('Edited description of A14', 'A14')],
  )
  assert.deepEqual(await logged(`update public.files set updated_at = now() where id = 'A14'`), [])
  assert.deepEqual(await logged(`update public.files set notes = 'n' where id = 'A14'`), [])

  assert.deepEqual(
    await logged(`insert into public.checklist_items (id, file_id, sort_order, label) values ('A14-i1', 'A14', 1, 'Marks entered')`),
    [entry('Added checklist item "Marks entered" to A14', 'A14')],
  )
  assert.deepEqual(
    await logged(`update public.checklist_items set label = 'Marks uploaded', repeating = true where id = 'A14-i1'`),
    [entry('In A14: renamed "Marks entered" to "Marks uploaded"; marked "Marks uploaded" as repeating', 'A14')],
  )
  assert.deepEqual(
    await logged(`insert into public.item_status (item_id, ay, sem, status) values ('A14-i1', '2026-27', 'Even', 'na')`),
    [entry('Marked "Marks uploaded" in A14 as N/A (2026-27 Even)', 'A14')],
  )
  // the status row cascades with the item; only the item is logged
  assert.deepEqual(await logged(`delete from public.checklist_items where id = 'A14-i1'`), [entry('Deleted checklist item "Marks uploaded" from A14', 'A14')])

  const remark = (text) => `insert into public.file_remarks (file_id, ay, sem, remark) values ('A14', '2026-27', 'Odd', '${text}')
    on conflict (file_id, ay, sem) do update set remark = excluded.remark, updated_at = now()`
  assert.deepEqual(await logged(remark('Marks of two courses missing')), [entry('Edited remark on A14 (2026-27 Odd)', 'A14')])
  assert.deepEqual(await logged(remark('Marks of two courses missing')), [])
  assert.deepEqual(await logged(remark('Marks of one course missing')), [entry('Edited remark on A14 (2026-27 Odd)', 'A14')])
  assert.deepEqual(
    await logged(`delete from public.file_remarks where file_id = 'A14'`),
    [entry('Removed remark on A14 (2026-27 Odd)', 'A14')],
  )

  assert.deepEqual(await logged(`insert into public.faculty (name) values ('Test Person')`), [entry('Added faculty Test Person')])
  assert.deepEqual(
    await logged(`update public.faculty set designation = 'Lecturer', active = false where name = 'Test Person'`),
    [entry('Faculty Test Person: designation to "Lecturer", marked inactive')],
  )
  assert.deepEqual(
    await logged(`update public.criteria set title = 'Student support' where id = 'C9'`),
    [entry('Edited criterion C9: Student support, coordinator Santosh E')],
  )
  assert.deepEqual(
    await logged(`insert into public.academic_years (ay) values ('2030-31')`),
    [entry('Added academic year 2030-31 (checklists kept, statuses reset)')],
  )
  await db.exec(`delete from public.academic_years where ay = '2030-31'`)

  // file_years: one log row per statement per file
  await db.exec(`insert into public.academic_years (ay) values ('2021-22')`)
  assert.deepEqual(
    await logged(`insert into public.file_years (file_id, ay) values ('A13', '2021-22')`),
    [entry('Added year 2021-22 to A13', 'A13')],
  )
  assert.deepEqual(
    await logged(`insert into public.file_years (file_id, ay) values ('A14', '2023-24'), ('A14', '2022-23')`),
    [entry('Added years 2022-23, 2023-24 to A14', 'A14')],
  )
  assert.deepEqual(
    await logged(`insert into public.file_years (file_id, ay) values ('A13', '2025-26'), ('A14', '2024-25')`),
    [entry('Added year 2025-26 to A13', 'A13'), entry('Added year 2024-25 to A14', 'A14')],
  )
  assert.deepEqual(await logged(`insert into public.file_years (file_id, ay) values ('A13', '2021-22') on conflict do nothing`), [])
  assert.deepEqual(
    await logged(`delete from public.file_years where file_id = 'A13' and ay = '2021-22'`),
    [entry('Removed year 2021-22 from A13', 'A13')],
  )
  assert.deepEqual(
    await logged(`delete from public.file_years where file_id = 'A14' and ay in ('2022-23', '2023-24')`),
    [entry('Removed years 2022-23, 2023-24 from A14', 'A14')],
  )
  for (const sql of LOG_WRITES.slice(0, 4)) await rejects(sql, '42501')
})

// If the log row cannot be written, the edit rolls back with it.
await db.exec(`alter table public.activity_log add constraint log_fails check (false) not valid`)
await as(ADMIN, async () => {
  await rejects(`update public.files set notes = 'unlogged' where id = 'A14'`, '23514')
  await rejects(`insert into public.item_status (item_id, ay, sem, status) values ('A13-i1', '2026-27', 'Even', 'completed')`, '23514')
  await rejects(`insert into public.checklist_items (id, file_id, label) values ('A14-i2', 'A14', 'x')`, '23514')
  await rejects(`insert into public.file_remarks (file_id, ay, sem, remark) values ('A14', '2026-27', 'Even', 'unlogged')`, '23514')
  await rejects(`insert into public.file_years (file_id, ay) values ('A14', '2026-27')`, '23514')
  await rejects(`delete from public.file_years where file_id = 'A13' and ay = '2026-27'`, '23514')
})
assert.equal((await one(`select count(*)::int c from public.file_remarks where file_id = 'A14'`)).c, 0)
assert.equal((await one(`select count(*)::int c from public.file_years where file_id = 'A14' and ay = '2026-27'`)).c, 0)
assert.equal((await one(`select count(*)::int c from public.file_years where file_id = 'A13' and ay = '2026-27'`)).c, 1)
await db.exec(`alter table public.activity_log drop constraint log_fails`)
assert.equal((await one(`select notes from public.files where id = 'A14'`)).notes, 'n')
assert.equal((await one(`select count(*)::int c from public.item_status where sem = 'Even'`)).c, 0)
assert.equal((await one(`select count(*)::int c from public.checklist_items where id = 'A14-i2'`)).c, 0)
ok('admin edits to files, items, statuses, remarks, file years, faculty, criteria and years log one row each, atomically; admin cannot write the log')

// admin RPCs
await as(ADMIN, async () => {
  const upsert = (status) => `insert into public.item_status (item_id, ay, sem, status) values ('A13-i1','2026-27','Odd','${status}')
    on conflict (item_id, ay, sem) do update set status = excluded.status`
  assert.deepEqual(await logged(upsert('completed')), [entry('Marked "Data collected" in A13 as Completed (2026-27 Odd)', 'A13')])
  // Partial is no longer offered by the app, but older rows hold it and it stays valid (legacy partial).
  assert.deepEqual(await logged(upsert('partial')), [entry('Marked "Data collected" in A13 as Partial (2026-27 Odd)', 'A13')])
  assert.deepEqual(await logged(upsert('partial')), [])
  assert.equal((await one(`select status from public.item_status`)).status, 'partial')

  // item remarks: a remark-only upsert keeps the status and logs only the remark
  const remark = (sem, text) => `insert into public.item_status (item_id, ay, sem, remark) values ('A13-i1','2026-27','${sem}',${text === null ? 'null' : `'${text}'`})
    on conflict (item_id, ay, sem) do update set remark = excluded.remark`
  assert.deepEqual(await logged(remark('Odd', 'Signed copy pending')), [entry('Edited remark on "Data collected" in A13 (2026-27 Odd)', 'A13')])
  assert.deepEqual(await one(`select status, remark from public.item_status where sem = 'Odd'`), { status: 'partial', remark: 'Signed copy pending' })
  assert.deepEqual(await logged(remark('Odd', 'Signed copy pending')), [])
  // a new row made only for a remark starts as Not completed and logs no "Marked" line
  assert.deepEqual(await logged(remark('Even', 'Not started yet')), [entry('Edited remark on "Data collected" in A13 (2026-27 Even)', 'A13')])
  assert.equal((await one(`select status from public.item_status where sem = 'Even'`)).status, 'not_completed')
  // a status change keeps the remark and logs only the status
  assert.deepEqual(
    await logged(`update public.item_status set status = 'na' where sem = 'Even'`),
    [entry('Marked "Data collected" in A13 as N/A (2026-27 Even)', 'A13')],
  )
  assert.equal((await one(`select remark from public.item_status where sem = 'Even'`)).remark, 'Not started yet')
  assert.deepEqual(
    await logged(`update public.item_status set remark = null where sem = 'Even'`),
    [entry('Removed remark on "Data collected" in A13 (2026-27 Even)', 'A13')],
  )
  await rejects(`update public.item_status set remark = '${'x'.repeat(501)}' where sem = 'Even'`, '23514')
  await rejects(`update public.item_status set remark = '' where sem = 'Even'`, '23514')
  assert.deepEqual(await logged(`update public.item_status set remark = '${'x'.repeat(500)}' where sem = 'Even'`).then((r) => r.length), 1)

  // each bulk action writes one summary row and no per-row rows
  assert.deepEqual(
    await logged(`select public.rename_faculty((select id from public.faculty where name='Akshatha M'), 'Akshatha M R')`),
    [entry('Renamed faculty Akshatha M to Akshatha M R (3 files updated)', null, ['D32', 'A13', 'A14'])],
  )
  assert.equal((await one(`select maintainer from public.files where id='D32'`)).maintainer, 'Akshatha M R (proposed)')
  assert.equal((await one(`select coordinator from public.criteria where id='C7'`)).coordinator, 'Akshatha M R')
  await rejects(`select public.rename_faculty((select id from public.faculty where name='Gagan P'), 'sharath')`, '23505')
  assert.deepEqual(
    await logged(`select public.rename_faculty((select id from public.faculty where name='Akshatha M R'), 'Akshatha M R')`),
    [entry('Renamed faculty Akshatha M R to Akshatha M R (0 files updated)')],
  )

  assert.deepEqual(
    await logged(`select public.reassign_faculty('[{"fileId":"A13","from":"Akshatha M R","to":"Gagan P"},{"fileId":"D03","from":"Akshatha M R","to":"Gagan P"}]', true)`),
    [entry('Reassigned 1 files: Akshatha M R to Gagan P (previous maintainer recorded)', null, ['A13'])],
  )
  const a13 = await one(`select maintainer, previous_maintainer from public.files where id='A13'`)
  assert.deepEqual([a13.maintainer, a13.previous_maintainer], ['Gagan P', 'Akshatha M R'])
  assert.equal((await one(`select maintainer from public.files where id='D03'`)).maintainer, 'Mr. Sharath')
  await rejects(`select public.reassign_faculty('[{"fileId":"D03","from":"Nobody","to":"Gagan P"}]', false)`, 'P0002')

  assert.deepEqual(
    await logged(`select public.bulk_update_file_criteria(array['D03','D32','D13'], '{"criteria":"C7","addRelated":["C2","C1"],"removeRelated":["C9"]}')`),
    [entry('Updated criteria on 2 files', null, ['D03', 'D32'])],
  )
  const d03 = await one(`select presented_criteria, presented_person, related_criteria from public.files where id='D03'`)
  assert.deepEqual([d03.presented_criteria, d03.presented_person, d03.related_criteria], ['C7', 'Santosh E', ['C1', 'C2']])
  assert.equal((await one(`select presented_criteria from public.files where id='D13'`)).presented_criteria, '')
  // all or nothing: an invalid criterion fails the whole call
  await rejects(`select public.bulk_update_file_criteria(array['D03','D32'], '{"criteria":"C99"}')`, '23514')
  assert.equal((await one(`select presented_criteria from public.files where id='D32'`)).presented_criteria, 'C7')

  assert.deepEqual(await logged(`select public.add_academic_year('2027-28')`), [entry('Added academic year 2027-28 (checklists kept, statuses reset)')])
  assert.equal((await one(`select count(*)::int c from public.academic_years`)).c, 7) // 5 backfilled, 2021-22 and 2027-28
  await rejects(`select public.add_academic_year('2027-28')`, '23505')
  await rejects(`select public.add_academic_year('27-28')`, '22023')
  // app.bulk ends with the bulk function: a later edit in the same transaction is logged
  assert.deepEqual(
    (await logged(`begin; select public.add_academic_year('2028-29'); update public.files set notes = 'after' where id = 'A14'; commit;`)).map((r) => r.what),
    ['Added academic year 2028-29 (checklists kept, statuses reset)', 'Edited notes of A14'],
  )

  // add a year to every file: containers skipped, files that have it skipped, one log row
  await rejects(`select public.add_year_to_all_files('2026-28')`, '22023')
  await rejects(`select public.add_year_to_all_files('26-27')`, '22023')
  assert.deepEqual(
    await logged(`select public.add_year_to_all_files(' 2026-27 ')`),
    [entry('Added year 2026-27 to 3 files (1 already had it)', null, ['D03', 'D32', 'A14'])],
  )
  assert.equal((await one(`select count(*)::int c from public.file_years where ay = '2026-27'`)).c, 4)
  assert.equal((await one(`select count(*)::int c from public.file_years where file_id = 'D13'`)).c, 0)
  assert.deepEqual(await logged(`select public.add_year_to_all_files('2026-27')`), [])
  assert.deepEqual((await one(`select public.add_year_to_all_files('2026-27') r`)).r, { added: 0, skipped: 4 })
  assert.deepEqual((await one(`select public.add_year_to_all_files('2029-30') r`)).r, { added: 4, skipped: 0 })
  assert.equal((await one(`select count(*)::int c from public.academic_years where ay = '2029-30'`)).c, 1)
  assert.deepEqual(
    (await logged(`begin; select public.add_year_to_all_files('2030-31'); update public.files set notes = 'after all files' where id = 'A14'; commit;`)).map((r) => r.what),
    ['Added year 2030-31 to 4 files (0 already had it)', 'Edited notes of A14'],
  )

  // cascade: deleting a file removes its items, statuses, remarks and years, and logs one row
  assert.deepEqual(await logged(`delete from public.files where id='A13'`), [entry('Deleted file A13 "Internal assessment records"')])
  assert.equal((await one(`select count(*)::int c from public.item_status`)).c, 0)
  assert.equal((await one(`select count(*)::int c from public.file_remarks`)).c, 0)
  assert.equal((await one(`select count(*)::int c from public.file_years where file_id = 'A13'`)).c, 0)
  // older rows about A13 stay in the log, unlinked from the deleted file
  const a13log = await one(`select count(*) filter (where file_id = 'A13')::int linked, count(*) filter (where what like '% in A13 as %')::int kept from public.activity_log`)
  assert.deepEqual(a13log, { linked: 0, kept: 3 })
})
ok('admin upsert, item remarks, rename, reassign, bulk criteria (atomic), add year, add year to all files, cascades; one log row each')

const pub = await db.query(`select tablename from pg_publication_tables where pubname='supabase_realtime' order by 1`)
assert.equal(pub.rows.length, 9)
assert.ok(pub.rows.some((r) => r.tablename === 'file_remarks'))
assert.ok(pub.rows.some((r) => r.tablename === 'file_years'))
ok('9 tables in supabase_realtime, file_remarks and file_years included')

// The seed loads on top (twice, to prove it is re-runnable) and keeps the docx order.
const seed = readFileSync(join(root, 'supabase/seed.sql'), 'utf8')
await db.exec(`delete from public.activity_log; delete from public.files; delete from public.faculty; delete from public.criteria;`)
await db.exec(seed)
await db.exec(seed)
assert.equal((await one(`select count(*)::int c from public.activity_log`)).c, 0) // no signed-in user: not logged
const counts = await one(`select
  (select count(*)::int from public.files where domain = 'D') d, (select count(*)::int from public.files where domain = 'A') a,
  (select count(*)::int from public.files where domain = 'P') p, (select count(*)::int from public.checklist_items) i,
  (select count(*)::int from public.faculty) fa, (select count(*)::int from public.criteria) c,
  (select count(*)::int from public.files where description <> '') described,
  (select string_agg(code, ',' order by sort_order) from public.files where domain = 'D') dorder`)
assert.deepEqual([counts.d, counts.a, counts.p, counts.i, counts.fa, counts.c, counts.described], [33, 52, 31, 460, 31, 9, 116])
assert.ok(counts.dorder.startsWith('D01,D02') && counts.dorder.includes('D12,D13,D14'))
const seededYears = await one(`select
  (select count(*)::int from public.files where container is null) plain,
  (select count(*)::int from (select file_id from public.file_years group by file_id having count(*) = 5) f) with_five,
  (select count(*)::int from public.file_years) total,
  (select count(*)::int from public.file_years where file_id = 'D13') d13`)
assert.deepEqual(seededYears, { plain: 115, with_five: 115, total: 575, d13: 0 })
ok('seed.sql loads twice: 33 D, 52 A, 31 P, 460 items, 31 faculty, 9 criteria, every file described, 5 years per file and none for D13')

// The description migration fills empty descriptions on a database that already has the files.
await db.exec(`update public.files set description = '' where id in ('A08', 'D13'); update public.files set description = 'Kept' where id = 'A14';`)
const backfill = readFileSync(join(dir, '20261128000100_file_description.sql'), 'utf8')
await db.exec(backfill.slice(backfill.indexOf('update public.files f')))
const filled = await one(`select
  (select description from public.files where id = 'A08') a08, (select description from public.files where id = 'A14') a14,
  (select count(*)::int from public.files where description = '') empty`)
assert.deepEqual(filled, { a08: 'Batch list, guide allotment, reviews and final reports of major projects.', a14: 'Kept', empty: 0 })
ok('description backfill fills only empty descriptions')

// The file_years backfill must not flood the activity log, even when the signed-in admin runs it.
const yearsBackfill = readFileSync(join(dir, '20261128000400_file_years_backfill.sql'), 'utf8')
const unguarded = yearsBackfill.slice(yearsBackfill.indexOf('insert into public.academic_years'))
const snapshot = async () =>
  one(`select
    (select string_agg(ay, ',' order by ay) from public.academic_years) years,
    (select string_agg(file_id || '|' || ay, ',' order by file_id, ay) from public.file_years) file_years,
    (select count(*)::int from public.file_years) n,
    (select count(*)::int from (select file_id from public.file_years group by file_id having count(*) = 5) f) with_five,
    (select count(*)::int from public.file_years where file_id = 'D13') d13`)
// Start from a database that has the files but none of the backfilled rows.
const reset = () =>
  db.exec(`delete from public.file_years; delete from public.academic_years where ay in ('2022-23', '2026-27');`)

await reset()
await as(ADMIN, async () => {
  // Control: without app.bulk the same statements do log, so the check below proves the guard.
  const flood = await logged(unguarded)
  assert.ok(flood.length > 1, `control: the backfill without app.bulk logged ${flood.length} rows`)
})
await reset()
let first
await as(ADMIN, async () => {
  const rows = await logged(yearsBackfill)
  assert.ok(rows.length <= 1, `backfill added ${rows.length} log rows`)
  first = await snapshot()
  const again = await logged(yearsBackfill)
  assert.ok(again.length <= 1, `second backfill run added ${again.length} log rows`)
})
const nonContainers = (await one(`select count(*)::int c from public.files where container is null`)).c
assert.equal(first.n, nonContainers * 5)
assert.equal(first.with_five, nonContainers)
assert.equal(first.d13, 0)
assert.deepEqual(await snapshot(), first, 'running the backfill again changes nothing')
await as(ADMIN, async () => {
  assert.deepEqual(
    await logged(`update public.files set notes = 'after the backfill' where id = 'A14'`),
    [entry('Edited notes of A14', 'A14')],
  ) // app.bulk did not leak out of the backfill
})
ok(`file_years backfill: ${nonContainers} files x 5 years, none for D13, safe to re-run, and logs at most one row as admin (without app.bulk it floods)`)

// Every column list SupabaseRepo reads with must exist in the schema.
for (const [table, columns] of Object.entries(COLUMNS)) await db.query(`select ${columns} from public.${table} limit 0`)
ok(`the columns the app selects exist in all ${Object.keys(COLUMNS).length} tables`)
console.log('All SQL checks passed.')
