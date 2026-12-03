-- Scheduling. The jobs read the project URL and the function secret from Supabase Vault;
-- create the two vault secrets once (see README, "Email notifications"). Until then the
-- first job selects no row and calls nothing.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- Every minute, only when an email is waiting: ask send-emails to send.
select cron.schedule('send-emails', '* * * * *', $$
  select net.http_post(
    url := rtrim(u.decrypted_secret, '/') || '/functions/v1/send-emails',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-function-secret', k.decrypted_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  )
  from vault.decrypted_secrets u, vault.decrypted_secrets k
  where u.name = 'project_url'
    and k.name = 'function_secret'
    and exists (select 1 from public.email_outbox where sent_at is null and attempts < 5);
$$);

-- 02:30 UTC is 08:00 in India.
select cron.schedule('daily-reminder-emails', '30 2 * * *', $$ select private.enqueue_daily_reminders(); $$);
