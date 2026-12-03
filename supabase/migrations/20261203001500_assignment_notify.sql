-- Assignment emails only when the admin ticks Notify. The admin's choice reaches the email
-- triggers as app.notify, local to the transaction, set only by the functions below. Any
-- other change (a plain update from the app, the SQL editor, seed, imports, other tools) is
-- silent. Renames stay silent as before (app.renaming).

create or replace function private.skip_email()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is null
    or coalesce(current_setting('app.renaming', true), '') = 'on'
    or coalesce(current_setting('app.notify', true), '') <> 'on';
$$;

-- The file edit with Notify ticked. p_patch holds the changed columns, as filePatchToRow
-- writes them; the rest keep their values.
create function public.update_file_notify(p_file_id text, p_patch jsonb)
returns setof public.files
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only the admin can make changes.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_patch) is distinct from 'object' then
    raise exception 'p_patch must be a JSON object.' using errcode = '22023';
  end if;
  perform set_config('app.notify', 'on', true);

  return query
  update public.files f set
    (title, description, maintainer, previous_maintainer, presented_criteria, presented_person, presented_proposed,
     previous_presentation, related_criteria, physical_location, notes) =
    (select r.title, r.description, r.maintainer, r.previous_maintainer, r.presented_criteria, r.presented_person, r.presented_proposed,
            r.previous_presentation, r.related_criteria, r.physical_location, r.notes
     from jsonb_populate_record(f, p_patch) r),
    updated_at = now()
  where f.id = p_file_id
  returning f.*;

  perform set_config('app.notify', 'off', true);
end;
$$;

-- The criterion edit with Notify ticked. A null argument leaves that column as it is.
create function public.update_criterion_notify(p_criterion_id text, p_title text, p_coordinator text)
returns setof public.criteria
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only the admin can make changes.' using errcode = '42501';
  end if;
  perform set_config('app.notify', 'on', true);

  return query
  update public.criteria c set
    title = coalesce(btrim(p_title), c.title),
    coordinator = coalesce(btrim(p_coordinator), c.coordinator)
  where c.id = p_criterion_id
  returning c.*;

  perform set_config('app.notify', 'off', true);
end;
$$;

-- The two bulk tools gain p_notify; otherwise as in 20261126001800_bulk_functions_log.sql.
drop function public.reassign_faculty(jsonb, boolean);
drop function public.bulk_update_file_criteria(text[], jsonb);

create function public.reassign_faculty(p_changes jsonb, p_record_previous boolean, p_notify boolean default false)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_change record;
  v_code text;
  v_codes text[] := '{}';
  v_pairs text;
begin
  if not public.is_admin() then
    raise exception 'Only the admin can make changes.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_changes) is distinct from 'array' then
    raise exception 'p_changes must be a JSON array.' using errcode = '22023';
  end if;
  perform set_config('app.bulk', 'on', true);
  perform set_config('app.notify', case when p_notify then 'on' else 'off' end, true);

  for v_change in
    select * from jsonb_to_recordset(p_changes) as x("fileId" text, "from" text, "to" text)
  loop
    continue when btrim(coalesce(v_change."to", '')) = '' or btrim(coalesce(v_change."from", '')) = '';
    update public.files f set
      maintainer = public.replace_person(f.maintainer, v_change."from", v_change."to"),
      previous_maintainer = case when p_record_previous then btrim(v_change."from") else f.previous_maintainer end,
      updated_at = now()
    where f.id = v_change."fileId" and public.has_person(f.maintainer, v_change."from")
    returning f.code into v_code;
    if found then
      v_codes := v_codes || v_code;
    end if;
  end loop;

  if cardinality(v_codes) = 0 then
    raise exception 'No files were reassigned.' using errcode = 'P0002';
  end if;

  select string_agg(distinct btrim("from") || ' to ' || btrim("to"), '; ')
  into v_pairs
  from jsonb_to_recordset(p_changes) as x("fileId" text, "from" text, "to" text);

  perform private.log_activity(
    format(
      'Reassigned %s files: %s%s',
      cardinality(v_codes), v_pairs,
      case when p_record_previous then ' (previous maintainer recorded)' else '' end
    ),
    null,
    v_codes
  );
  perform set_config('app.notify', 'off', true);
  perform set_config('app.bulk', 'off', true);
end;
$$;

create function public.bulk_update_file_criteria(p_file_ids text[], p_patch jsonb, p_notify boolean default false)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_add text[] := coalesce(array(select jsonb_array_elements_text(p_patch -> 'addRelated')), '{}');
  v_remove text[] := coalesce(array(select jsonb_array_elements_text(p_patch -> 'removeRelated')), '{}');
  v_codes text[];
begin
  if not public.is_admin() then
    raise exception 'Only the admin can make changes.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_patch) is distinct from 'object' then
    raise exception 'p_patch must be a JSON object.' using errcode = '22023';
  end if;
  perform set_config('app.bulk', 'on', true);
  perform set_config('app.notify', case when p_notify then 'on' else 'off' end, true);

  with changed as (
    update public.files f set
      presented_criteria = case when p_patch ? 'criteria' then p_patch ->> 'criteria' else f.presented_criteria end,
      presented_person = case when p_patch ? 'person' then btrim(p_patch ->> 'person') else f.presented_person end,
      presented_proposed = case when p_patch ? 'proposed' then (p_patch ->> 'proposed')::boolean else f.presented_proposed end,
      related_criteria = (
        select coalesce(array_agg(c order by substr(c, 2)::int), '{}')
        from (select distinct c from unnest(f.related_criteria || v_add) c where c <> all (v_remove)) s
      ),
      updated_at = now()
    where f.id = any (p_file_ids) and f.container is null
    returning f.code, f.sort_order, f.domain
  )
  select coalesce(array_agg(code order by array_position(array['D', 'A', 'P'], domain), sort_order), '{}')
  into v_codes from changed;

  if cardinality(v_codes) = 0 then
    raise exception 'Select at least one file.' using errcode = 'P0002';
  end if;

  perform private.log_activity(format('Updated criteria on %s files', cardinality(v_codes)), null, v_codes);
  perform set_config('app.notify', 'off', true);
  perform set_config('app.bulk', 'off', true);
end;
$$;

revoke execute on function public.update_file_notify(text, jsonb) from public, anon;
grant execute on function public.update_file_notify(text, jsonb) to authenticated;
revoke execute on function public.update_criterion_notify(text, text, text) from public, anon;
grant execute on function public.update_criterion_notify(text, text, text) to authenticated;
revoke execute on function public.reassign_faculty(jsonb, boolean, boolean) from public, anon;
grant execute on function public.reassign_faculty(jsonb, boolean, boolean) to authenticated;
revoke execute on function public.bulk_update_file_criteria(text[], jsonb, boolean) from public, anon;
grant execute on function public.bulk_update_file_criteria(text[], jsonb, boolean) to authenticated;

notify pgrst, 'reload schema';
