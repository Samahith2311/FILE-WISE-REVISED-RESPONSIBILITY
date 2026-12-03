-- What queues an email. All of it goes through private.enqueue_email, which skips opted-out
-- accounts and the person performing the action.
--
-- A teacher is assigned work by name: files.maintainer, files.presented_person and
-- criteria.coordinator (checklist items have no assignee). A name reaches an account
-- through profiles.faculty_id.

-- One email per account whose name entered or left the list.
create or replace function private.email_assignment(p_old text, p_new text, p_item text, p_what text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  for r in
    select p.user_id, public.has_person(p_old, f.name) as was, public.has_person(p_new, f.name) as is_now
    from public.profiles p
    join public.faculty f on f.id = p.faculty_id
  loop
    if r.is_now and not r.was then
      perform private.enqueue_email(r.user_id, 'assigned', 'New work assigned: ' || p_item,
        format('You are now %s.', p_what));
    elsif r.was and not r.is_now then
      perform private.enqueue_email(r.user_id, 'unassigned', 'No longer assigned to you: ' || p_item,
        format('You are no longer %s.', p_what));
    end if;
  end loop;
end;
$$;

-- No email when nobody is signed in (seed.sql, imports, the SQL editor), or while a
-- faculty member is renamed: that rewrites names without reassigning anything.
create or replace function private.skip_email()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is null or coalesce(current_setting('app.renaming', true), '') = 'on';
$$;

create or replace function private.email_renaming()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.name is distinct from old.name then
    -- For the rest of this transaction only.
    perform set_config('app.renaming', 'on', true);
  end if;
  return new;
end;
$$;

create trigger faculty_email_renaming before update of name on public.faculty
  for each row execute function private.email_renaming();

create or replace function private.email_files()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item text := new.code || ' ' || new.title;
  v_file text := format('file %s "%s"', new.code, new.title);
begin
  if private.skip_email() then
    return null;
  end if;
  -- old is null on insert.
  if new.maintainer is distinct from old.maintainer then
    perform private.email_assignment(coalesce(old.maintainer, ''), new.maintainer, v_item, 'the maintainer of ' || v_file);
  end if;
  if new.presented_person is distinct from old.presented_person then
    perform private.email_assignment(coalesce(old.presented_person, ''), new.presented_person, v_item, 'the presenter of ' || v_file);
  end if;
  return null;
end;
$$;

create trigger files_email after insert or update of maintainer, presented_person on public.files
  for each row execute function private.email_files();

create or replace function private.email_criteria()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.skip_email() then
    return null;
  end if;
  if new.coordinator is distinct from old.coordinator then
    perform private.email_assignment(coalesce(old.coordinator, ''), new.coordinator, new.id || ' ' || new.title,
      format('the coordinator of criterion %s "%s"', new.id, new.title));
  end if;
  return null;
end;
$$;

create trigger criteria_email after insert or update of coordinator on public.criteria
  for each row execute function private.email_criteria();

-- "1.1.1 State the Vision and Mission"
create or replace function private.sar_item_label(p_code text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p_code || coalesce(' ' || (select title from public.sar_nodes where code = p_code), '');
$$;

-- A teacher's upload (pending) emails every admin and super admin.
create or replace function private.email_sar_uploaded()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item text;
  v_teacher text := coalesce(nullif(new.uploader_name, ''), 'A teacher');
begin
  if new.status = 'pending' then
    v_item := private.sar_item_label(new.item_code);
    perform private.enqueue_email(p.user_id, 'uploaded',
      format('Waiting for your review: %s uploaded %s', v_teacher, v_item),
      format('%s uploaded "%s" for SAR item %s. It is waiting for your review.', v_teacher, new.file_name, v_item))
    from public.profiles p
    where p.role in ('admin', 'super_admin') and p.user_id is distinct from new.uploaded_by;
  end if;
  return null;
end;
$$;

create trigger sar_submissions_email_uploaded
  after insert on public.sar_submissions
  for each row execute function private.email_sar_uploaded();

-- A review emails the uploader, with the remarks.
create or replace function private.email_sar_reviewed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item text;
  v_remarks text := coalesce(E'\nRemarks: ' || nullif(new.remarks, ''), '');
begin
  if new.status is distinct from old.status and new.status in ('approved', 'rejected') and new.uploaded_by is not null then
    v_item := private.sar_item_label(new.item_code);
    perform private.enqueue_email(new.uploaded_by, new.status,
      format('Your upload was %s: %s', new.status, v_item),
      format('Your file "%s" for SAR item %s was %s.', new.file_name, v_item, new.status)
        || v_remarks
        || case when new.status = 'rejected' then E'\nYou can upload a corrected file for this item.' else '' end);
  end if;
  return null;
end;
$$;

create trigger sar_submissions_email_reviewed
  after update of status on public.sar_submissions
  for each row execute function private.email_sar_reviewed();

-- The 08:00 IST reminder. One email to each viewer with work left (department files they
-- maintain or present, in the current semester, and rejected SAR uploads not yet replaced),
-- and one to each admin and super admin when uploads wait for review. Nothing otherwise.
-- p_today picks the semester: Odd is August to January, as in src/lib/scoring.ts.
create or replace function private.enqueue_daily_reminders(p_today date default (now() at time zone 'Asia/Kolkata')::date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_month int := extract(month from p_today);
  v_start int := extract(year from p_today)::int - case when extract(month from p_today) >= 8 then 0 else 1 end;
  v_ay text;
  v_sem text;
  v_files text;
  v_rejected text;
  v_waiting int;
  r record;
begin
  v_ay := v_start || '-' || lpad(((v_start + 1) % 100)::text, 2, '0');
  v_sem := case when v_month between 2 and 7 then 'Even' else 'Odd' end;

  -- Yesterday's unsent reminder is out of date.
  delete from public.email_outbox where kind = 'reminder' and sent_at is null;

  for r in
    select p.user_id, f.name as faculty
    from public.profiles p
    left join public.faculty f on f.id = p.faculty_id
    where p.role = 'viewer'
  loop
    select string_agg(format('- %s %s: %s %s left', w.code, w.title, w.n, case when w.n = 1 then 'item' else 'items' end),
      E'\n' order by w.domain, w.sort_order)
    into v_files
    from (
      select fi.code, fi.title, fi.domain, fi.sort_order, count(*) as n
      from public.files fi
      join public.file_years y on y.file_id = fi.id and y.ay = v_ay
      join public.checklist_items i on i.file_id = fi.id
      left join public.item_status s on s.item_id = i.id and s.ay = v_ay and s.sem = v_sem
      where r.faculty is not null
        and fi.container is null
        and (public.has_person(fi.maintainer, r.faculty) or public.has_person(fi.presented_person, r.faculty))
        and coalesce(s.status, 'not_completed') not in ('completed', 'na')
      group by fi.id
    ) w;

    -- As needsReupload in src/lib/tasks.ts: nothing pending or approved since the rejection.
    select string_agg('- ' || private.sar_item_label(x.item_code), E'\n' order by x.item_code)
    into v_rejected
    from (
      select distinct s.item_code
      from public.sar_submissions s
      where s.uploaded_by = r.user_id
        and s.status = 'rejected'
        and not exists (
          select 1 from public.sar_submissions n
          where n.uploaded_by = r.user_id and n.item_code = s.item_code and n.status <> 'rejected'
            and n.created_at > coalesce(s.reviewed_at, s.created_at)
        )
    ) x;

    if v_files is not null or v_rejected is not null then
      perform private.enqueue_email(r.user_id, 'reminder', 'Daily reminder: pending work',
        concat_ws(E'\n\n',
          format(E'Department files with items left (%s %s semester):\n', v_ay, v_sem) || v_files,
          E'SAR uploads that were rejected, please upload again:\n' || v_rejected));
    end if;
  end loop;

  select count(*) into v_waiting from public.sar_submissions where status = 'pending';
  if v_waiting > 0 then
    perform private.enqueue_email(p.user_id, 'reminder', 'Daily reminder: pending work',
      format('SAR uploads waiting for your review: %s.', v_waiting))
    from public.profiles p
    where p.role in ('admin', 'super_admin');
  end if;
end;
$$;

revoke execute on function private.email_assignment(text, text, text, text) from public, anon, authenticated;
revoke execute on function private.skip_email() from public, anon, authenticated;
revoke execute on function private.email_renaming() from public, anon, authenticated;
revoke execute on function private.email_files() from public, anon, authenticated;
revoke execute on function private.email_criteria() from public, anon, authenticated;
revoke execute on function private.sar_item_label(text) from public, anon, authenticated;
revoke execute on function private.email_sar_uploaded() from public, anon, authenticated;
revoke execute on function private.email_sar_reviewed() from public, anon, authenticated;
revoke execute on function private.enqueue_daily_reminders(date) from public, anon, authenticated;
