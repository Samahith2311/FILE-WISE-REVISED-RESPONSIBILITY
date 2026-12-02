-- The only way a submission's status changes. Security definer because nobody holds an
-- update grant on sar_submissions; the admin check below is the gate.
create or replace function public.review_submission(p_id uuid, p_approve boolean, p_remarks text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_remarks text := nullif(public.trim_ws(p_remarks), '');
begin
  if not public.is_admin() then
    raise exception 'Only the admin can make changes.' using errcode = '42501';
  end if;
  if p_approve is null then
    raise exception 'Choose approve or reject.' using errcode = '22023';
  end if;
  if not p_approve and v_remarks is null then
    raise exception 'Remarks are required to reject a file.' using errcode = '22023';
  end if;
  update public.sar_submissions
  set status = case when p_approve then 'approved' else 'rejected' end,
      remarks = v_remarks,
      reviewed_by = auth.uid(),
      reviewer_name = (select display_name from public.profiles where user_id = auth.uid()),
      reviewed_at = now()
  where id = p_id and status = 'pending';
  if not found then
    raise exception 'This file is no longer waiting for review.' using errcode = 'P0002';
  end if;
end;
$$;

revoke execute on function public.review_submission(uuid, boolean, text) from public, anon;
grant execute on function public.review_submission(uuid, boolean, text) to authenticated;

notify pgrst, 'reload schema';
