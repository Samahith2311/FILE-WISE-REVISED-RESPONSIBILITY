-- Adds one academic year to every file that has years (every file but the
-- containers, e.g. D13), in one transaction. Files that already have the year are
-- skipped. app.bulk keeps the file_years and academic_years triggers quiet; the call
-- writes one summary row instead, and none when no file gained the year. The
-- wording matches LocalRepo (src/repo/shared.ts, applyYearToAll); keep them in step.
-- A new year needs no item_status rows: a missing row reads as Not completed, and
-- its Odd and Even periods come from the app's period logic as for any other year.
create or replace function public.add_year_to_all_files(p_ay text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ay text := btrim(coalesce(p_ay, ''));
  v_codes text[];
  v_skipped int;
begin
  if not public.is_admin() then
    raise exception 'Only the admin can make changes.' using errcode = '42501';
  end if;
  if v_ay !~ '^\d{4}-\d{2}$'
    or (substr(v_ay, 1, 4)::int + 1) % 100 <> substr(v_ay, 6, 2)::int then
    raise exception 'Year must look like 2021-22, with the second part the year after.' using errcode = '22023';
  end if;
  perform set_config('app.bulk', 'on', true);

  insert into public.academic_years (ay) values (v_ay) on conflict (ay) do nothing;

  with added as (
    insert into public.file_years (file_id, ay)
    select id, v_ay from public.files where container is null
    on conflict (file_id, ay) do nothing
    returning file_id
  )
  select coalesce(array_agg(f.code order by array_position(array['D', 'A', 'P'], f.domain), f.sort_order), '{}')
  into v_codes
  from added a join public.files f on f.id = a.file_id;

  select count(*)::int - cardinality(v_codes) into v_skipped
  from public.files where container is null;

  if cardinality(v_codes) > 0 then
    perform private.log_activity(
      format('Added year %s to %s files (%s already had it)', v_ay, cardinality(v_codes), v_skipped),
      null,
      v_codes
    );
  end if;
  perform set_config('app.bulk', 'off', true);
  return jsonb_build_object('added', cardinality(v_codes), 'skipped', v_skipped);
end;
$$;

revoke execute on function public.add_year_to_all_files(text) from public, anon;
grant execute on function public.add_year_to_all_files(text) to authenticated;

notify pgrst, 'reload schema';
