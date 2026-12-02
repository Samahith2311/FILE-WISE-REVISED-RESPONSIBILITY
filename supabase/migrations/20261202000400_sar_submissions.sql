-- One row per evidence file uploaded against a SAR item. This table is the audit
-- trail (who, when, who reviewed, remarks); teacher actions are not written to
-- activity_log, which is for admin edits only.
create table public.sar_submissions (
  id uuid primary key default gen_random_uuid(),
  item_code text not null references public.sar_nodes (code),
  uploaded_by uuid default auth.uid() references auth.users (id) on delete set null,
  uploader_name text not null default '',
  file_path text not null unique,
  file_name text not null check (public.trim_ws(file_name) <> ''),
  mime_type text not null check (mime_type in (
    'image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/csv',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'text/plain'
  )),
  size_bytes bigint not null check (size_bytes between 0 and 26214400),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  remarks text,
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewer_name text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  check (status <> 'rejected' or public.trim_ws(remarks) <> ''),
  -- ${item_code}/${submission id}/${file name}: a row can never point at another row's file.
  check (starts_with(file_path, item_code || '/' || id::text || '/') and file_path ~ '^[^/]+/[^/]+/[^/]+$')
);

create index sar_submissions_item_status_idx on public.sar_submissions (item_code, status);
create index sar_submissions_uploaded_by_idx on public.sar_submissions (uploaded_by);
create index sar_submissions_reviewed_by_idx on public.sar_submissions (reviewed_by);

-- Only uploadable items take files. The name, status and review fields are set here,
-- whatever the client sends: a teacher's upload is pending, the admin's is approved.
create or replace function private.sar_submission_defaults()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.sar_nodes where code = new.item_code and uploadable) then
    raise exception 'Evidence can only be uploaded to an uploadable SAR item.' using errcode = '23514';
  end if;
  new.uploader_name := coalesce((select display_name from public.profiles where user_id = new.uploaded_by), '');
  new.created_at := now();
  new.remarks := null;
  if public.is_admin() then
    new.status := 'approved';
    new.reviewed_by := auth.uid();
    new.reviewer_name := new.uploader_name;
    new.reviewed_at := now();
  else
    new.status := 'pending';
    new.reviewed_by := null;
    new.reviewer_name := null;
    new.reviewed_at := null;
  end if;
  return new;
end;
$$;

revoke execute on function private.sar_submission_defaults() from public, anon;

create trigger sar_submissions_defaults
  before insert on public.sar_submissions
  for each row execute function private.sar_submission_defaults();

alter table public.sar_submissions enable row level security;

-- Pending and approved rows are visible to every signed-in user. A rejected row (and its
-- remarks) only to its uploader and the admin.
create policy "sar_submissions: read" on public.sar_submissions
  for select to authenticated
  using (status <> 'rejected' or uploaded_by = (select auth.uid()) or (select public.is_admin()));

create policy "sar_submissions: upload own" on public.sar_submissions
  for insert to authenticated
  with check (
    uploaded_by = (select auth.uid())
    and (status = 'pending' or (select public.is_admin()))
    and exists (select 1 from public.profiles p where p.user_id = (select auth.uid()))
  );

-- Withdraw: the uploader while pending; the admin any row. There is no update policy:
-- status changes only through review_submission.
create policy "sar_submissions: delete" on public.sar_submissions
  for delete to authenticated
  using ((uploaded_by = (select auth.uid()) and status = 'pending') or (select public.is_admin()));

revoke update, truncate on public.sar_submissions from anon, authenticated;
revoke insert, delete on public.sar_submissions from anon;
