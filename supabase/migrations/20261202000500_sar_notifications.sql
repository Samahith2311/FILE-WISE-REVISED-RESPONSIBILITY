-- Messages to one person about a submission. Written only by the triggers below.
create table public.sar_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  submission_id uuid not null references public.sar_submissions (id) on delete cascade,
  kind text not null check (kind in ('submitted', 'approved', 'rejected')),
  message text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index sar_notifications_user_id_idx on public.sar_notifications (user_id, created_at desc);
create index sar_notifications_submission_id_idx on public.sar_notifications (submission_id);

alter table public.sar_notifications enable row level security;

create policy "sar_notifications: read own" on public.sar_notifications
  for select to authenticated using (user_id = (select auth.uid()));
create policy "sar_notifications: mark own read" on public.sar_notifications
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Only read_at may change, and only on one's own rows.
revoke insert, update, delete, truncate on public.sar_notifications from anon, authenticated;
grant update (read_at) on public.sar_notifications to authenticated;

-- A teacher's upload (pending) notifies every admin.
create or replace function private.sar_notify_submitted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'pending' then
    insert into public.sar_notifications (user_id, submission_id, kind, message)
    select p.user_id, new.id, 'submitted', format('%s uploaded %s - please review', new.uploader_name, new.item_code)
    from public.profiles p
    where p.role = 'admin';
  end if;
  return null;
end;
$$;

-- A review notifies the uploader.
create or replace function private.sar_notify_reviewed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from old.status and new.status in ('approved', 'rejected') and new.uploaded_by is not null then
    insert into public.sar_notifications (user_id, submission_id, kind, message)
    values (
      new.uploaded_by, new.id, new.status,
      case when new.status = 'approved' then format('Approved: %s', new.item_code)
        else format('Rejected: %s - %s', new.item_code, new.remarks) end
    );
  end if;
  return null;
end;
$$;

revoke execute on function private.sar_notify_submitted() from public, anon;
revoke execute on function private.sar_notify_reviewed() from public, anon;

create trigger sar_submissions_notify_submitted
  after insert on public.sar_submissions
  for each row execute function private.sar_notify_submitted();
create trigger sar_submissions_notify_reviewed
  after update of status on public.sar_submissions
  for each row execute function private.sar_notify_reviewed();
