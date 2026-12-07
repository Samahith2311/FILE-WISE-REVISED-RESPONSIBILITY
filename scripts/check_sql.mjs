/**
 * Offline check of supabase/migrations and supabase/seed.sql on real Postgres (PGlite),
 * with small stand-ins for Supabase's auth schema, roles and realtime publication.
 * Checks row-level security (a viewer's writes are refused by the database), the RPCs,
 * the activity-log triggers and the locked log, and the seed. It does not replace
 * running the advisors on the real project.
 * Run: npm run check:sql
 */
import { PGlite } from '@electric-sql/pglite'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { COLUMNS } from '../src/repo/supabaseMap.ts'
import { SAR_COLUMNS } from '../src/repo/SupabaseSarRepo.ts'
import { combine } from '../supabase/functions/_shared/email.ts'
import { linkSql, matchAccounts, personKey } from './link_profiles_faculty.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const dir = process.argv[2] ?? join(root, 'supabase/migrations')
const db = new PGlite()

await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  -- Stand-ins for pg_cron, pg_net and Vault: jobs and requests are only recorded.
  create schema cron;
  create table cron.job (jobname text primary key, schedule text, command text);
  create function cron.schedule(p_name text, p_schedule text, p_command text) returns void language sql
    as $$ insert into cron.job values (p_name, p_schedule, p_command) $$;
  create function cron.unschedule(p_name text) returns boolean language sql
    as $$ delete from cron.job where jobname = p_name returning true $$;
  create schema net;
  create table net.requests (url text, headers jsonb);
  create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns void language sql
    as $$ insert into net.requests values (url, headers) $$;
  create schema vault;
  create table vault.decrypted_secrets (name text primary key, decrypted_secret text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  create publication supabase_realtime;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  alter default privileges in schema public grant all on sequences to anon, authenticated;
  -- Stand-in for Supabase Storage: the two tables the migrations touch, with row-level security on.
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (
    bucket_id text, name text, owner uuid, owner_id text default nullif(current_setting('request.jwt.claim.sub', true), ''),
    primary key (bucket_id, name)
  );
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated;
  grant select, insert, update, delete on storage.objects to anon, authenticated;
`)

for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
  try {
    // PGlite has neither extension; the stand-ins above take their place.
    await db.exec(readFileSync(join(dir, f), 'utf8').replace(/^create extension if not exists pg_(cron|net)\b.*$/gm, ''))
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
  await rejects(`select public.reassign_faculty('[{"fileId":"A13","from":"Akshatha M","to":"X"}]', true, true)`, '42501')
  await rejects(`select public.bulk_update_file_criteria(array['A13'], '{"criteria":"C1"}', true)`, '42501')
  await rejects(`select public.update_file_notify('A13', '{"maintainer":"X"}')`, '42501')
  await rejects(`select public.update_criterion_notify('C7', null, 'X')`, '42501')
  await rejects(`select public.add_academic_year('2027-28')`, '42501')
  await rejects(`select public.add_year_to_all_files('2027-28', array['Odd', 'Even'])`, '42501')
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
  await db.exec(`insert into public.academic_years (ay) values ('2035-36')`)
  assert.deepEqual(
    await logged(`insert into public.file_years (file_id, ay) values ('A13', '2035-36')`),
    [entry('Added year 2035-36 to A13', 'A13')],
  )
  assert.deepEqual(
    await logged(`insert into public.file_years (file_id, ay) values ('A14', '2023-24'), ('A14', '2022-23')`),
    [entry('Added years 2022-23, 2023-24 to A14', 'A14')],
  )
  assert.deepEqual(
    await logged(`insert into public.file_years (file_id, ay) values ('A13', '2025-26'), ('A14', '2024-25')`),
    [entry('Added year 2025-26 to A13', 'A13'), entry('Added year 2024-25 to A14', 'A14')],
  )
  assert.deepEqual(await logged(`insert into public.file_years (file_id, ay) values ('A13', '2035-36') on conflict do nothing`), [])
  assert.deepEqual(
    await logged(`delete from public.file_years where file_id = 'A13' and ay = '2035-36'`),
    [entry('Removed year 2035-36 from A13', 'A13')],
  )
  assert.deepEqual(
    await logged(`delete from public.file_years where file_id = 'A14' and ay in ('2022-23', '2023-24')`),
    [entry('Removed years 2022-23, 2023-24 from A14', 'A14')],
  )
  // semesters: both unless given; only Odd, Even or both, in that order
  assert.deepEqual((await one(`select semesters from public.file_years where file_id = 'A13' and ay = '2026-27'`)).semesters, ['Odd', 'Even'])
  for (const bad of ['{}', '{Even,Odd}', '{Odd,Odd}', '{Summer}']) {
    await rejects(`update public.file_years set semesters = '${bad}' where file_id = 'A13' and ay = '2026-27'`, '23514')
  }
  await rejects(`update public.file_years set semesters = null where file_id = 'A13' and ay = '2026-27'`, '23502')
  for (const ok of ['{Odd}', '{Even}', '{Odd,Even}']) {
    await db.exec(`update public.file_years set semesters = '${ok}' where file_id = 'A13' and ay = '2026-27'`)
  }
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
  assert.equal((await one(`select count(*)::int c from public.academic_years`)).c, 7) // 5 backfilled, 2035-36 and 2027-28 (2035-36: any later year; the reset migration refuses years before 2022)
  await rejects(`select public.add_academic_year('2027-28')`, '23505')
  await rejects(`select public.add_academic_year('  ')`, '22023')
  await rejects(`select public.add_academic_year('${'x'.repeat(21)}')`, '22023')
  // app.bulk ends with the bulk function: a later edit in the same transaction is logged
  assert.deepEqual(
    (await logged(`begin; select public.add_academic_year('2028-29'); update public.files set notes = 'after' where id = 'A14'; commit;`)).map((r) => r.what),
    ['Added academic year 2028-29 (checklists kept, statuses reset)', 'Edited notes of A14'],
  )

  // add a year to every file: any label up to 20 characters, Odd, Even or both, containers
  // skipped, one log row; an empty or too long year is refused; an existing year (ignoring case
  // and spaces) fills only the files that lack it, and changes nothing when every file has it
  const BOTH = `array['Odd', 'Even']`
  const addYear = (ay, sems = BOTH) => `select public.add_year_to_all_files('${ay}', ${sems})`
  const semestersIn = async (ay) =>
    (await db.query(`select distinct semesters from public.file_years where ay = '${ay}'`)).rows.map((r) => r.semesters)
  await rejects(`select public.add_year_to_all_files('2031-32')`, '42883') // the one-argument version is gone
  await rejects(addYear('  '), '22023')
  await rejects(addYear('x'.repeat(21)), '22023')
  for (const bad of [`'{}'::text[]`, `array['Summer']`, `array['Odd', 'Summer']`, 'null']) await rejects(addYear('2031-32', bad), '22023')
  assert.deepEqual(
    await logged(addYear(' Summer 2028 ', `array['Even']`)),
    [entry('Added year Summer 2028 (Even only) to 4 files (0 already had it)', null, ['D03', 'D32', 'A13', 'A14'])],
  )
  assert.deepEqual(await semestersIn('Summer 2028'), [['Even']])
  assert.equal((await one(`select count(*)::int c from public.file_years where ay = 'Summer 2028'`)).c, 4)
  assert.equal((await one(`select count(*)::int c from public.file_years where file_id = 'D13'`)).c, 0)
  // every file has it: nothing changes, no log row
  const yearsBefore = (await one(`select count(*)::int c from public.academic_years`)).c
  assert.deepEqual(await logged(addYear(' summer 2028 ')), [])
  assert.deepEqual((await one(`${addYear('Summer 2028', `array['Odd']`)} r`)).r, { added: 0, skipped: 4 })
  assert.equal((await one(`select count(*)::int c from public.academic_years`)).c, yearsBefore)
  assert.deepEqual(await semestersIn('Summer 2028'), [['Even']])
  // D32 loses the year; adding it again (any case) gives it back to D32 only, in the stored spelling
  await db.exec(`delete from public.file_years where file_id = 'D32' and ay = 'Summer 2028'`)
  assert.deepEqual(
    await logged(addYear(' SUMMER 2028 ', `array['Odd']`)),
    [entry('Added year Summer 2028 (Odd only) to 1 files (3 already had it)', null, ['D32'])],
  )
  assert.equal((await one(`select semesters from public.file_years where file_id = 'D32' and ay = 'Summer 2028'`)).semesters.join(), 'Odd')
  assert.equal((await one(`select count(*)::int c from public.academic_years where lower(ay) = 'summer 2028'`)).c, 1)
  await rejects(`insert into public.academic_years (ay) values ('summer 2028')`, '23505')
  await rejects(`insert into public.academic_years (ay) values (' 2031-32')`, '23514')
  await rejects(`insert into public.academic_years (ay) values ('${'x'.repeat(21)}')`, '23514')
  assert.deepEqual(
    await logged(addYear('2202-22', `array['Odd', 'Odd']`)),
    [entry('Added year 2202-22 (Odd only) to 4 files (0 already had it)', null, ['D03', 'D32', 'A13', 'A14'])],
  )
  assert.deepEqual(await semestersIn('2202-22'), [['Odd']])
  assert.deepEqual((await one(`${addYear('y'.repeat(20), `array['Even', 'Odd']`)} r`)).r, { added: 4, skipped: 0 })
  assert.deepEqual(await semestersIn('y'.repeat(20)), [['Odd', 'Even']])
  assert.deepEqual((await one(`${addYear('2029-30')} r`)).r, { added: 4, skipped: 0 })
  assert.equal((await one(`select count(*)::int c from public.academic_years where ay = '2029-30'`)).c, 1)
  assert.deepEqual(
    (await logged(`begin; ${addYear('2030-31')}; update public.files set notes = 'after all files' where id = 'A14'; commit;`)).map((r) => r.what),
    ['Added year 2030-31 to 4 files (0 already had it)', 'Edited notes of A14'],
  )
  // all or nothing: if the log row cannot be written, neither the year nor any file year is kept
  await db.exec(`reset role; alter table public.activity_log add constraint log_fails check (false) not valid; set role authenticated;`)
  await rejects(addYear('2032-33'), '23514')
  await db.exec(`reset role; alter table public.activity_log drop constraint log_fails; set role authenticated;`)
  assert.equal((await one(`select count(*)::int c from public.academic_years where ay = '2032-33'`)).c, 0)
  assert.equal((await one(`select count(*)::int c from public.file_years where ay = '2032-33'`)).c, 0)

  // cascade: deleting a file removes its items, statuses, remarks and years, and logs one row
  assert.deepEqual(await logged(`delete from public.files where id='A13'`), [entry('Deleted file A13 "Internal assessment records"')])
  assert.equal((await one(`select count(*)::int c from public.item_status`)).c, 0)
  assert.equal((await one(`select count(*)::int c from public.file_remarks`)).c, 0)
  assert.equal((await one(`select count(*)::int c from public.file_years where file_id = 'A13'`)).c, 0)
  // older rows about A13 stay in the log, unlinked from the deleted file
  const a13log = await one(`select count(*) filter (where file_id = 'A13')::int linked, count(*) filter (where what like '% in A13 as %')::int kept from public.activity_log`)
  assert.deepEqual(a13log, { linked: 0, kept: 3 })
})
ok('admin upsert, item remarks, rename, reassign, bulk criteria (atomic), add year, add year to all files (any label), cascades; one log row each')

// delete files: admin only, all or none, cascades like one delete, one log row
const fileRows = () =>
  one(`select
    (select count(*)::int from public.files) files, (select count(*)::int from public.checklist_items) items,
    (select count(*)::int from public.item_status) statuses, (select count(*)::int from public.file_remarks) remarks,
    (select count(*)::int from public.file_years) years`)
await db.exec(`
  insert into public.checklist_items (id, file_id, sort_order, label) values ('D03-i1', 'D03', 1, 'Register kept'), ('A14-i9', 'A14', 1, 'Marks kept');
  insert into public.item_status (item_id, ay, sem, status, remark) values ('D03-i1', '2026-27', 'Odd', 'completed', 'Signed'), ('A14-i9', '2026-27', 'Even', 'na', null);
  insert into public.file_remarks (file_id, ay, sem, remark) values ('D03', '2026-27', 'Odd', 'Fine');
`)
const beforeDelete = await fileRows()
await as(VIEWER, async () => {
  await rejects(`select public.delete_files(array['A14'])`, '42501')
})
await db.exec(`set role anon;`)
await rejects(`select public.delete_files(array['A14'])`, '42501')
await db.exec(`reset role;`)
const definer = await one(`select prosecdef, proconfig from pg_proc where proname = 'delete_files'`)
assert.deepEqual([definer.prosecdef, definer.proconfig], [true, ['search_path=""']])
await as(ADMIN, async () => {
  const refused = [
    [`'{}'::text[]`, '22023'],
    ['null', '22023'],
    [`array['NOPE']`, 'P0002'],
    [`array['A14', 'NOPE']`, 'P0002'],
    [`array['D13']`, '22023'],
    [`array['A14', 'D13']`, '22023'],
  ]
  for (const [ids, code] of refused) await rejects(`select public.delete_files(${ids})`, code)
  assert.equal((await rejects(`select public.delete_files(array['A14', 'D13'])`)).message, 'D13 holds the A files and cannot be deleted.')
  // if the log row cannot be written, nothing is deleted
  await db.exec(`reset role; alter table public.activity_log add constraint log_fails check (false) not valid; set role authenticated;`)
  await rejects(`select public.delete_files(array['D03', 'A14'])`, '23514')
  await db.exec(`reset role; alter table public.activity_log drop constraint log_fails; set role authenticated;`)
})
assert.deepEqual(await fileRows(), beforeDelete)
await as(ADMIN, async () => {
  assert.deepEqual(await logged(`select public.delete_files(array['A14', 'D03', 'A14'])`), [entry('Deleted 2 files: D03, A14', null, ['D03', 'A14'])])
  const gone = await one(`select
    (select count(*)::int from public.files where id in ('D03', 'A14')) files,
    (select count(*)::int from public.checklist_items where file_id in ('D03', 'A14')) items,
    (select count(*)::int from public.item_status where item_id in ('D03-i1', 'A14-i9')) statuses,
    (select count(*)::int from public.file_remarks where file_id in ('D03', 'A14')) remarks,
    (select count(*)::int from public.file_years where file_id in ('D03', 'A14')) years`)
  assert.deepEqual(gone, { files: 0, items: 0, statuses: 0, remarks: 0, years: 0 })
  assert.equal((await fileRows()).files, beforeDelete.files - 2)
  // app.bulk ends with the call: a later edit in the same transaction is logged
  assert.deepEqual(
    (await logged(`begin; select public.delete_files(array['D32']); update public.files set notes = 'after delete' where id = 'D13'; commit;`)).map((r) => r.what),
    ['Deleted 1 files: D32', 'Edited notes of D13'],
  )
  await db.exec(`insert into public.files (id, code, domain, sort_order, title)
    select 'P' || lpad(n::text, 2, '0'), 'P' || lpad(n::text, 2, '0'), 'P', n * 1000, 'Temp ' || n from generate_series(12, 1, -1) n`)
  const many = await logged(`select public.delete_files(array(select id from public.files where domain = 'P'))`)
  assert.deepEqual(many.map((r) => r.what), ['Deleted 12 files: P01, P02, P03, P04, P05 and 7 more'])
  assert.equal(many[0].file_codes.length, 12)
})
ok('delete_files: security definer, admin only (viewer and anon refused), all or none (unknown id, container or failed log), cascades, one log row')

// delete a year from all files: admin only, all or none, every row of the year goes (also one
// left after a file lost the year by hand), D13 and the other year untouched, one log row, nothing queued
await db.exec(`
  insert into public.academic_years (ay) values ('2040-41'), ('2041-42'), ('Empty Year');
  insert into public.files (id, code, domain, sort_order, title) values
    ('A40', 'A40', 'A', 40000, 'Year test A'), ('D41', 'D41', 'D', 41000, 'Year test D'), ('P40', 'P40', 'P', 40000, 'Lost its year');
  insert into public.checklist_items (id, file_id, sort_order, label) values ('A40-i1', 'A40', 1, 'One'), ('D41-i1', 'D41', 1, 'One'), ('P40-i1', 'P40', 1, 'One');
  insert into public.file_years (file_id, ay) values ('A40', '2040-41'), ('A40', '2041-42'), ('D41', '2040-41');
  insert into public.item_status (item_id, ay, sem, status, remark) values
    ('A40-i1', '2040-41', 'Odd', 'completed', 'Done'), ('D41-i1', '2040-41', 'Even', 'na', null),
    ('P40-i1', '2040-41', 'Odd', 'completed', null), ('A40-i1', '2041-42', 'Odd', 'completed', 'Kept');
  insert into public.file_remarks (file_id, ay, sem, remark) values ('A40', '2040-41', 'Odd', 'Gone'), ('A40', '2041-42', 'Odd', 'Kept');
`)
const yearRows = () =>
  one(`select
    (select count(*)::int from public.academic_years where ay in ('2040-41', '2041-42')) years,
    (select count(*)::int from public.file_years where ay = '2040-41') fy40, (select count(*)::int from public.file_years where ay = '2041-42') fy41,
    (select count(*)::int from public.item_status where ay = '2040-41') st40, (select count(*)::int from public.item_status where ay = '2041-42') st41,
    (select count(*)::int from public.file_remarks where ay = '2040-41') fr40, (select count(*)::int from public.file_remarks where ay = '2041-42') fr41,
    (select count(*)::int from public.files) files, (select count(*)::int from public.checklist_items) items,
    (select count(*)::int from public.email_outbox) emails, (select count(*)::int from public.sar_notifications) notifications,
    (select count(*)::int from net.requests) requests`)
const beforeYear = await yearRows()
assert.deepEqual([beforeYear.years, beforeYear.fy40, beforeYear.fy41, beforeYear.st40, beforeYear.st41, beforeYear.fr40, beforeYear.fr41], [2, 2, 1, 3, 1, 1, 1])
await as(VIEWER, async () => {
  await rejects(`select public.delete_year_from_all_files('2040-41')`, '42501')
})
await db.exec(`set role anon;`)
await rejects(`select public.delete_year_from_all_files('2040-41')`, '42501')
await db.exec(`reset role;`)
const yearDefiner = await one(`select prosecdef, proconfig from pg_proc where proname = 'delete_year_from_all_files'`)
assert.deepEqual([yearDefiner.prosecdef, yearDefiner.proconfig], [true, ['search_path=""']])
await as(ADMIN, async () => {
  await rejects(`select public.delete_year_from_all_files('  ')`, '22023')
  await rejects(`select public.delete_year_from_all_files(null)`, '22023')
  assert.equal((await rejects(`select public.delete_year_from_all_files(' 2099-00 ')`, 'P0002')).message, 'Year 2099-00 does not exist.')
  // if the log row cannot be written, nothing is deleted
  await db.exec(`reset role; alter table public.activity_log add constraint log_fails check (false) not valid; set role authenticated;`)
  await rejects(`select public.delete_year_from_all_files('2040-41')`, '23514')
  await db.exec(`reset role; alter table public.activity_log drop constraint log_fails; set role authenticated;`)
})
assert.deepEqual(await yearRows(), beforeYear)
await as(ADMIN, async () => {
  assert.deepEqual(await logged(`select public.delete_year_from_all_files(' 2040-41 ')`), [entry('Deleted year 2040-41 from 2 files', null, ['D41', 'A40'])])
  assert.equal((await one(`select public.delete_year_from_all_files('empty year') n`)).n, 0)
  assert.equal((await one(`select what from public.activity_log order by id desc limit 1`)).what, 'Deleted year Empty Year from 0 files')
})
assert.deepEqual(await yearRows(), { ...beforeYear, years: 1, fy40: 0, st40: 0, fr40: 0 })
const leftover = await one(`select
  (select count(*)::int from public.file_years where file_id = 'D41') d41_years,
  (select count(*)::int from public.files where id = 'D13' and container = 'A') d13,
  (select count(*)::int from public.academic_years where ay = 'Empty Year') empty_year,
  (select remark from public.item_status where item_id = 'A40-i1' and ay = '2041-42') kept_item_remark,
  (select remark from public.file_remarks where file_id = 'A40' and ay = '2041-42') kept_file_remark`)
assert.deepEqual(leftover, { d41_years: 0, d13: 1, empty_year: 0, kept_item_remark: 'Kept', kept_file_remark: 'Kept' })
await as(ADMIN, async () => {
  // app.bulk ends with the call: a later edit in the same transaction is logged
  assert.deepEqual(
    (await logged(`begin; select public.delete_year_from_all_files('2041-42'); update public.files set notes = 'after year' where id = 'D13'; commit;`)).map((r) => r.what),
    ['Deleted year 2041-42 from 1 files', 'Edited notes of D13'],
  )
})
const afterYears = await yearRows()
assert.deepEqual([afterYears.emails, afterYears.notifications, afterYears.requests], [beforeYear.emails, beforeYear.notifications, beforeYear.requests])
ok('delete_year_from_all_files: security definer, admin only (viewer and anon refused), clear message for a missing year, all or none, removes every row of the year, D13 and other years untouched, a file may end with no years, one log row, nothing queued')

const pub = await db.query(`select tablename from pg_publication_tables where pubname='supabase_realtime' order by 1`)
assert.equal(pub.rows.length, 11)
for (const t of ['file_remarks', 'file_years', 'sar_submissions', 'sar_notifications']) assert.ok(pub.rows.some((r) => r.tablename === t), t)
ok('11 tables in supabase_realtime, file_remarks, file_years and the SAR tables included')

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

// ---------------------------------------------------------------------------
// SAR report: nodes, submissions, notifications, review and storage.
const TEACHER2 = '00000000-0000-0000-0000-00000000000c'
const ADMIN2 = '00000000-0000-0000-0000-00000000000d'
const NO_PROFILE = '00000000-0000-0000-0000-00000000000e'
await db.exec(`
  insert into auth.users values ('${TEACHER2}'), ('${ADMIN2}'), ('${NO_PROFILE}');
  insert into public.profiles values ('${TEACHER2}', 'Teacher two', 'viewer'), ('${ADMIN2}', 'Second admin', 'admin');
`)
const sarSeed = readFileSync(join(root, 'supabase/sar_seed.sql'), 'utf8')
await db.exec(sarSeed)
await db.exec(sarSeed)
const sarJson = JSON.parse(readFileSync(join(root, 'src/data/sar_seed.json'), 'utf8'))
const nodeCounts = await one(`select count(*)::int n, count(*) filter (where uploadable)::int u,
  sum(marks) filter (where level = 'criterion')::int marks from public.sar_nodes`)
assert.deepEqual(nodeCounts, { n: sarJson.nodes.length, u: sarJson.nodes.filter((x) => x.uploadable).length, marks: 1000 })
assert.equal(nodeCounts.u, 87)
ok(`sar_seed.sql loads twice: ${nodeCounts.n} nodes, ${nodeCounts.u} uploadable, criteria total 1000`)

// A leaf is a node without children: all of them take files, and no header does.
const wrong = await db.query(`select code from public.sar_nodes n
  where uploadable = exists (select 1 from public.sar_nodes c where c.parent_code = n.code)`)
assert.deepEqual(wrong.rows, [])
ok('every SAR leaf is uploadable and no header is')

const sid = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const path = (n, item = '1.1.1', name = 'a.pdf') => `${item}/${sid(n)}/${name}`
const upload = (n, { item = '1.1.1', by, status, name, file = path(n, item) } = {}) => {
  const extra = Object.entries({ uploaded_by: by, status, uploader_name: name }).filter(([, v]) => v !== undefined)
  return `insert into public.sar_submissions (id, item_code, file_path, file_name, mime_type, size_bytes${extra.map(([k]) => `, ${k}`).join('')})
    values ('${sid(n)}', '${item}', '${file}', 'a.pdf', 'application/pdf', 10${extra.map(([, v]) => `, '${v}'`).join('')})`
}
const row = (n) => one(`select status, uploaded_by, uploader_name, remarks, reviewed_by, reviewer_name, reviewed_at is not null reviewed
  from public.sar_submissions where id = '${sid(n)}'`)
const count = async (sql) => (await db.query(sql)).rows.length

await as(VIEWER, async () => {
  await db.exec(upload(1))
  await db.exec(upload(2, { status: 'approved', name: 'Forged name' }))
  await db.exec(upload(3))
  await rejects(upload(4, { by: TEACHER2 }), '42501')
  await rejects(upload(4, { item: '4' }), '23514') // criterion
  await rejects(upload(4, { item: '1.1' }), '23514') // container
  await rejects(upload(4, { file: path(1) }), '23514') // another row's file
  await rejects(upload(4, { file: path(4, '1.1.2') }), '23514') // another item's folder
  await rejects(`update public.sar_submissions set status = 'approved' where id = '${sid(1)}'`, '42501')
  await rejects(`update public.sar_submissions set remarks = 'x'`, '42501')
  await rejects(`truncate public.sar_submissions cascade`, '42501')
  await rejects(`select public.review_submission('${sid(1)}', true, null)`, '42501')
  await rejects(`update public.sar_nodes set title = 'x'`, '42501')
  await rejects(`insert into public.sar_notifications (user_id, submission_id, kind, message) values ('${ADMIN}', '${sid(1)}', 'approved', 'forged')`, '42501')
})
for (const n of [1, 2]) {
  assert.deepEqual(await row(n), { status: 'pending', uploaded_by: VIEWER, uploader_name: 'Viewer one', remarks: null, reviewed_by: null, reviewer_name: null, reviewed: false })
}
await as(NO_PROFILE, async () => rejects(upload(5), '42501'))
await as(TEACHER2, async () => {
  assert.equal(await count(`delete from public.sar_submissions returning id`), 0)
  assert.equal(await count(`select id from public.sar_submissions`), 0) // another teacher's pending rows are hidden
})
ok('a teacher uploads only pending rows for themselves, only on uploadable items, and cannot change a status or touch other rows')

// The live database was seeded before every leaf took files; the migration alone must bring it level.
const TABLE_LEAVES = ['1.5', '4.1', '4.2', '4.3', '4.4', '4.5', '4.6', '5.2', '5.3', '5.5']
const allNodes = async () => (await db.query('select * from public.sar_nodes order by code')).rows
const seeded = await allNodes()
const leafSql = readFileSync(join(dir, '20261203001700_sar_all_leaves_uploadable.sql'), 'utf8')
// Rolled back, so these uploads leave no rows, notifications or mail behind.
await db.exec('begin')
await db.exec(`update public.sar_nodes set uploadable = false, info = 'old' where code in ('${TABLE_LEAVES.join("', '")}')`)
await db.exec(leafSql)
await db.exec(leafSql)
assert.deepEqual(await allNodes(), seeded)
await as(VIEWER, async () => {
  for (const [i, item] of TABLE_LEAVES.entries()) await db.exec(upload(100 + i, { item }))
})
await db.exec('rollback')
ok('the all-leaves migration matches the seed, is safe to run twice, and the ten table sections take uploads')

const notes = async (user) => (await db.query(`select kind, message from public.sar_notifications where user_id = '${user}' order by message, kind`)).rows
const submitted = { kind: 'submitted', message: 'Viewer one uploaded 1.1.1 - please review' }
assert.deepEqual(await notes(ADMIN), [submitted, submitted, submitted])
assert.deepEqual(await notes(ADMIN2), [submitted, submitted, submitted])
assert.deepEqual(await notes(VIEWER), [])

await as(ADMIN, async () => {
  await rejects(`update public.sar_submissions set status = 'approved' where id = '${sid(1)}'`, '42501')
  await rejects(`select public.review_submission('${sid(1)}', false, null)`, '22023')
  await rejects(`select public.review_submission('${sid(1)}', false, E'  \\n ')`, '22023')
  await db.exec(`select public.review_submission('${sid(1)}', false, 'Wrong year')`)
  await db.exec(`select public.review_submission('${sid(2)}', true, null)`)
  await rejects(`select public.review_submission('${sid(1)}', true, null)`, 'P0002')
})
await as(ADMIN2, async () => assert.equal(await count(`select id from public.sar_submissions`), 3))
assert.deepEqual(await row(1), { status: 'rejected', uploaded_by: VIEWER, uploader_name: 'Viewer one', remarks: 'Wrong year', reviewed_by: ADMIN, reviewer_name: 'Department admin', reviewed: true })
assert.equal((await row(2)).status, 'approved')
assert.deepEqual(await notes(VIEWER), [{ kind: 'approved', message: 'Approved: 1.1.1' }, { kind: 'rejected', message: 'Rejected: 1.1.1 - Wrong year' }])
await rejects(`update public.sar_submissions set status = 'rejected' where id = '${sid(3)}'`, '23514') // even as owner, remarks are required
ok('only review_submission changes a status; rejection needs remarks; a non-admin gets 42501; every admin hears of an upload, the uploader of a review')

await as(TEACHER2, async () => {
  assert.equal(await count(`select id from public.sar_submissions`), 0) // pending, approved and rejected alike
  assert.equal(await count(`select * from public.sar_notifications`), 0)
  assert.equal(await count(`update public.sar_notifications set read_at = now() returning id`), 0)
})
await as(VIEWER, async () => {
  assert.equal(await count(`select id from public.sar_submissions`), 3) // own rejected row included
  assert.equal(await count(`select * from public.sar_notifications`), 2)
  assert.equal(await count(`update public.sar_notifications set read_at = now() returning id`), 2)
  await rejects(`update public.sar_notifications set message = 'x'`, '42501')
  await rejects(`delete from public.sar_notifications`, '42501')
  assert.equal(await count(`delete from public.sar_submissions where status <> 'pending' returning id`), 0)
  assert.equal(await count(`delete from public.sar_submissions where id = '${sid(3)}' returning id`), 1)
})
assert.equal(await count(`select 1 from public.sar_notifications where submission_id = '${sid(3)}'`), 0) // cascaded
await as(ADMIN, async () => {
  await db.exec(upload(6))
  assert.deepEqual(await row(6), { status: 'approved', uploaded_by: ADMIN, uploader_name: 'Department admin', remarks: null, reviewed_by: ADMIN, reviewer_name: 'Department admin', reviewed: true })
  assert.equal(await count(`delete from public.sar_submissions where id = '${sid(6)}' returning id`), 1)
})
assert.equal(await count(`select 1 from public.sar_notifications where submission_id = '${sid(6)}'`), 0)
ok('a teacher reads only their own submissions; notifications are private; only read_at is editable; withdraw only while pending; admin uploads are approved and notify nobody')

await db.exec(`set role anon;`)
for (const t of ['sar_nodes', 'sar_submissions', 'sar_notifications']) assert.equal(await count(`select * from public.${t}`), 0, t)
await rejects(upload(7), '42501')
await rejects(`select public.review_submission('${sid(2)}', true, null)`, '42501')
await db.exec(`reset role;`)
ok('anon sees no SAR rows, cannot insert and cannot call review_submission')

for (const [table, columns] of Object.entries(SAR_COLUMNS)) await db.query(`select ${columns} from public.${table} limit 0`)
ok('the columns the SAR repo selects exist')

const bucket = await one(`select public, file_size_limit::int size, allowed_mime_types types from storage.buckets where id = 'sar-evidence'`)
assert.deepEqual([bucket.public, bucket.size, bucket.types.length], [false, 26214400, 12])
assert.ok(!bucket.types.some((t) => /html|svg|zip|octet|x-msdownload/.test(t) && !t.includes('openxmlformats')))
const put = (name, bucketId = 'sar-evidence') => `insert into storage.objects (bucket_id, name) values ('${bucketId}', '${name}')`
await as(VIEWER, async () => {
  for (const n of [1, 2]) await db.exec(put(path(n)))
  await db.exec(put(path(8))) // an upload whose row was never saved
  for (const bad of ['a.html', 'a.svg', 'a.zip', 'a.exe', 'a']) await rejects(put(path(9, '1.1.1', bad)), '42501')
  await rejects(put('loose.pdf'), '42501')
  await rejects(put(path(9), 'other-bucket'), '42501')
})
await db.exec(`set role anon;`)
await rejects(put(path(9)), '42501')
assert.equal(await count(`select * from storage.objects`), 0)
await db.exec(`reset role;`)
await as(NO_PROFILE, async () => {
  await rejects(put(path(9)), '42501')
  assert.equal(await count(`select * from storage.objects`), 0)
})
const names = async () => (await db.query(`select name from storage.objects order by name`)).rows.map((r) => r.name)
await as(TEACHER2, async () => {
  assert.deepEqual(await names(), []) // not another teacher's approved file either
  assert.equal(await count(`delete from storage.objects returning name`), 0)
  await db.exec(put(path(10)))
  assert.deepEqual(await names(), [path(10)])
  assert.equal(await count(`delete from storage.objects returning name`), 1)
})
await as(VIEWER, async () => {
  assert.equal((await names()).length, 3)
  assert.deepEqual((await db.query(`delete from storage.objects returning name`)).rows.map((r) => r.name), [path(8)]) // reviewed files stay
})
await as(ADMIN2, async () => assert.deepEqual(await names(), [path(1), path(2)])) // an admin reads files they did not upload
await as(ADMIN, async () => assert.equal(await count(`delete from storage.objects returning name`), 2))
ok('storage: private bucket, 25 MB, listed types only; anon and accounts without a profile cannot upload; a teacher reads only their own files, an admin all; only pending or unsaved own objects can be deleted')
// ---------------------------------------------------------------------------
// Accounts and faculty links.
const facultyId = async (name) => (await one(`select id from public.faculty where name = '${name}'`)).id
await db.exec(`delete from public.faculty where name in ('Test Link', 'Other Link', 'Shalini M K');
  insert into public.faculty (name) values ('Test Link'), ('Other Link')`)
const linkA = await facultyId('Test Link')
const linkB = await facultyId('Other Link')
const profiles = async () => (await db.query(`select user_id, role, faculty_id from public.profiles order by user_id`)).rows
const unchanged = await profiles()
await as(VIEWER, async () => {
  assert.equal(await count(`update public.profiles set faculty_id = '${linkA}' returning user_id`), 0)
  assert.equal(await count(`update public.profiles set role = 'admin' returning user_id`), 0)
  await rejects(`insert into public.profiles (user_id, display_name, role) values ('${NO_PROFILE}', 'x', 'admin')`, '42501')
  assert.equal(await count(`delete from public.profiles returning user_id`), 0)
  assert.equal(await count(`select * from public.profiles`), 1)
  await rejects(`select public.set_profile_faculty('${VIEWER}', '${linkA}')`, '42501')
  await rejects(`select * from public.list_accounts()`, '42501')
})
await db.exec(`set role anon;`)
await rejects(`select public.set_profile_faculty('${VIEWER}', '${linkA}')`, '42501')
await rejects(`select * from public.list_accounts()`, '42501')
await db.exec(`reset role;`)
assert.deepEqual(await profiles(), unchanged)
const linkOf = async (user) => (await one(`select faculty_id from public.profiles where user_id = '${user}'`)).faculty_id
await as(ADMIN, async () => {
  assert.equal(await count(`update public.profiles set role = 'viewer' returning user_id`), 0)
  assert.equal(await count(`select * from public.list_accounts()`), 4)
  await db.exec(`select public.set_profile_faculty('${VIEWER}', '${linkA}')`)
  await db.exec(`select public.set_profile_faculty('${TEACHER2}', '${linkA}')`) // moves the link
  await rejects(`select public.set_profile_faculty('${NO_PROFILE}', '${linkB}')`, 'P0002')
  await rejects(`select public.set_profile_faculty('${VIEWER}', '${NO_PROFILE}')`, '23503')
})
assert.deepEqual([await linkOf(VIEWER), await linkOf(TEACHER2)], [null, linkA])
await as(ADMIN, async () => db.exec(`select public.set_profile_faculty('${TEACHER2}', null)`))
await as(ADMIN, async () => db.exec(`select public.set_profile_faculty('${VIEWER}', '${linkB}')`))
await db.exec(`delete from public.faculty where id = '${linkB}'`)
assert.equal(await linkOf(VIEWER), null)
ok('no client changes a role or faculty_id; set_profile_faculty and list_accounts are admin only; one account per faculty member')

assert.equal(personKey('Dr.  R. C. (proposed)'), 'r c')
assert.equal(personKey('Miss. Varshini M Acharya'), personKey('varshini m acharya'))
const accountNames = ['Mrs. Test Link', 'Mr. Twin', 'Ms. Nobody Here', 'Mrs. Shalini MK', 'Dr. Same', 'Same']
const facultyNames = ['Test Link', 'Twin', 'Mr. Twin', 'Shalini M K', 'Same']
const matches = matchAccounts(accountNames, facultyNames)
assert.deepEqual(matches.matched, [{ account: 'Mrs. Test Link', faculty: 'Test Link' }])
assert.deepEqual(matches.unmatched, [{ account: 'Ms. Nobody Here', close: [] }, { account: 'Mrs. Shalini MK', close: ['Shalini M K'] }])
assert.deepEqual(matches.ambiguous.map((a) => a.account), ['Mr. Twin', 'Dr. Same', 'Same'])
const sql = linkSql(matches)
assert.ok(sql.includes(`('test link')`))
for (const name of ['twin', 'nobody', 'shalini', 'same']) assert.ok(!sql.toLowerCase().includes(`('${name}`) && !sql.includes(`${name} here`), name)
await db.exec(`update public.profiles set display_name = 'Mrs.  Test. Link' where user_id = '${VIEWER}'`)
await db.exec(sql)
await db.exec(sql)
assert.deepEqual([await linkOf(VIEWER), await linkOf(TEACHER2)], [linkA, null])
await db.exec(readFileSync(join(root, 'supabase/link_profiles_faculty.sql'), 'utf8'))
ok('the matching script reports unmatched and ambiguous names, writes no SQL for them, and its SQL links matched accounts and is re-runnable')
// ---------------------------------------------------------------------------
// super_admin
const SUPER = '00000000-0000-0000-0000-00000000000f'
await db.exec(`insert into auth.users values ('${SUPER}'); insert into public.profiles values ('${SUPER}', 'Head', 'super_admin');`)
const flags = (user) => as(user, () => one(`select public.is_admin() a, public.is_super_admin() s`))
assert.deepEqual(await flags(SUPER), { a: true, s: true })
assert.deepEqual(await flags(ADMIN), { a: true, s: false })
assert.deepEqual(await flags(TEACHER2), { a: false, s: false })
await rejects(`update public.profiles set role = 'owner' where user_id = '${SUPER}'`, '23514')
const rolesBefore = await profiles()
for (const user of [ADMIN, SUPER]) {
  await as(user, async () => {
    assert.equal(await count(`update public.profiles set role = 'viewer' returning user_id`), 0)
    assert.equal(await count(`update public.profiles set role = 'super_admin' returning user_id`), 0)
    assert.equal(await count(`delete from public.profiles returning user_id`), 0)
    await rejects(`select public.release_storage_objects('${VIEWER}')`, '42501')
  })
}
assert.deepEqual(await profiles(), rolesBefore)
assert.equal(
  (await one(`select count(*)::int c from pg_policies where schemaname = 'public' and tablename = 'profiles' and cmd <> 'SELECT'`)).c,
  0,
)
await db.exec(`set role anon;`)
await rejects(`select public.is_super_admin()`, '42501')
await db.exec(`reset role;`)
// a super admin passes the admin policies and is told of uploads
await as(SUPER, async () => assert.equal(await count(`update public.files set notes = 'by head' where id = 'D03' returning id`), 1))
await as(TEACHER2, async () => db.exec(upload(20)))
assert.equal(await count(`select 1 from public.sar_notifications where user_id = '${SUPER}' and submission_id = '${sid(20)}'`), 1)
await db.exec(`insert into storage.objects (bucket_id, name, owner_id) values ('sar-evidence', '${path(21)}', '${TEACHER2}')`)
await db.exec(`set role service_role; select public.release_storage_objects('${TEACHER2}'); reset role;`)
assert.equal((await one(`select owner_id from storage.objects where name = '${path(21)}'`)).owner_id, null)
ok('is_admin covers super_admin; is_super_admin is exact; no client changes a role; only the service role releases storage ownership')

// ---------------------------------------------------------------------------
// Email outbox: privileges, what queues an email, the daily reminder, sending order.
const DEV = '57eea028-994b-40bf-9663-9744b79d91b5'
await db.exec(`
  insert into auth.users values ('${DEV}', 'dev@example.test');
  insert into public.profiles values ('${DEV}', 'Developer', 'admin');
  update auth.users set email = left(id::text, 8) || right(id::text, 2) || '@example.test';
  update public.profiles set faculty_id = null;
  delete from public.sar_submissions;
  delete from public.email_outbox;
  insert into public.faculty (name) values ('Mail Teacher'), ('Mail Other'), ('Mail Admin');
`)
for (const [user, name] of [[VIEWER, 'Mail Teacher'], [TEACHER2, 'Mail Other'], [ADMIN, 'Mail Admin'], [DEV, null]]) {
  if (name) await db.exec(`update public.profiles set faculty_id = '${await facultyId(name)}' where user_id = '${user}'`)
}
const who = { [ADMIN]: 'admin', [ADMIN2]: 'admin2', [SUPER]: 'super', [VIEWER]: 'teacher', [TEACHER2]: 'other', [DEV]: 'developer' }
/** The queued emails as "recipient kind", sorted; then empties the outbox. */
async function queued() {
  const { rows } = await db.query(`select to_user_id, kind, subject, body_text, body_html from public.email_outbox`)
  await db.exec(`delete from public.email_outbox`)
  return rows.map((r) => ({ ...r, tag: `${who[r.to_user_id]} ${r.kind}` })).sort((a, b) => a.tag.localeCompare(b.tag))
}
const tags = async () => (await queued()).map((r) => r.tag)

assert.deepEqual(
  (await db.query(`select relname, relrowsecurity from pg_class where relname in ('email_outbox', 'email_opt_out') order by 1`)).rows,
  [{ relname: 'email_opt_out', relrowsecurity: true }, { relname: 'email_outbox', relrowsecurity: true }],
)
assert.equal((await one(`select count(*)::int c from pg_policies where tablename in ('email_outbox', 'email_opt_out')`)).c, 0)
assert.deepEqual((await db.query(`select user_id from public.email_opt_out`)).rows, [{ user_id: DEV }])
const CLOSED = [
  `select * from public.email_outbox`,
  `insert into public.email_outbox (to_user_id, to_email, subject, body_text, body_html, kind) values ('${VIEWER}', 'x@y.z', 's', 't', 'h', 'assigned')`,
  `select * from public.email_opt_out`,
  `delete from public.email_opt_out`,
  `select * from public.claim_emails()`,
  `select public.finish_emails('{}', null)`,
  `select private.enqueue_email('${VIEWER}', 'assigned', 'forged', 'forged')`,
  `select private.enqueue_daily_reminders()`,
]
for (const user of [VIEWER, ADMIN, SUPER]) await as(user, async () => { for (const q of CLOSED) await rejects(q, '42501') })
await db.exec(`set role anon;`)
for (const q of CLOSED) await rejects(q, '42501')
await db.exec(`reset role;`)
ok('email_outbox and email_opt_out: row-level security on, no policies, closed to anon and every signed-in role; the developer is opted out')

// Notify off (a plain write, the default for every path): nothing is queued.
const CRITERION = `(select min(id) from public.criteria)`
await as(ADMIN2, async () => {
  await db.exec(`insert into public.files (id, code, domain, sort_order, title, maintainer) values ('A90', 'A90', 'A', 90000, 'Mail file', 'Mail Teacher')`)
  await db.exec(`update public.files set maintainer = 'Mail Other' where id = 'A90'`)
  await db.exec(`update public.files set maintainer = 'Mail Teacher', presented_person = 'Mail Other' where id = 'A90'`)
  await db.exec(`update public.criteria set coordinator = 'Mail Teacher' where id = ${CRITERION}`)
})
assert.deepEqual(await tags(), [])
await db.exec(`update public.files set presented_person = '' where id = 'A90'; update public.criteria set coordinator = '' where id = ${CRITERION}`)

// Notify on: the same emails as before Notify existed.
const fileNotify = (patch) => db.exec(`select public.update_file_notify('A90', '${JSON.stringify(patch)}')`)
await as(ADMIN2, () => fileNotify({ maintainer: 'Mail Other (proposed)' }))
let mail = await queued()
assert.deepEqual(mail.map((r) => [r.tag, r.subject, r.body_text]), [
  ['other assigned', 'New work assigned: A90 Mail file', 'You are now the maintainer of file A90 "Mail file".'],
  ['teacher unassigned', 'No longer assigned to you: A90 Mail file', 'You are no longer the maintainer of file A90 "Mail file".'],
])
await as(ADMIN2, () => fileNotify({ maintainer: 'Mrs. Mail Other', notes: 'x' }))
assert.deepEqual(await tags(), []) // the same person, written differently
assert.deepEqual(await one(`select maintainer, notes, title from public.files where id = 'A90'`), { maintainer: 'Mrs. Mail Other', notes: 'x', title: 'Mail file' })
await as(ADMIN2, () => fileNotify({ presented_criteria: 'C3', presented_person: 'Mail Teacher', presented_proposed: false }))
assert.deepEqual(await tags(), ['teacher assigned'])
await as(ADMIN2, () => db.exec(`select public.update_criterion_notify(${CRITERION}, null, ' Mail Teacher ')`))
assert.deepEqual(await tags(), ['teacher assigned'])
assert.equal((await one(`select coordinator from public.criteria where id = ${CRITERION}`)).coordinator, 'Mail Teacher')
const otherId = await facultyId('Mail Other')
await as(ADMIN2, () => db.exec(`select set_config('app.notify', 'on', true); select public.rename_faculty('${otherId}', 'Mail Other R')`))
assert.deepEqual(await tags(), []) // a rename reassigns nothing, even with notify on
const reassign = (from, to, notify) =>
  db.exec(`select public.reassign_faculty('[{"fileId":"A90","from":"${from}","to":"${to}"}]', false${notify === undefined ? '' : `, ${notify}`})`)
await as(ADMIN2, () => reassign('Mail Other R', 'Mail Teacher'))
await as(ADMIN2, () => reassign('Mail Teacher', 'Mail Other R', false))
assert.deepEqual(await tags(), [])
await as(ADMIN2, () => reassign('Mail Other R', 'Mail Teacher', true))
assert.deepEqual(await tags(), ['other unassigned', 'teacher assigned'])
const bulk = (person, notify) =>
  db.exec(`select public.bulk_update_file_criteria(array['A90'], '{"person":"${person}"}'${notify === undefined ? '' : `, ${notify}`})`)
await as(ADMIN2, () => bulk('Mail Other R'))
await as(ADMIN2, () => bulk('Mail Teacher', false))
assert.deepEqual(await tags(), [])
await as(ADMIN2, () => bulk('Mail Other R', true))
assert.deepEqual(await tags(), ['other assigned', 'teacher unassigned']) // the presenter
await as(ADMIN, () => fileNotify({ maintainer: 'Mail Teacher, Mail Admin' }))
assert.deepEqual(await tags(), []) // never the person who did it
await as(ADMIN2, () => fileNotify({ maintainer: 'Mail Teacher' }))
assert.deepEqual(await tags(), ['admin unassigned'])
await db.exec(`insert into public.faculty (name) values ('Mail Dev')`)
await db.exec(`update public.profiles set faculty_id = '${await facultyId('Mail Dev')}' where user_id = '${DEV}'`)
await as(ADMIN2, () => fileNotify({ maintainer: 'Mail Teacher, Mail Dev' }))
assert.deepEqual(await tags(), []) // opted out
await db.exec(`update public.profiles set faculty_id = null where user_id = '${DEV}'; delete from public.faculty where name = 'Mail Dev'`)
// app.notify ends with the call: a later write in the same transaction is silent.
await as(ADMIN2, () => db.exec(`select public.update_file_notify('A90', '{"maintainer":"Mail Teacher"}'); update public.files set maintainer = 'Mail Other R' where id = 'A90'`))
assert.deepEqual(await tags(), [])
await as(ADMIN2, () => db.exec(`select public.bulk_update_file_criteria(array['A90'], '{"person":"Mail Teacher"}', true); update public.files set maintainer = 'Mail Teacher' where id = 'A90'`))
assert.deepEqual(await tags(), ['other unassigned', 'teacher assigned']) // the presenter only
await db.exec(`select set_config('app.notify', 'on', true); update public.files set maintainer = 'Mail Other R' where id = 'A90'`) // nobody signed in
assert.deepEqual(await tags(), [])
// A viewer cannot turn notification on, by function or by setting app.notify.
await as(VIEWER, async () => {
  await rejects(`select public.update_file_notify('A90', '{"maintainer":"Mail Teacher"}')`, '42501')
  await rejects(`select public.update_criterion_notify(${CRITERION}, null, 'Mail Other R')`, '42501')
  await rejects(`select public.bulk_update_file_criteria(array['A90'], '{"person":"Mail Other R"}', true)`, '42501')
  await rejects(`select public.reassign_faculty('[{"fileId":"A90","from":"Mail Other R","to":"Mail Teacher"}]', false, true)`, '42501')
  await db.exec(`select set_config('app.notify', 'on', false)`)
  assert.equal(await count(`update public.files set maintainer = 'Mail Teacher' where id = 'A90' returning id`), 0)
  await db.exec(`select set_config('app.notify', '', false)`)
})
await db.exec(`set role anon;`)
await rejects(`select public.update_file_notify('A90', '{}')`, '42501')
await rejects(`select public.update_criterion_notify('C7', null, null)`, '42501')
await db.exec(`reset role;`)
assert.deepEqual(await tags(), [])
await db.exec(`update public.files set maintainer = 'Mail Teacher', presented_person = '' where id = 'A90'`)
ok('Notify off queues nothing; Notify on (file edit, criterion, reassign, bulk) emails who was added or removed as before; never on renames, the same name rewritten, the actor, opted-out accounts, outside the app, or after the call; viewers and anon are refused')

await as(VIEWER, () => db.exec(upload(30)))
mail = await queued()
assert.deepEqual(mail.map((r) => r.tag), ['admin uploaded', 'admin2 uploaded', 'super uploaded']) // not the developer
assert.ok(mail[0].subject.startsWith('Waiting for your review: Viewer') || mail[0].subject.startsWith('Waiting for your review: Mrs.'), mail[0].subject)
assert.ok(mail[0].subject.includes('uploaded 1.1.1 '), mail[0].subject)
await as(ADMIN, () => db.exec(`select public.review_submission('${sid(30)}', false, 'Wrong <year>')`))
mail = await queued()
assert.deepEqual(mail.map((r) => r.tag), ['teacher rejected'])
assert.ok(mail[0].subject.startsWith('Your upload was rejected: 1.1.1 '), mail[0].subject)
assert.ok(mail[0].body_text.includes('Remarks: Wrong <year>') && mail[0].body_text.includes('upload a corrected file'))
assert.ok(mail[0].body_html.includes('Wrong &lt;year&gt;') && !mail[0].body_html.includes('<year>'))
await as(VIEWER, () => db.exec(upload(31, { item: '1.1.2', file: path(31, '1.1.2') })))
await db.exec(`delete from public.email_outbox`)
await as(ADMIN, () => db.exec(`select public.review_submission('${sid(31)}', true, null)`))
mail = await queued()
assert.deepEqual(mail.map((r) => [r.tag, r.subject.split(':')[0]]), [['teacher approved', 'Your upload was approved']])
await as(ADMIN, () => db.exec(upload(32))) // an admin's own upload is approved at once
assert.deepEqual(await tags(), [])
ok('an upload emails admins and super admins, a review emails the uploader with the remarks; opted-out accounts get nothing')

await db.exec(`
  insert into public.checklist_items (id, file_id, sort_order, label) values ('A90-i1', 'A90', 1, 'One'), ('A90-i2', 'A90', 2, 'Two');
  insert into public.file_years (file_id, ay) values ('A90', '2026-27');
  insert into public.item_status (item_id, ay, sem, status) values ('A90-i2', '2026-27', 'Odd', 'completed');
  delete from public.sar_submissions where id <> '${sid(30)}';
`)
await as(TEACHER2, () => db.exec(upload(33, { item: '1.1.2', file: path(33, '1.1.2') })))
await db.exec(`delete from public.email_outbox`)
const remind = (date) => db.exec(`select private.enqueue_daily_reminders('${date}')`)
await remind('2026-10-15')
await remind('2026-10-15') // replaces what is still unsent
mail = await queued()
assert.deepEqual(mail.map((r) => r.tag), ['admin reminder', 'admin2 reminder', 'super reminder', 'teacher reminder'])
assert.equal(mail[0].body_text, 'SAR uploads waiting for your review: 1.')
const reminder = mail[3].body_text
assert.ok(reminder.includes('(2026-27 Odd semester)') && reminder.includes('- A90 Mail file: 1 item left'), reminder)
assert.ok(/rejected, please upload again:\n- 1\.1\.1 /.test(reminder), reminder)
await remind('2027-02-10')
assert.ok((await queued()).some((r) => r.body_text.includes('(2026-27 Even semester):\n- A90 Mail file: 2 items left')))
await db.exec(`
  update public.item_status set status = 'na' where item_id = 'A90-i2';
  insert into public.item_status (item_id, ay, sem, status) values ('A90-i1', '2026-27', 'Odd', 'completed');
  delete from public.sar_submissions;
  delete from public.email_outbox;
`)
await remind('2026-10-15')
assert.deepEqual(await tags(), [])
ok('the daily reminder lists items left and rejected uploads, counts waiting reviews for admins, and sends nothing when nothing is pending')

const enqueue = (user, kind, item) => db.exec(`select private.enqueue_email('${user}', '${kind}', 'New work assigned: ${item}', 'About ${item}.')`)
await enqueue(VIEWER, 'assigned', 'one')
await enqueue(VIEWER, 'assigned', 'two')
await enqueue(TEACHER2, 'assigned', 'three')
await enqueue(VIEWER, 'approved', 'four')
await enqueue(VIEWER, 'assigned', 'five')
await enqueue(DEV, 'assigned', 'never')
assert.equal((await one(`select count(*)::int c from public.email_outbox`)).c, 5)
// PGlite's clock can give two statements the same time: space them out in enqueue order.
await db.exec(`update public.email_outbox set created_at = now() - interval '1 minute' + interval '1 second' *
  array_position(array['one', 'two', 'three', 'four', 'five'], split_part(subject, ': ', 2))`)
const claim = async (run = 20, day = 400) => {
  await db.exec(`set role service_role`)
  try {
    return (await db.query(`select *, created_at::text created_at from public.claim_emails(${run}, ${day})`)).rows
  } finally {
    await db.exec(`reset role`)
  }
}
const emails = combine(await claim(2))
assert.deepEqual(emails.map((e) => [e.subject, e.ids.length]), [['New work assigned: 3 items', 3], ['New work assigned: three', 1]])
assert.ok(emails[0].text.startsWith('About one.\n\nAbout two.\n\nAbout five.\n\n--\n'), emails[0].text)
for (const part of ['https://file-tracking-dashboard.vercel.app', 'Computer Science and Engineering', 'Mysore']) {
  assert.ok(emails[0].text.includes(part) && emails[0].html.includes(part), part)
}
assert.ok(!/<img|src=/.test(emails[0].html))
assert.equal((await claim()).length, 1) // the group left over
assert.equal((await claim()).length, 0) // just taken: nothing is due
const ids = `'{${emails[0].ids.join(',')}}'`
await db.exec(`select public.finish_emails(${ids}, 'timed out'); select public.finish_emails('{${emails[1].ids}}', null)`)
assert.deepEqual(
  await one(`select count(*) filter (where sent_at is not null)::int sent, count(*) filter (where last_error = 'timed out')::int failed from public.email_outbox`),
  { sent: 1, failed: 3 },
)
const later = () => db.exec(`update public.email_outbox set claimed_at = now() - interval '11 minutes' where sent_at is null`)
await later()
assert.equal((await claim(20, 1)).length, 0) // the daily limit is used up
assert.equal((await claim(20, 2)).length > 0, true)
for (let attempt = 0; attempt < 10; attempt++) {
  await later()
  await claim()
}
assert.deepEqual((await db.query(`select distinct attempts from public.email_outbox where sent_at is null`)).rows, [{ attempts: 5 }])
await db.exec(`delete from public.email_outbox`)
ok('claim_emails: one email per recipient and kind, capped per run and per day, retried after 10 minutes, given up after 5 attempts')

const jobs = (await db.query(`select jobname, schedule, command from cron.job order by jobname`)).rows
assert.deepEqual(jobs.map((j) => [j.jobname, j.schedule]), [
  ['daily-reminder-emails', '30 2 * * *'],
  ['purge-old-emails', '0 21 * * 0'],
  ['send-emails', '* * * * *'],
])
const [reminders, purge, { command: send }] = jobs
await db.exec(reminders.command)
await enqueue(VIEWER, 'assigned', 'one')
await db.exec(send) // no vault secrets yet: calls nothing
assert.equal((await one(`select count(*)::int c from net.requests`)).c, 0)
await db.exec(`insert into vault.decrypted_secrets values ('project_url', 'https://ref.supabase.co/'), ('function_secret', 'test-value')`)
await db.exec(send)
await db.exec(`delete from public.email_outbox`)
await db.exec(send) // nothing waiting: calls nothing
assert.deepEqual((await db.query(`select url, headers->>'x-function-secret' secret from net.requests`)).rows, [
  { url: 'https://ref.supabase.co/functions/v1/send-emails', secret: 'test-value' },
])
ok('cron: send-emails every minute with the vault URL and secret, only when mail waits; reminders at 02:30 UTC')

// Retention: the migration can run twice, and only old sent or given-up rows go.
await db.exec(readFileSync(join(dir, '20261203001800_email_retention.sql'), 'utf8'))
assert.deepEqual((await db.query(`select jobname, schedule, command from cron.job where jobname = 'purge-old-emails'`)).rows, [purge])
// [name, days since queued, days since sent (null: unsent), attempts]
const aged = [
  ['sent 31 days ago', 40, 31, 1],
  ['sent 31 days ago on the last try', 40, 31, 5],
  ['sent 29 days ago', 40, 29, 1],
  ['queued long ago, sent today', 90, 0, 2],
  ['given up 31 days ago', 31, null, 5],
  ['given up, over the limit', 31, null, 6],
  ['given up 29 days ago', 29, null, 5],
  ['old, still being tried', 90, null, 4],
  ['old, never tried', 90, null, 0],
]
for (const [name, queued, sent, attempts] of aged) {
  await db.exec(`insert into public.email_outbox (to_user_id, to_email, kind, subject, body_text, body_html, created_at, sent_at, attempts)
    values ('${VIEWER}', 'x@example.edu', 'assigned', '${name}', 't', 'h', now() - interval '${queued} days',
      ${sent === null ? 'null' : `now() - interval '${sent} days'`}, ${attempts})`)
}
await db.exec(purge.command)
await db.exec(purge.command) // running it again deletes nothing more
assert.deepEqual(
  (await db.query(`select subject from public.email_outbox order by subject`)).rows.map((r) => r.subject),
  ['given up 29 days ago', 'old, never tried', 'old, still being tried', 'queued long ago, sent today', 'sent 29 days ago'],
)
await db.exec(`delete from public.email_outbox`)
ok('email retention: Sundays 21:00 UTC, safe to re-run; deletes rows sent or given up over 30 days ago and no row that can still be sent')

// Checklist reset: run the migration again on fresh data. It clears every status, keeps item
// remarks (status back to not_completed), drops years before 2022 with their rows, logs once,
// and a third run changes nothing.
{
  const reset = readFileSync(join(dir, '20261207000100_reset_checklists.sql'), 'utf8')
  await db.exec(reset) // clears what earlier checks left
  // Data from before the year check: lift it to add 2019-20, as an older database may hold.
  await db.exec(`
    alter table public.academic_years drop constraint academic_years_from_2022;
    insert into public.academic_years (ay) values ('2019-20');
    insert into public.files (id, code, domain, sort_order, title, maintainer, presented_criteria, presented_person, related_criteria, container)
      values ('D91', 'D91', 'D', 91000, 'Reset check', 'Gagan P', '', '', '{}', null);
    insert into public.file_years (file_id, ay) values ('D91', '2019-20'), ('D91', '2022-23'), ('D91', '2026-27');
    insert into public.checklist_items (id, file_id, sort_order, label) values ('D91-1', 'D91', 1, 'one'), ('D91-2', 'D91', 2, 'two');
    insert into public.item_status (item_id, ay, sem, status, remark) values
      ('D91-1', '2026-27', 'Odd', 'completed', null),
      ('D91-1', '2026-27', 'Even', 'not_completed', null),
      ('D91-2', '2022-23', 'Odd', 'na', 'Signed copy pending'),
      ('D91-2', '2026-27', 'Odd', 'partial', null),
      ('D91-1', '2019-20', 'Odd', 'completed', null);
    insert into public.file_remarks (file_id, ay, sem, remark) values ('D91', '2026-27', 'Odd', 'kept'), ('D91', '2019-20', 'Even', 'old');
  `)
  assert.deepEqual(await logged(reset), [
    { who: 'System', what: 'Checklist reset: cleared 4 statuses in every year; deleted years before 2022-23: 2019-20', file_id: null, file_codes: [] },
  ])
  assert.deepEqual((await db.query(`select item_id, ay, sem, status, remark from public.item_status order by item_id, ay, sem`)).rows, [
    { item_id: 'D91-2', ay: '2022-23', sem: 'Odd', status: 'not_completed', remark: 'Signed copy pending' },
  ])
  assert.equal((await one(`select count(*)::int c from public.item_status where status <> 'not_completed'`)).c, 0)
  assert.deepEqual((await db.query(`select ay from public.file_years where file_id = 'D91' order by ay`)).rows.map((r) => r.ay), ['2022-23', '2026-27'])
  assert.deepEqual((await db.query(`select ay, remark from public.file_remarks where file_id = 'D91'`)).rows, [{ ay: '2026-27', remark: 'kept' }])
  assert.equal((await one(`select count(*)::int c from public.academic_years where substring(ay from '^[0-9]{4}')::int < 2022`)).c, 0)
  assert.equal((await one(`select count(*)::int c from public.checklist_items where file_id = 'D91'`)).c, 2)
  assert.equal((await one(`select count(*)::int c from public.faculty`)).c > 0, true)
  assert.deepEqual(await logged(reset), []) // nothing left to change
  // The year check is back: nothing before 2022, while 2022, 2022-23 and labels without a leading year are fine.
  await rejects(`insert into public.academic_years (ay) values ('2021-22')`, '23514')
  await rejects(`insert into public.academic_years (ay) values ('1999')`, '23514')
  await db.exec(`insert into public.academic_years (ay) values ('2022'), ('Summer 2019'); delete from public.academic_years where ay in ('2022', 'Summer 2019')`)
  await as(ADMIN, () => rejects(`select public.add_academic_year('2021-22')`, '23514'))
  await db.exec(`delete from public.files where id = 'D91'`)
}
ok('checklist reset: clears every status, keeps item remarks, drops years before 2022 with their rows, logs once, safe to re-run')

// No server secret in the app or in anything committed.
const secretsIn = (text) => [
  ...(text.match(/sb_secret_[A-Za-z0-9_-]{16,}/g) ?? []),
  ...(text.match(/\b(GMAIL_APP_PASSWORD|FUNCTION_SECRET|SUPABASE_SERVICE_ROLE_KEY)\b[ \t]*[=:][ \t]*["']?[A-Za-z0-9+/_-]{8,}/g) ?? []),
  ...[...text.matchAll(/eyJ[\w-]+\.(eyJ[\w-]+)\.[\w-]{10,}/g)].filter((m) => Buffer.from(m[1], 'base64url').toString().includes('service_role')).map((m) => m[0]),
]
const jwt = ['{"alg":"HS256"}', '{"role":"service_role"}'].map((s) => Buffer.from(s).toString('base64url')).join('.') + '.0123456789abcdef'
assert.equal(secretsIn(`sb_${'secret'}_${'a'.repeat(20)} GMAIL_APP_${'PASSWORD'}=abcdabcdabcdabcd ${jwt}`).length, 3)
const tracked = execFileSync('git', ['ls-files', '-co', '--exclude-standard', 'src', 'supabase', 'scripts', 'docs', 'public', '*.md', '*.json', '*.ts', '*.html', '.env.example'], { cwd: root, encoding: 'utf8' })
  .split('\n')
  // The untracked task prompt and chat export are never committed.
  .filter((f) => f && !/\.(png|jpe?g|svg|pdf|docx|ico)$/i.test(f) && !/^Claude|^CLAUDE_CODE_PROMPT/.test(f))
for (const f of tracked) {
  const text = readFileSync(join(root, f), 'utf8')
  assert.equal(secretsIn(text).length, 0, `a secret in ${f}`)
  if (f.startsWith('src/')) assert.ok(!/SERVICE_ROLE|GMAIL_|FUNCTION_SECRET/.test(text), `${f} names a server-only secret`)
}
ok(`no service-role key or SMTP secret in src/ or ${tracked.length} other files; src/ does not read server secrets`)

console.log('All SQL checks passed.')
