-- Add year now takes the semesters the new year tracks: Odd, Even or both. The
-- one-argument version is dropped, so PostgREST sees one function only. Otherwise as
-- before: admin only, one transaction, files that already have the year are skipped,
-- one summary log row (none when no file gained it). The wording matches LocalRepo
-- (src/repo/shared.ts, yearToAllText); keep them in step.
drop function public.add_year_to_all_files(text);

create function public.add_year_to_all_files(p_ay text, p_semesters text[])
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ay text := btrim(coalesce(p_ay, ''));
  -- Odd first, duplicates dropped: the order file_years.semesters requires.
  v_sems text[] := array(select s from unnest(array['Odd', 'Even']) s where s = any(p_semesters));
  v_existing text;
  v_codes text[];
  v_skipped int;
begin
  if not public.is_admin() then
    raise exception 'Only the admin can make changes.' using errcode = '42501';
  end if;
  if v_ay = '' then
    raise exception 'Enter a year.' using errcode = '22023';
  end if;
  if char_length(v_ay) > 20 then
    raise exception 'A year can be at most 20 characters.' using errcode = '22023';
  end if;
  if cardinality(v_sems) = 0 or not (p_semesters <@ array['Odd', 'Even']) then
    raise exception 'Tick Odd, Even or both.' using errcode = '22023';
  end if;
  select ay into v_existing from public.academic_years where lower(ay) = lower(v_ay);
  if found then
    raise exception '% already exists.', v_existing using errcode = '23505';
  end if;
  perform set_config('app.bulk', 'on', true);

  insert into public.academic_years (ay) values (v_ay);

  with added as (
    insert into public.file_years (file_id, ay, semesters)
    select id, v_ay, v_sems from public.files where container is null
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
      format('Added year %s%s to %s files (%s already had it)',
        v_ay,
        case when cardinality(v_sems) = 1 then format(' (%s only)', v_sems[1]) else '' end,
        cardinality(v_codes), v_skipped),
      null,
      v_codes
    );
  end if;
  perform set_config('app.bulk', 'off', true);
  return jsonb_build_object('added', cardinality(v_codes), 'skipped', v_skipped);
end;
$$;

revoke execute on function public.add_year_to_all_files(text, text[]) from public, anon;
grant execute on function public.add_year_to_all_files(text, text[]) to authenticated;

notify pgrst, 'reload schema';
