-- Settings > Delete > Delete a year from all files: the opposite of add_year_to_all_files.
-- Deletes the year from the catalogue; file_years, item_status (statuses and item remarks)
-- and file_remarks of that year go with it (on delete cascade), in one transaction. That
-- also clears rows left by removing the year from a single file. Containers (D13) have no
-- years, so they are never touched. A file may be left with no years, as when its last year
-- is removed by hand. app.bulk keeps the per-row log triggers quiet and app.notify is never
-- set, so nothing is emailed; the call writes one summary row. The wording matches LocalRepo
-- (src/repo/shared.ts, deleteYearText); keep them in step.
--
-- security definer, so the guard below is what keeps it admin only, as in delete_files.
-- search_path is empty, so every name is schema-qualified.
create function public.delete_year_from_all_files(p_ay text)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ay text := btrim(coalesce(p_ay, ''));
  v_existing text;
  v_codes text[];
begin
  if not public.is_admin() then
    raise exception 'Only the admin can make changes.' using errcode = '42501';
  end if;
  if v_ay = '' then
    raise exception 'Pick a year.' using errcode = '22023';
  end if;
  select ay into v_existing from public.academic_years where lower(ay) = lower(v_ay);
  if not found then
    raise exception 'Year % does not exist.', v_ay using errcode = 'P0002';
  end if;
  perform set_config('app.bulk', 'on', true);

  select coalesce(array_agg(f.code order by array_position(array['D', 'A', 'P'], f.domain), f.sort_order), '{}')
  into v_codes
  from public.file_years y join public.files f on f.id = y.file_id
  where y.ay = v_existing;

  delete from public.academic_years where ay = v_existing;

  perform private.log_activity(format('Deleted year %s from %s files', v_existing, cardinality(v_codes)), null, v_codes);
  perform set_config('app.bulk', 'off', true);
  return cardinality(v_codes);
end;
$$;

revoke execute on function public.delete_year_from_all_files(text) from public, anon;
grant execute on function public.delete_year_from_all_files(text) to authenticated;

notify pgrst, 'reload schema';
