-- Gives every existing file the years 2022-23 to 2026-27 and makes sure those years
-- are in the catalogue. Safe to run again.
--
-- app.bulk keeps this out of the activity log: every log trigger checks
-- private.skip_log(), which is true while it is on. It is transaction-local, and the
-- SQL Editor, `supabase db push` and PGlite each run this file as one transaction
-- (there is no begin/commit here), so it cannot leak into later edits.
select set_config('app.bulk', 'on', true);

insert into public.academic_years (ay)
values ('2022-23'), ('2023-24'), ('2024-25'), ('2025-26'), ('2026-27')
on conflict do nothing;

-- Container files (D13) have no checklist, so they get no years.
insert into public.file_years (file_id, ay)
select f.id, y.ay
from public.files f
cross join (values ('2022-23'), ('2023-24'), ('2024-25'), ('2025-26'), ('2026-27')) y (ay)
where f.container is null
on conflict do nothing;
