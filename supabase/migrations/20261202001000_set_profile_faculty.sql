-- Admin only. Both are security definer: profiles lets a client read only its own row
-- and update nothing, and these two narrow doors keep it that way for everyone else.

-- The accounts, for the picker in the Faculty view.
create or replace function public.list_accounts()
returns table (user_id uuid, display_name text, faculty_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only the admin can see the accounts.' using errcode = '42501';
  end if;
  return query select p.user_id, p.display_name, p.faculty_id from public.profiles p order by p.display_name, p.user_id;
end;
$$;

-- Links one account to a faculty member, or unlinks it (null). A faculty member has one
-- account: any other account linked to them is unlinked. Never touches the role.
create or replace function public.set_profile_faculty(p_user_id uuid, p_faculty_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only the admin can make changes.' using errcode = '42501';
  end if;
  update public.profiles set faculty_id = null where faculty_id = p_faculty_id and user_id <> p_user_id;
  update public.profiles set faculty_id = p_faculty_id where user_id = p_user_id;
  if not found then
    raise exception 'Account not found.' using errcode = 'P0002';
  end if;
end;
$$;

revoke execute on function public.list_accounts() from public, anon;
revoke execute on function public.set_profile_faculty(uuid, uuid) from public, anon;
grant execute on function public.list_accounts() to authenticated;
grant execute on function public.set_profile_faculty(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
