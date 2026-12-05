-- Retention for email_outbox. Once a week, delete rows sent more than 30 days ago, and
-- rows given up on (5 attempts, never sent) that were queued more than 30 days ago.
-- A row that can still be sent (unsent, under 5 attempts) is never deleted.

-- Safe to run again: drop the job of this name first.
select cron.unschedule(jobname) from cron.job where jobname = 'purge-old-emails';

-- Sunday 21:00 UTC is Monday 02:30 in India.
select cron.schedule('purge-old-emails', '0 21 * * 0', $$
  delete from public.email_outbox
  where (sent_at is not null and sent_at < now() - interval '30 days')
     or (sent_at is null and attempts >= 5 and created_at < now() - interval '30 days');
$$);
