// Office only (never imported by tech code). Pure: the proposal email's words, addresses and reminder timing.
// Relative imports only: the scheduled Netlify function (netlify/functions/proposal-reminders.mts) bundles this file.
import { addCalendarDays, phoenixDay } from './az-clock'

export const BRAND = 'Acme Low Voltage'

export interface EmailMessage {
  from: string
  to: string[]
  cc: string[]
  replyTo?: string
  subject: string
  html: string
  text: string
  attachments: { filename: string; content: string }[] // content is base64
}

// Deliberately plain: one @, a dot in the domain, no spaces, commas, angle brackets or quotes (they would break the header).
export const isEmail = (s: string): boolean => s.length <= 320 && /^[^\s@,;<>"()]+@[^\s@,;<>"()]+\.[^\s@,;<>"()]+$/.test(s)

// "a@x.com, b@y.com" or one per line → the list, or the first bad one.
export function parseAddresses(text: string): { ok: true; list: string[] } | { ok: false; bad: string } {
  const list = [...new Set(text.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean))]
  const bad = list.find((a) => !isEmail(a))
  return bad ? { ok: false, bad } : { ok: true, list }
}

// The To, CC and message rules: checked in the dialog before a bid is locked, and again on the server.
export function checkEmailInput(input: { to: string; cc: string; message: string }): { ok: true; to: string[]; cc: string[] } | { ok: false; message: string } {
  const to = parseAddresses(input.to)
  if (!to.ok) return { ok: false, message: `${to.bad} is not an email address.` }
  if (to.list.length !== 1) return { ok: false, message: 'Enter one To address; put others in CC.' }
  const cc = parseAddresses(input.cc)
  if (!cc.ok) return { ok: false, message: `${cc.bad} is not an email address.` }
  if (cc.list.length > 10) return { ok: false, message: 'At most 10 CC addresses.' }
  if (input.message.length > 4000) return { ok: false, message: 'The message is too long (4,000 characters at most).' }
  return { ok: true, to: to.list, cc: cc.list }
}

// The display name may not carry anything that ends or splits the From header.
const headerSafe = (s: string) => s.replace(/["<>\\]/g, '').replace(/\s+/g, ' ').trim()
export const fromHeader = (estimator: string, address: string): string =>
  `"${headerSafe(estimator) ? `${headerSafe(estimator)} at ${BRAND}` : BRAND}" <${address}>`

export const proposalSubject = (p: { title: string; isChangeOrder: boolean }, reminder = false): string =>
  `${reminder ? 'Reminder: ' : ''}${p.isChangeOrder ? 'Change order' : 'Proposal'}: ${headerSafe(p.title) || 'your project'} from ${BRAND}`

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export interface ProposalEmailInput {
  title: string
  number: string            // the proposal's number, e.g. E-12 v1
  isChangeOrder: boolean
  message: string
  signUrl: string
  estimatorName: string
  estimatorEmail: string | null
  fromAddress: string
  to: string[]
  cc: string[]
  reminderNo?: 1 | 2        // a follow-up: no attachment, a short nudge above the message
  pdf?: { filename: string; base64: string }
}

export function buildProposalEmail(i: ProposalEmailInput): EmailMessage {
  const what = i.isChangeOrder ? 'change order' : 'proposal'
  const nudge = i.reminderNo
    ? `Just following up on the ${what} we sent (${i.number}). Let us know if you have any questions.`
    : ''
  const paras = [nudge, i.message.trim()].filter(Boolean)
  const sign = `Review and sign`
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f5f5f5;font-family:Arial,Helvetica,sans-serif;color:#111">
<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:8px;padding:24px">
<p style="margin:0 0 4px;font-size:13px;color:#555">${esc(BRAND)}</p>
<h1 style="margin:0 0 16px;font-size:20px">${esc(i.isChangeOrder ? 'Change order' : 'Proposal')} ${esc(i.number)}: ${esc(i.title)}</h1>
${paras.map((p) => `<p style="margin:0 0 16px;font-size:16px;line-height:1.5;white-space:pre-wrap">${esc(p)}</p>`).join('\n')}
<p style="margin:24px 0"><a href="${esc(i.signUrl)}" style="display:inline-block;background:#b91c1c;color:#fff;text-decoration:none;font-weight:bold;font-size:16px;padding:12px 20px;border-radius:6px">${sign}</a></p>
<p style="margin:0;font-size:13px;color:#555">${i.pdf ? `The ${what} is attached as a PDF. ` : ''}Or open this link: <a href="${esc(i.signUrl)}">${esc(i.signUrl)}</a></p>
<p style="margin:16px 0 0;font-size:14px">${esc(i.estimatorName || BRAND)}${i.estimatorEmail ? `<br>${esc(i.estimatorEmail)}` : ''}</p>
</div></body></html>`
  const text = [...paras, `${sign}: ${i.signUrl}`, i.pdf ? `The ${what} is attached as a PDF.` : '', i.estimatorName || BRAND, i.estimatorEmail ?? '']
    .filter(Boolean).join('\n\n')
  return {
    from: fromHeader(i.estimatorName, i.fromAddress),
    to: i.to,
    cc: i.cc,
    ...(i.estimatorEmail ? { replyTo: i.estimatorEmail } : {}),
    subject: proposalSubject(i, !!i.reminderNo),
    html,
    text,
    attachments: i.pdf ? [{ filename: i.pdf.filename, content: i.pdf.base64 }] : [],
  }
}

// Follow-ups: the first on Arizona day 3 after the first email, the second on day 7. A run that missed a day sends the
// one that is due, never both at once (the second waits for the next day's run).
export const REMINDER_DAYS = [3, 7] as const
export function reminderDue(firstSentAt: string, remindersSent: number, now: Date): 1 | 2 | null {
  if (remindersSent >= REMINDER_DAYS.length) return null
  const due = addCalendarDays(phoenixDay(new Date(firstSentAt)), REMINDER_DAYS[remindersSent])
  return phoenixDay(now) >= due ? ((remindersSent + 1) as 1 | 2) : null
}
