-- The academic years each file is tracked in. A file's total score averages its
-- periods over these years up to today; a year not listed here does not count for
-- that file. academic_years stays the catalogue of valid years. Container files
-- (D13) have no rows.
create table public.file_years (
  file_id text not null references public.files (id) on delete cascade,
  ay text not null references public.academic_years (ay) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (file_id, ay)
);

-- file_id is covered by the primary key; ay by this index.
create index file_years_ay_idx on public.file_years (ay);

alter table public.file_years enable row level security;

create policy "file_years: signed-in users read" on public.file_years
  for select to authenticated using (true);
create policy "file_years: admin inserts" on public.file_years
  for insert to authenticated with check ((select public.is_admin()));
create policy "file_years: admin updates" on public.file_years
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "file_years: admin deletes" on public.file_years
  for delete to authenticated using ((select public.is_admin()));

alter publication supabase_realtime add table public.file_years;

-- One activity_log row per statement per file, in the same transaction. The wording
-- matches LocalRepo (which adds one year per action); keep them in step.
-- Joining public.files leaves out files that are gone, so deleting a file cascades
-- to its years and logs only the file.
create or replace function private.log_file_years()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if private.skip_log() then
    return null;
  end if;
  perform private.log_activity(
    format(
      case when tg_op = 'INSERT' then 'Added year%s %s to %s' else 'Removed year%s %s from %s' end,
      case when c.n > 1 then 's' else '' end, c.ays, f.code
    ),
    f.id,
    '{}'
  )
  from (
    select file_id, string_agg(ay, ', ' order by ay) as ays, count(*) as n
    from changed
    group by file_id
  ) c
  join public.files f on f.id = c.file_id;
  return null;
end;
$$;

-- Trigger functions run when the trigger fires; nobody needs to call them.
revoke execute on function private.log_file_years() from public, anon;

create trigger file_years_log_insert after insert on public.file_years
  referencing new table as changed
  for each statement execute function private.log_file_years();
create trigger file_years_log_delete after delete on public.file_years
  referencing old table as changed
  for each statement execute function private.log_file_years();
