-- The admin's remark on one file in one academic year and semester, usually saying
-- why the file is not complete. A missing row means no remark; the app deletes the
-- row when the remark is cleared.
create table public.file_remarks (
  file_id text not null references public.files (id) on delete cascade,
  ay text not null references public.academic_years (ay) on delete cascade,
  sem text not null check (sem in ('Odd', 'Even')),
  remark text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  primary key (file_id, ay, sem)
);

-- file_id is covered by the primary key; ay by this index.
create index file_remarks_ay_sem_idx on public.file_remarks (ay, sem);
create index file_remarks_updated_by_idx on public.file_remarks (updated_by);

alter table public.file_remarks enable row level security;

create policy "file_remarks: signed-in users read" on public.file_remarks
  for select to authenticated using (true);
create policy "file_remarks: admin inserts" on public.file_remarks
  for insert to authenticated with check ((select public.is_admin()));
create policy "file_remarks: admin updates" on public.file_remarks
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "file_remarks: admin deletes" on public.file_remarks
  for delete to authenticated using ((select public.is_admin()));

alter publication supabase_realtime add table public.file_remarks;

-- One activity_log row per remark change, in the same transaction. The wording
-- matches LocalRepo.setRemark; keep them in step.
-- Deleting a file cascades to its remarks; only the file is logged.
create or replace function private.log_file_remarks()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_code text;
begin
  if private.skip_log() or (tg_op = 'UPDATE' and new.remark is not distinct from old.remark) then
    return null;
  end if;
  if tg_op = 'DELETE' then
    select code into v_code from public.files where id = old.file_id;
    if not found then
      return null; -- cascaded from deleting the file, which logs itself
    end if;
    perform private.log_activity(format('Removed remark on %s (%s %s)', v_code, old.ay, old.sem), old.file_id, '{}');
  else
    select code into v_code from public.files where id = new.file_id;
    perform private.log_activity(format('Edited remark on %s (%s %s)', v_code, new.ay, new.sem), new.file_id, '{}');
  end if;
  return null;
end;
$$;

-- Trigger functions run when the trigger fires; nobody needs to call them.
revoke execute on function private.log_file_remarks() from public, anon;

create trigger file_remarks_log after insert or update or delete on public.file_remarks
  for each row execute function private.log_file_remarks();
