-- A teacher sees only their own SAR evidence; the admin sees everything. This replaces the
-- two read policies of 20261202000400 and 20261202000800. The insert, delete and (absent)
-- update rules are unchanged. Realtime applies the new select policy by itself.

drop policy "sar_submissions: read" on public.sar_submissions;
create policy "sar_submissions: read" on public.sar_submissions
  for select to authenticated
  using (uploaded_by = (select auth.uid()) or (select public.is_admin()));

-- The uploader of an object is its owner_id, as in the delete policy.
drop policy "sar-evidence: read" on storage.objects;
create policy "sar-evidence: read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'sar-evidence'
    and exists (select 1 from public.profiles p where p.user_id = (select auth.uid()))
    and ((select public.is_admin()) or owner_id = (select auth.uid())::text)
  );
