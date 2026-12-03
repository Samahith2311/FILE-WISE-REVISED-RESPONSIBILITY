-- Emails wait here until the send-emails Edge Function sends them, so none is lost when
-- Gmail is unreachable. Row-level security is on and there are no policies: only the
-- service role and the functions below touch these tables.
create table public.email_outbox (
  id uuid primary key default gen_random_uuid(),
  to_user_id uuid not null references auth.users (id) on delete cascade,
  to_email text not null,
  subject text not null,
  body_text text not null,
  body_html text not null,
  kind text not null check (kind in ('assigned', 'unassigned', 'approved', 'rejected', 'uploaded', 'reminder')),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  attempts int not null default 0,
  last_error text,
  -- When a send run last took this row: the next try waits 10 minutes.
  claimed_at timestamptz
);

create index email_outbox_pending_idx on public.email_outbox (created_at) where sent_at is null;
create index email_outbox_sent_idx on public.email_outbox (sent_at) where sent_at is not null;
create index email_outbox_to_user_idx on public.email_outbox (to_user_id);

-- Accounts that never get email. No foreign key, so the seed below also loads where the
-- account does not exist.
create table public.email_opt_out (
  user_id uuid primary key
);

insert into public.email_opt_out (user_id) values ('57eea028-994b-40bf-9663-9744b79d91b5'); -- developer

alter table public.email_outbox enable row level security;
alter table public.email_opt_out enable row level security;
revoke all on public.email_outbox, public.email_opt_out from anon, authenticated;
grant select, insert, update, delete on public.email_outbox, public.email_opt_out to service_role;

-- The one way an email is queued. Skips accounts in email_opt_out, accounts without an
-- address, and whoever is performing the action. p_text is plain text; the HTML copy is
-- escaped here. The sender adds the link and footer.
create or replace function private.enqueue_email(p_user_id uuid, p_kind text, p_subject text, p_text text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.email_outbox (to_user_id, to_email, kind, subject, body_text, body_html)
  select
    u.id,
    u.email,
    p_kind,
    left(regexp_replace(p_subject, '[\r\n]+', ' ', 'g'), 200),
    p_text,
    '<p style="margin:0 0 16px;line-height:1.5">'
      || replace(replace(replace(replace(replace(p_text, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;'), E'\n', '<br>')
      || '</p>'
  from auth.users u
  where u.id = p_user_id
    and coalesce(u.email, '') <> ''
    and u.id is distinct from (select auth.uid())
    and not exists (select 1 from public.email_opt_out o where o.user_id = u.id);
$$;

revoke execute on function private.enqueue_email(uuid, text, text, text) from public, anon, authenticated;

-- Hands the sender its next rows: every waiting row of up to p_per_run (recipient, kind)
-- groups, oldest first. Each group becomes one email. p_per_day keeps the last 24 hours
-- under Gmail's limit. A row is tried at most 5 times.
create or replace function public.claim_emails(p_per_run int default 20, p_per_day int default 400)
returns setof public.email_outbox
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_budget int;
begin
  -- One run chooses at a time, so two runs never take the same rows.
  perform pg_advisory_xact_lock(hashtext('public.claim_emails'));
  -- Rows of one email share sent_at (see finish_emails).
  select greatest(0, least(p_per_run, p_per_day - count(distinct (o.to_user_id, o.kind, o.sent_at))::int))
  into v_budget
  from public.email_outbox o
  where o.sent_at > now() - interval '24 hours';

  return query
  with ready as (
    select o.id, o.to_user_id, o.kind, o.created_at
    from public.email_outbox o
    where o.sent_at is null
      and o.attempts < 5
      and (o.claimed_at is null or o.claimed_at < now() - interval '10 minutes')
      and not exists (select 1 from public.email_opt_out x where x.user_id = o.to_user_id)
  ), chosen as (
    select r.to_user_id, r.kind
    from ready r
    group by r.to_user_id, r.kind
    order by min(r.created_at), r.to_user_id, r.kind
    limit v_budget
  ), batch as (
    -- The API returns at most 1000 rows: never take more than the sender receives.
    select r.id
    from ready r
    join chosen c on c.to_user_id = r.to_user_id and c.kind = r.kind
    order by r.created_at
    limit 500
  )
  update public.email_outbox o
  set claimed_at = now(), attempts = o.attempts + 1
  from batch b
  where o.id = b.id
  returning o.*;
end;
$$;

-- Records one email's outcome on all its rows: sent (p_error null) or the error to retry.
create or replace function public.finish_emails(p_ids uuid[], p_error text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.email_outbox
  set sent_at = case when p_error is null then now() end,
      last_error = left(p_error, 500)
  where id = any (p_ids) and sent_at is null;
$$;

revoke execute on function public.claim_emails(int, int) from public, anon, authenticated;
revoke execute on function public.finish_emails(uuid[], text) from public, anon, authenticated;
grant execute on function public.claim_emails(int, int) to service_role;
grant execute on function public.finish_emails(uuid[], text) to service_role;

notify pgrst, 'reload schema';
