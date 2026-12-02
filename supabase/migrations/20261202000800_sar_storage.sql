-- Private bucket for SAR evidence. Files are reached only through short-lived signed URLs.
-- The size limit and type list are enforced by the Storage service.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'sar-evidence', 'sar-evidence', false, 26214400,
  array[
    'image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/csv',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'text/plain'
  ]
)
on conflict (id) do update
set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- The exists() runs under sar_submissions' own policy, so another teacher's rejected
-- file cannot be read here either.
create policy "sar-evidence: read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'sar-evidence'
    and exists (select 1 from public.profiles p where p.user_id = (select auth.uid()))
    and (
      (select public.is_admin())
      or owner_id = (select auth.uid())::text
      or exists (select 1 from public.sar_submissions s where s.file_path = objects.name)
    )
  );

-- Path ${item_code}/${submission id}/${file name}, with an allowed extension.
create policy "sar-evidence: upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'sar-evidence'
    and exists (select 1 from public.profiles p where p.user_id = (select auth.uid()))
    and lower(name) ~ '^[^/]+/[0-9a-f-]{36}/[^/]+\.(jpg|jpeg|png|webp|pdf|doc|docx|xls|xlsx|csv|ppt|pptx|txt)$'
  );

-- The uploader may delete their own object until it is reviewed (which also covers an
-- upload whose row was never saved); the admin may delete any.
create policy "sar-evidence: delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'sar-evidence'
    and (
      (select public.is_admin())
      or (
        owner_id = (select auth.uid())::text
        and not exists (select 1 from public.sar_submissions s where s.file_path = objects.name and s.status <> 'pending')
      )
    )
  );
