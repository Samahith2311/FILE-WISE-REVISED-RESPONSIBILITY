-- Live updates for the SAR view and the notification bell. Realtime applies each
-- table's select policy, so a user receives only the rows they may read.
alter publication supabase_realtime add table public.sar_submissions, public.sar_notifications;
