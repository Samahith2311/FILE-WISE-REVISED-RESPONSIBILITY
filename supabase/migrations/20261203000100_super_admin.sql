-- Third role: viewer < admin < super_admin. A super_admin is an admin who can also manage
-- people. super_admin is assigned only by SQL (see README); the app can never set it.
-- profiles still has no insert, update or delete policy, so no client, admin included, can
-- change a role. Only the manage-users Edge Function (service role) does, and it refuses
-- callers who are not super_admin.
alter table public.profiles drop constraint profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check check (role in ('viewer', 'admin', 'super_admin'));

-- Every existing admin policy and function calls this, so they all cover super admins.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where user_id = (select auth.uid()) and role in ('admin', 'super_admin')
  );
$$;

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where user_id = (select auth.uid()) and role = 'super_admin'
  );
$$;

revoke execute on function public.is_super_admin() from public, anon;
grant execute on function public.is_super_admin() to authenticated;

-- Replaces the version in 20261202000500: super admins review uploads too.
create or replace function private.sar_notify_submitted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'pending' then
    insert into public.sar_notifications (user_id, submission_id, kind, message)
    select p.user_id, new.id, 'submitted', format('%s uploaded %s - please review', new.uploader_name, new.item_code)
    from public.profiles p
    where p.role in ('admin', 'super_admin');
  end if;
  return null;
end;
$$;

-- What the manage-users Edge Function reads and writes with the service role. Spelled out
-- because newer projects no longer grant these by default.
grant select, insert, update, delete on public.profiles, public.faculty to service_role;
grant insert on public.activity_log to service_role;

-- Auth refuses to delete a user who owns Storage objects. This gives up that ownership so
-- the account can be removed. The evidence files and their records stay; admins read them.
create or replace function public.release_storage_objects(p_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update storage.objects set owner = null, owner_id = null
  where owner_id = p_user_id::text or owner = p_user_id;
$$;

revoke execute on function public.release_storage_objects(uuid) from public, anon, authenticated;
grant execute on function public.release_storage_objects(uuid) to service_role;

notify pgrst, 'reload schema';
