-- Which faculty member an account belongs to, to find their own files. profiles has no
-- update policy, so no client can change this (or a role); see set_profile_faculty.
alter table public.profiles
  add column faculty_id uuid references public.faculty (id) on delete set null;

create index profiles_faculty_id_idx on public.profiles (faculty_id);

notify pgrst, 'reload schema';
