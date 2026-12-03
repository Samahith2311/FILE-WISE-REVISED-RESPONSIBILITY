-- Settings > Delete files: deletes the chosen files in one transaction, all or none.
-- Each file's items, statuses, remarks and years go with it (on delete cascade), as
-- when one file is deleted. A container (D13 holds the A files) cannot be deleted,
-- and an unknown id refuses the whole call. app.bulk keeps the per-row log triggers
-- quiet; the call writes one row listing the codes (every code up to 10, else the
-- first 5 and a count; all of them in file_codes). The wording matches LocalRepo
-- (src/repo/shared.ts, deleteFilesText); keep them in step.
--
-- security definer, so the guard below is what keeps it admin only, as in the other
-- bulk functions. search_path is empty, so every name is schema-qualified.
create function public.delete_files(p_file_ids text[])
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids text[] := array(select distinct x from unnest(p_file_ids) x where x is not null);
  v_missing text;
  v_container text;
  v_codes text[];
  v_n int;
begin
  if not public.is_admin() then
    raise exception 'Only the admin can make changes.' using errcode = '42501';
  end if;
  if cardinality(v_ids) = 0 then
    raise exception 'Select at least one file.' using errcode = '22023';
  end if;
  select x into v_missing from unnest(v_ids) x
  where not exists (select 1 from public.files f where f.id = x)
  limit 1;
  if found then
    raise exception 'File % not found.', v_missing using errcode = 'P0002';
  end if;
  select format('%s holds the %s files and cannot be deleted.', f.code, f.container) into v_container
  from public.files f where f.id = any(v_ids) and f.container is not null
  limit 1;
  if found then
    raise exception '%', v_container using errcode = '22023';
  end if;
  perform set_config('app.bulk', 'on', true);

  with gone as (
    delete from public.files f where f.id = any(v_ids)
    returning f.code, f.domain, f.sort_order
  )
  select array_agg(code order by array_position(array['D', 'A', 'P'], domain), sort_order) into v_codes
  from gone;
  v_n := cardinality(v_codes);

  perform private.log_activity(
    format('Deleted %s files: %s', v_n,
      case when v_n <= 10 then array_to_string(v_codes, ', ')
        else format('%s and %s more', array_to_string(v_codes[1:5], ', '), v_n - 5) end),
    null,
    v_codes
  );
  perform set_config('app.bulk', 'off', true);
  return v_n;
end;
$$;

revoke execute on function public.delete_files(text[]) from public, anon;
grant execute on function public.delete_files(text[]) to authenticated;

notify pgrst, 'reload schema';
