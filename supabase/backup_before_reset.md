# Back up before the checklist reset

`supabase/migrations/20261207000100_reset_checklists.sql` erases every checklist status (Completed, Partial, N/A) in every year. It also deletes any year that starts before 2022, together with that year's file years, statuses, item remarks and file remarks. Only a backup can undo it. Take **both** backups below before you push.

The tables the reset changes:

| Table | What the reset does |
|---|---|
| `public.item_status` | Deletes every row without an item remark. Rows with a remark keep the remark, with the status set to `not_completed`. |
| `public.academic_years` | Deletes years that start before 2022 and adds a check that refuses them. |
| `public.file_years` | Loses the rows of deleted years (cascade). |
| `public.file_remarks` | Loses the rows of deleted years (cascade). |
| `public.activity_log` | Gains one "Checklist reset" row. |

## 1. Count what is there now

Run this in the Supabase dashboard, **SQL Editor**, and save the result (screenshot or copy). You will compare it after restoring.

```sql
select
  (select count(*) from public.item_status) as item_status_rows,
  (select count(*) from public.item_status where status <> 'not_completed') as statuses_set,
  (select count(*) from public.item_status where remark is not null) as item_remarks,
  (select count(*) from public.file_remarks) as file_remarks,
  (select count(*) from public.file_years) as file_years,
  (select string_agg(ay, ', ' order by ay) from public.academic_years) as years;
```

## 2. Backup A: a copy inside the database (fastest to restore)

Run this in the SQL Editor. It copies the four tables into a new schema, `backup_20261207`. The API does not expose that schema, and nobody but the database owner can read it.

```sql
create schema if not exists backup_20261207;
revoke all on schema backup_20261207 from public, anon, authenticated;

create table backup_20261207.item_status    as table public.item_status;
create table backup_20261207.academic_years as table public.academic_years;
create table backup_20261207.file_years     as table public.file_years;
create table backup_20261207.file_remarks   as table public.file_remarks;

-- Must match the counts from step 1.
select
  (select count(*) from backup_20261207.item_status) as item_status_rows,
  (select count(*) from backup_20261207.file_remarks) as file_remarks,
  (select count(*) from backup_20261207.file_years) as file_years,
  (select count(*) from backup_20261207.academic_years) as years;
```

If `create table` says the table already exists, an earlier backup is there. Rename the schema in every line (for example `backup_20261207b`), and do not drop the old one.

## 3. Backup B: a file outside the database

Pick one of these. Save the file **outside the project folder**, never in git: it holds names and remarks.

**Option 1: CSV from the SQL Editor (no tools needed).** Run each query below on its own. Then use **Export > Download CSV** above the results. Check the row count against step 1.

```sql
select * from public.item_status    order by item_id, ay, sem;
select * from public.file_remarks   order by file_id, ay, sem;
select * from public.file_years     order by file_id, ay;
select * from public.academic_years order by ay;
```

**Option 2: a SQL dump with the Supabase CLI** (needs Docker running, and the project linked as for `db push`):

```bash
supabase db dump --linked --data-only --schema public -f "<folder outside the repo>/before_reset_data.sql"
```

**Option 3: `pg_dump`** (its version must be the same as the server's Postgres or newer). Take the connection string from the dashboard: **Connect > Session pooler** (port 5432).

```bash
pg_dump "<session pooler connection string>" --data-only --inserts --on-conflict-do-nothing \
  --table=public.item_status --table=public.academic_years --table=public.file_years --table=public.file_remarks \
  -f "<folder outside the repo>/before_reset_checklists.sql"
```

## 4. Then push

1. `npx supabase db push --dry-run`. The list must show only `20261207000100_reset_checklists.sql`.
2. `npx supabase db push --remote`.
3. Run step 1's query again. `statuses_set` must be `0`, and `years` must start at `2022-23`.
4. Ask everyone to reload the app.

## Restore from Backup A

Run this in the SQL Editor, all at once. It puts back every status and remark from the backup. Rows of a file or checklist item deleted since the backup are skipped. In the SQL Editor no one is signed in, so the activity log stays quiet.

```sql
begin;

-- Years from 2022-23 on that the backup has and the database lacks.
insert into public.academic_years
select b.* from backup_20261207.academic_years b
where substring(b.ay from '^[0-9]{4}') is null or substring(b.ay from '^[0-9]{4}')::int >= 2022
on conflict do nothing;

insert into public.file_years
select b.* from backup_20261207.file_years b
where exists (select 1 from public.files f where f.id = b.file_id)
  and exists (select 1 from public.academic_years y where y.ay = b.ay)
on conflict do nothing;

insert into public.file_remarks
select b.* from backup_20261207.file_remarks b
where exists (select 1 from public.files f where f.id = b.file_id)
  and exists (select 1 from public.academic_years y where y.ay = b.ay)
on conflict (file_id, ay, sem) do update set remark = excluded.remark, updated_at = excluded.updated_at, updated_by = excluded.updated_by;

insert into public.item_status
select b.* from backup_20261207.item_status b
where exists (select 1 from public.checklist_items i where i.id = b.item_id)
  and exists (select 1 from public.academic_years y where y.ay = b.ay)
on conflict (item_id, ay, sem) do update
  set status = excluded.status, remark = excluded.remark, updated_at = excluded.updated_at, updated_by = excluded.updated_by;

commit;
```

Then run step 1's query and compare it with the counts you saved. Ask everyone to reload the app.

**Years before 2022.** The restore above skips them, because the new check refuses them. To restore them too, first run `alter table public.academic_years drop constraint academic_years_from_2022;`. Then remove the `where substring(...)` line from the first insert and run the restore. The app will show those years again.

When you no longer need the backup: `drop schema backup_20261207 cascade;`

## Restore from a file (Backup B)

- **CSV:** in the dashboard, open **Table Editor**, pick the table, and choose **Insert > Import data from CSV**. Import the tables in this order: `academic_years`, `file_years`, `file_remarks`, `item_status`. For `item_status`, first run `delete from public.item_status;` in the SQL Editor. The backup holds every row that is left, so nothing is lost. Rows already in the other three tables will clash; import only the rows that are missing.
- **SQL file (Option 3):** run `delete from public.item_status;` in the SQL Editor first. Then run `psql "<session pooler connection string>" -f "<file>"`. Rows already present are skipped. A row for a year before 2022 fails with a check error and is skipped too, unless you drop the check as shown above.
- **SQL file (Option 2)** holds every public table. Do not run all of it on the live database: it would clash with the rows already there. Copy the parts for `academic_years`, `file_years`, `file_remarks` and `item_status` into the SQL Editor instead, after `delete from public.item_status;`.
