-- ============================================================================
-- DESTRUCTIVE: ERASES CHECKLIST PROGRESS. BACK UP FIRST.
-- Follow supabase/backup_before_reset.md and keep the backup files before running
-- `supabase db push`. There is no undo other than restoring that backup.
-- ============================================================================
--
-- What it deletes:
--   * Every checklist status (Completed, Partial, N/A) of every item, in every year and
--     semester of every file. Each item reads as Not completed again (a missing
--     item_status row means Not completed). A row that also holds an item remark is kept
--     with its remark, and its status set to not_completed.
--   * Years that start before 2022 (such as "2021-22"), from the catalogue
--     (academic_years). On delete cascade takes their file_years, item_status rows (with
--     item remarks) and file_remarks, as Settings > Delete > Delete a year does. These
--     three tables are the only ones that reference academic_years. Labels without a
--     leading year ("Summer 2028") are kept.
--
-- What it keeps: files, checklist items, faculty, criteria, accounts (auth.users,
-- profiles), SAR data (sar_nodes, sar_submissions, sar_notifications, storage), email
-- tables, the activity log, the years from 2022-23 on with their file_years and
-- semesters, and the file remarks and item remarks of those years.
--
-- Afterwards a check refuses any year that starts before 2022, so 2022-23 Odd stays the
-- first period. The app refuses such years too (checkYearLabel in src/repo/shared.ts).
--
-- Re-runnable: a second run finds nothing to change and writes no log row.
-- app.bulk keeps the per-row log triggers quiet (it is transaction-local, and the block
-- sets it off again); one summary row goes to the activity log when anything changed.

do $$
declare
  v_years text[];
  v_statuses int;
begin
  perform set_config('app.bulk', 'on', true);

  -- Counted first, so statuses of the deleted years count too.
  select count(*)::int into v_statuses from public.item_status where status <> 'not_completed';

  select coalesce(array_agg(ay order by ay), '{}') into v_years
  from public.academic_years
  where substring(ay from '^[0-9]{4}')::int < 2022;

  delete from public.academic_years where ay = any (v_years);

  -- A row without a remark holds only a status: delete it. A row with a remark keeps it.
  delete from public.item_status where remark is null;
  update public.item_status set status = 'not_completed' where status <> 'not_completed';

  if v_statuses > 0 or cardinality(v_years) > 0 then
    insert into public.activity_log (who, what)
    values (
      'System',
      concat_ws('; ',
        format('Checklist reset: cleared %s %s in every year', v_statuses, case when v_statuses = 1 then 'status' else 'statuses' end),
        case when cardinality(v_years) > 0 then format('deleted years before 2022-23: %s', array_to_string(v_years, ', ')) end)
    );
  end if;

  perform set_config('app.bulk', 'off', true);
end;
$$;

alter table public.academic_years drop constraint if exists academic_years_from_2022;
alter table public.academic_years add constraint academic_years_from_2022
  check (substring(ay from '^[0-9]{4}') is null or substring(ay from '^[0-9]{4}')::int >= 2022);

notify pgrst, 'reload schema';
