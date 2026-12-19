import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { emailConfigured, sendEmail } from './email-server'
import { buildProposalEmail, checkEmailInput, fromHeader, isEmail, parseAddresses, proposalSubject, reminderDue } from './proposal-email'
import { remindersToSend, type ReminderCandidate } from './proposal-reminders'

const base = {
  title: 'Lobby <cameras>', number: 'E-12 v1', isChangeOrder: false, message: 'Hi Jane,\nHere it is.',
  signUrl: 'https://lve.test/p/tok', estimatorName: 'Sam Estimator', estimatorEmail: 'sam@acme-lv.test',
  fromAddress: 'proposals@acme-lv.test', to: ['jane@example.com'], cc: ['bob@example.com'],
}

describe('the proposal email', () => {
  it('is from the estimator at Acme Low Voltage, replies to them, with the PDF attached and a sign link', () => {
    const m = buildProposalEmail({ ...base, pdf: { filename: 'Proposal E-12 v1.pdf', base64: 'JVBERi0=' } })
    expect(m.from).toBe('"Sam Estimator at Acme Low Voltage" <proposals@acme-lv.test>')
    expect(m.replyTo).toBe('sam@acme-lv.test')
    expect(m.subject).toBe('Proposal: Lobby cameras from Acme Low Voltage')
    expect(m.attachments).toEqual([{ filename: 'Proposal E-12 v1.pdf', content: 'JVBERi0=' }])
    expect(m.html).toContain('href="https://lve.test/p/tok"')
    expect(m.html).toContain('Review and sign')
    expect(m.html).toContain('Lobby &lt;cameras&gt;')   // escaped, never raw HTML
    expect(m.html).not.toContain('<cameras>')
    expect(m.text).toContain('Review and sign: https://lve.test/p/tok')
    expect(m.cc).toEqual(['bob@example.com'])
  })
  it('names a change order as one', () => {
    expect(proposalSubject({ title: 'Add 2 doors', isChangeOrder: true })).toBe('Change order: Add 2 doors from Acme Low Voltage')
  })
  it('a reminder says so, carries no attachment and still links to sign', () => {
    const m = buildProposalEmail({ ...base, message: '', reminderNo: 2 })
    expect(m.subject).toBe('Reminder: Proposal: Lobby cameras from Acme Low Voltage')
    expect(m.attachments).toEqual([])
    expect(m.text).toContain('Just following up on the proposal we sent (E-12 v1)')
    expect(m.text).toContain('https://lve.test/p/tok')
  })
  it('keeps the From header whole whatever the name holds', () => {
    expect(fromHeader('Eve "x" <evil@x>\r\nBcc: a@b', 'p@s.com')).toBe('"Eve x evil@x Bcc: a@b at Acme Low Voltage" <p@s.com>')
    expect(fromHeader('', 'p@s.com')).toBe('"Acme Low Voltage" <p@s.com>')
  })
  it('reads addresses and names the first bad one', () => {
    expect(parseAddresses('a@x.com, b@y.org\nc@z.io')).toEqual({ ok: true, list: ['a@x.com', 'b@y.org', 'c@z.io'] })
    expect(parseAddresses('')).toEqual({ ok: true, list: [] })
    expect(parseAddresses('a@x.com, nope')).toEqual({ ok: false, bad: 'nope' })
    expect(isEmail('a@b')).toBe(false)
    expect(isEmail('"a"@b.com')).toBe(false)
  })
})

describe('reminder timing (Arizona days)', () => {
  const sent = '2026-12-01T22:30:00Z'   // Dec 1, 3:30 pm in Phoenix
  it('the first on day 3, the second on day 7, then none', () => {
    expect(reminderDue(sent, 0, new Date('2026-12-03T15:00:00Z'))).toBeNull()
    expect(reminderDue(sent, 0, new Date('2026-12-04T15:00:00Z'))).toBe(1)
    expect(reminderDue(sent, 1, new Date('2026-12-07T15:00:00Z'))).toBeNull()
    expect(reminderDue(sent, 1, new Date('2026-12-08T15:00:00Z'))).toBe(2)
    expect(reminderDue(sent, 2, new Date('2026-12-30T15:00:00Z'))).toBeNull()
  })
  it('counts Phoenix days, not UTC days', () => {
    const late = '2026-12-02T06:30:00Z'   // still Dec 1 in Phoenix (11:30 pm)
    expect(reminderDue(late, 0, new Date('2026-12-04T15:00:00Z'))).toBe(1)
  })
  it('after a missed run sends only the one due, never both', () => {
    expect(reminderDue(sent, 0, new Date('2026-12-20T15:00:00Z'))).toBe(1)
  })
})

describe('who gets a follow-up', () => {
  const now = new Date('2026-12-04T15:00:00Z')
  const cand = (over: Partial<ReminderCandidate> = {}, est: Partial<ReminderCandidate['estimate']> = {}): ReminderCandidate => ({
    versionId: 'v1', signed: false,
    estimate: { id: 'e1', title: 'T', status: 'viewed', current_version_id: 'v1', reminders_on: true, change_order_job_id: null, ...est },
    emails: [{ kind: 'sent', to_email: 'jane@example.com', cc: [], sent_by: 'u1', sent_at: '2026-12-01T16:00:00Z', error: null }],
    ...over,
  })
  it('a sent or viewed, unsigned, current proposal with follow-ups on', () => {
    expect(remindersToSend([cand()], now).map((r) => r.n)).toEqual([1])
  })
  it('stops on signed, accepted, declined, expired, revised, switched off, or never emailed', () => {
    for (const c of [cand({ signed: true }), cand({}, { status: 'accepted' }), cand({}, { status: 'declined' }), cand({}, { status: 'expired' }),
      cand({}, { current_version_id: 'v2' }), cand({}, { reminders_on: false }), cand({ emails: [] })]) {
      expect(remindersToSend([c], now)).toEqual([])
    }
  })
  it('a failed send does not count as sent, and a failed reminder is tried again', () => {
    const failedFirst = cand({ emails: [{ kind: 'sent', to_email: 'j@x.com', cc: [], sent_by: 'u1', sent_at: '2026-12-01T16:00:00Z', error: 'boom' }] })
    expect(remindersToSend([failedFirst], now)).toEqual([])
    const c = cand()
    c.emails.push({ kind: 'reminder', to_email: 'jane@example.com', cc: [], sent_by: 'u1', sent_at: '2026-12-04T15:00:00Z', error: 'down' })
    expect(remindersToSend([c], now).map((r) => r.n)).toEqual([1])
  })
})

describe('the sender', () => {
  afterEach(() => vi.unstubAllEnvs())
  it('is hidden until both the key and the from address are set', () => {
    vi.stubEnv('LVE_EMAIL_FAKE_INBOX', '')
    vi.stubEnv('RESEND_API_KEY', '')
    vi.stubEnv('LVE_EMAIL_FROM', 'p@s.com')
    expect(emailConfigured()).toBe(false)
    vi.stubEnv('RESEND_API_KEY', 're_test')
    expect(emailConfigured()).toBe(true)
  })
  it('posts to Resend with the key, the attachment and reply-to (a fake fetch: nothing leaves the machine)', async () => {
    vi.stubEnv('LVE_EMAIL_FAKE_INBOX', '')
    vi.stubEnv('RESEND_API_KEY', 're_test')
    vi.stubEnv('LVE_EMAIL_FROM', 'p@s.com')
    const calls: [string, RequestInit][] = []
    const fake = (async (url: string, init: RequestInit) => {
      calls.push([url, init])
      return new Response(JSON.stringify({ id: 'abc' }), { status: 200 })
    }) as unknown as typeof fetch
    const msg = buildProposalEmail({ ...base, pdf: { filename: 'P.pdf', base64: 'AA==' } })
    expect(await sendEmail(msg, fake)).toEqual({ id: 'abc' })
    expect(calls[0][0]).toBe('https://api.resend.com/emails')
    expect((calls[0][1].headers as Record<string, string>).Authorization).toBe('Bearer re_test')
    const body = JSON.parse(calls[0][1].body as string)
    expect(body).toMatchObject({ to: ['jane@example.com'], cc: ['bob@example.com'], reply_to: 'sam@acme-lv.test', attachments: [{ filename: 'P.pdf', content: 'AA==' }] })
  })
  it('says why Resend refused', async () => {
    vi.stubEnv('LVE_EMAIL_FAKE_INBOX', '')
    vi.stubEnv('RESEND_API_KEY', 're_test')
    vi.stubEnv('LVE_EMAIL_FROM', 'p@s.com')
    const fake = (async () => new Response(JSON.stringify({ message: 'domain not verified' }), { status: 403 })) as unknown as typeof fetch
    await expect(sendEmail(buildProposalEmail(base), fake)).rejects.toThrow('domain not verified')
  })
  it('the fake inbox wins over a real key, and is off when its folder is gone', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lve-inbox-'))
    vi.stubEnv('LVE_EMAIL_FAKE_INBOX', dir)
    vi.stubEnv('RESEND_API_KEY', 're_live_would_be_here')
    vi.stubEnv('LVE_EMAIL_FROM', 'p@s.com')
    const never = (() => { throw new Error('fetch must not be called') }) as unknown as typeof fetch
    expect(emailConfigured()).toBe(true)
    const { id } = await sendEmail(buildProposalEmail(base), never)
    const files = readdirSync(dir)
    expect(files).toHaveLength(1)
    expect(JSON.parse(readFileSync(join(dir, files[0]), 'utf8'))).toMatchObject({ id, to: ['jane@example.com'] })
    rmSync(dir, { recursive: true })
    expect(emailConfigured()).toBe(false)
    await expect(sendEmail(buildProposalEmail(base), never)).rejects.toThrow('not set up')
  })
})

describe('checkEmailInput (the same checks before locking and on the server)', () => {
  it('passes one To and some CCs', () =>
    expect(checkEmailInput({ to: 'a@b.test', cc: 'c@d.test, e@f.test', message: 'hi' })).toEqual({ ok: true, to: ['a@b.test'], cc: ['c@d.test', 'e@f.test'] }))
  it('words each refusal', () => {
    expect(checkEmailInput({ to: 'nope', cc: '', message: '' })).toEqual({ ok: false, message: 'nope is not an email address.' })
    expect(checkEmailInput({ to: 'a@b.test b@c.test', cc: '', message: '' })).toEqual({ ok: false, message: 'Enter one To address; put others in CC.' })
    expect(checkEmailInput({ to: 'a@b.test', cc: 'x', message: '' })).toEqual({ ok: false, message: 'x is not an email address.' })
    expect(checkEmailInput({ to: 'a@b.test', cc: Array.from({ length: 11 }, (_, i) => `c${i}@d.test`).join(','), message: '' }))
      .toEqual({ ok: false, message: 'At most 10 CC addresses.' })
    expect(checkEmailInput({ to: 'a@b.test', cc: '', message: 'x'.repeat(4001) })).toEqual({ ok: false, message: 'The message is too long (4,000 characters at most).' })
  })
})
