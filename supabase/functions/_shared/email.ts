/** Turns waiting email_outbox rows into the emails to send. No Deno or browser APIs here. */
export interface OutboxRow {
  id: string
  to_user_id: string
  to_email: string
  subject: string
  body_text: string
  body_html: string
  kind: string
  created_at: string
}

export interface Email {
  /** The rows this email carries. */
  ids: string[]
  to: string
  subject: string
  text: string
  html: string
}

const SITE = 'https://file-tracking-dashboard.vercel.app'
const DEPARTMENT = 'Department of Computer Science and Engineering, Maharaja Institute of Technology Mysore'

/** One email per recipient and kind, the oldest first. */
export function combine(rows: OutboxRow[]): Email[] {
  const groups = new Map<string, OutboxRow[]>()
  for (const row of [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const key = `${row.to_user_id}|${row.kind}`
    const group = groups.get(key)
    if (group) group.push(row)
    else groups.set(key, [row])
  }
  return [...groups.values()].map((group) => {
    const first = group[0]!
    // "New work assigned: A13 ..." becomes "New work assigned: 3 items".
    const subject = group.length === 1 ? first.subject : `${first.subject.split(':')[0]}: ${group.length} items`
    return {
      ids: group.map((r) => r.id),
      to: first.to_email,
      subject,
      text: `${group.map((r) => r.body_text).join('\n\n')}\n\n--\nOpen the dashboard: ${SITE}\n${DEPARTMENT}\n`,
      html:
        '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;color:#16213a;max-width:560px">' +
        group.map((r) => r.body_html).join('') +
        `<p style="margin:24px 0"><a href="${SITE}" style="color:#1d4ed8">Open the dashboard</a></p>` +
        `<p style="margin:0;padding-top:12px;border-top:1px solid #ddd5c8;font-size:12px;color:#5b6477">${DEPARTMENT}</p>` +
        '</div>',
    }
  })
}
