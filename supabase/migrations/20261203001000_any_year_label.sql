-- A year label is free text now: "2027-28", "2027" or "Summer 2028". The only rules
-- are the app's (src/repo/shared.ts, checkYearLabel): not empty, no surrounding
-- spaces, at most 20 characters, and no two years that differ only in case.
-- academic_years holds the only year format check: file_years, item_status and
-- file_remarks have none of their own, their ay references academic_years.
alter table public.academic_years drop constraint academic_years_ay_check;
alter table public.academic_years add constraint academic_years_ay_check
  check (ay = btrim(ay) and char_length(ay) between 1 and 20);
create unique index academic_years_ay_lower_key on public.academic_years (lower(ay));

-- Same as before, without the format check.
create or replace function public.add_academic_year(p_ay text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ay text := btrim(coalesce(p_ay, ''));
  v_existing text;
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
  select ay into v_existing from public.academic_years where lower(ay) = lower(v_ay);
  if found then
    raise exception '% already exists.', v_existing using errcode = '23505';
  end if;
  perform set_config('app.bulk', 'on', true);

  insert into public.academic_years (ay) values (v_ay);

  perform private.log_activity(format('Added academic year %s (checklists kept, statuses reset)', v_ay), null, '{}');
  perform set_config('app.bulk', 'off', true);
end;
$$;

-- Same as before, without the format check, and a year that already exists (ignoring
-- case) is refused, as the app refuses it.
create or replace function public.add_year_to_all_files(p_ay text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ay text := btrim(coalesce(p_ay, ''));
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
  select ay into v_existing from public.academic_years where lower(ay) = lower(v_ay);
  if found then
    raise exception '% already exists.', v_existing using errcode = '23505';
  end if;
  perform set_config('app.bulk', 'on', true);

  insert into public.academic_years (ay) values (v_ay);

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

notify pgrst, 'reload schema';
