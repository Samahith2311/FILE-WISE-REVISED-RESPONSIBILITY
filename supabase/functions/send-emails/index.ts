/**
 * Sends what waits in email_outbox, through Gmail SMTP. Called by pg_cron, not by browsers:
 * JWT checking is off (config.jsonc) and the x-function-secret header guards it instead.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.2'
import nodemailer from 'npm:nodemailer@10.6.1'
import { combine, type OutboxRow } from '../_shared/email.ts'

/** Emails per run (one run a minute), and per 24 hours: a free Gmail account allows about 500. */
const PER_RUN = 20
const PER_DAY = 400

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** Compares without stopping at the first wrong character. */
function sameSecret(given: string, expected: string): boolean {
  if (given.length !== expected.length) return false
  let difference = 0
  for (let i = 0; i < given.length; i++) difference |= given.charCodeAt(i) ^ expected.charCodeAt(i)
  return difference === 0
}

Deno.serve(async (req) => {
  const secret = Deno.env.get('FUNCTION_SECRET')
  if (!secret || !sameSecret(req.headers.get('x-function-secret') ?? '', secret)) return reply({ error: 'Not allowed.' }, 401)

  const user = Deno.env.get('GMAIL_USER')
  // Google shows app passwords in groups of four.
  const pass = Deno.env.get('GMAIL_APP_PASSWORD')?.replace(/\s/g, '')
  if (!user || !pass) {
    console.error('send-emails: set the GMAIL_USER and GMAIL_APP_PASSWORD secrets.')
    return reply({ error: 'Email is not configured.' }, 500)
  }

  const transport = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass } })
  try {
    // Signs in before any row is taken, so a wrong password costs no attempts.
    await transport.verify()
  } catch (e) {
    console.error('send-emails: Gmail refused the connection:', e instanceof Error ? e.message : String(e))
    return reply({ error: 'Could not sign in to Gmail.' }, 502)
  }

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await db.rpc('claim_emails', { p_per_run: PER_RUN, p_per_day: PER_DAY })
  if (error) {
    console.error('send-emails: claim_emails failed:', error.message)
    return reply({ error: 'Could not read the outbox.' }, 500)
  }

  let sent = 0
  let failed = 0
  for (const email of combine((data ?? []) as OutboxRow[])) {
    let problem: string | null = null
    try {
      await transport.sendMail({
        from: { name: 'MIT Mysore CSE Department Files', address: user },
        to: email.to,
        subject: email.subject,
        text: email.text,
        html: email.html,
      })
      sent++
    } catch (e) {
      problem = e instanceof Error ? e.message : String(e)
      failed++
    }
    const done = await db.rpc('finish_emails', { p_ids: email.ids, p_error: problem })
    // The rows stay claimed and are tried again in 10 minutes.
    if (done.error) console.error('send-emails: finish_emails failed:', done.error.message)
  }
  return reply({ sent, failed })
})
