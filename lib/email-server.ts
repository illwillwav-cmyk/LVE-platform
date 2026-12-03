// Server only. Sends an email through Resend's REST API with plain fetch (no SDK), or, when LVE_EMAIL_FAKE_INBOX names
// a folder, writes it there as JSON and sends nothing (the browser tests read that folder). The key never leaves here.
// Relative imports only: the scheduled Netlify function bundles this file.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { EmailMessage } from './proposal-email'

// The fake inbox is a test-only folder outside the project: the ignore comments keep the build from tracing it.
const fakeInbox = () => process.env.LVE_EMAIL_FAKE_INBOX || ''

// Real: both the key and the from address are set. Fake (tests only): the inbox folder exists, so a test can turn
// email "off" by removing it. The fake always wins, so a test run can never send real mail.
export function emailConfigured(): boolean {
  if (fakeInbox()) return existsSync(/*turbopackIgnore: true*/ fakeInbox())
  return !!process.env.RESEND_API_KEY && !!process.env.LVE_EMAIL_FROM
}

export const emailFromAddress = (): string => process.env.LVE_EMAIL_FROM || 'proposals@example.test'

export type SendEmail = (msg: EmailMessage) => Promise<{ id: string }>

export async function sendEmail(msg: EmailMessage, fetchImpl: typeof fetch = fetch): Promise<{ id: string }> {
  const inbox = fakeInbox()
  if (inbox) {
    if (!existsSync(/*turbopackIgnore: true*/ inbox)) throw new Error('Email is not set up.')
    const id = `fake-${randomUUID()}`
    mkdirSync(/*turbopackIgnore: true*/ inbox, { recursive: true })
    writeFileSync(/*turbopackIgnore: true*/ join(inbox, `${Date.now()}-${id}.json`), JSON.stringify({ id, ...msg }))
    return { id }
  }
  const key = process.env.RESEND_API_KEY
  if (!key || !process.env.LVE_EMAIL_FROM) throw new Error('Email is not set up.')
  const res = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: msg.from, to: msg.to, cc: msg.cc.length ? msg.cc : undefined, reply_to: msg.replyTo,
      subject: msg.subject, html: msg.html, text: msg.text,
      attachments: msg.attachments.length ? msg.attachments : undefined,
    }),
    signal: AbortSignal.timeout(20_000),
  })
  const body = (await res.json().catch(() => null)) as { id?: string; message?: string } | null
  if (!res.ok || !body?.id) throw new Error(body?.message || `Resend answered ${res.status}`)
  return { id: body.id }
}
