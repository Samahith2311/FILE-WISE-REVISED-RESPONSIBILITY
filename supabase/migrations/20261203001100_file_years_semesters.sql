-- The semesters a file tracks in one year: Odd, Even or both (stored in that order).
-- Existing rows, and rows inserted without it (seed.sql, the file_years backfill,
-- Add file), get both. The app builds a year's periods from it
-- (src/lib/scoring.ts, filePeriods).
alter table public.file_years
  add column semesters text[] not null default array['Odd', 'Even']
  constraint file_years_semesters_check check (semesters in ('{Odd}', '{Even}', '{Odd,Even}'));

notify pgrst, 'reload schema';
