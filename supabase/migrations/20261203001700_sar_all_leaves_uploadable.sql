-- Every SAR leaf takes evidence files: the ten table sections that were information only.
-- The text is the same as in supabase/sar_seed.sql. Safe to run again; on a database
-- that is not seeded yet it changes nothing, and the seed then sets these values.
update public.sar_nodes as n
set uploadable = true, info = v.info
from (values
  ('1.5', 'Matrix table: courses against program outcomes. Attach a sheet, PDF or screenshot.'),
  ('4.1', 'Calculated data table: enrolment ratio, three years. Attach a sheet, PDF or screenshot.'),
  ('4.2', 'Calculated data table: on-time success rate, three batches. Attach a sheet, PDF or screenshot.'),
  ('4.3', 'Calculated data table: first-year performance index, three years. Attach a sheet, PDF or screenshot.'),
  ('4.4', 'Calculated data table: second-year performance index, three years. Attach a sheet, PDF or screenshot.'),
  ('4.5', 'Calculated data table: third-year performance index, three years. Attach a sheet, PDF or screenshot.'),
  ('4.6', 'Calculated data table: placement, higher studies, entrepreneurship, three batches. Attach a sheet or PDF.'),
  ('5.2', 'Calculated data table: faculty qualification index, three years. Attach a sheet, PDF or screenshot.'),
  ('5.3', 'Calculated data table: required and available faculty by cadre. Attach a sheet, PDF or screenshot.'),
  ('5.5', 'Calculated data table: faculty retention ratio, three years. Attach a sheet, PDF or screenshot.')
) as v (code, info)
where n.code = v.code;
