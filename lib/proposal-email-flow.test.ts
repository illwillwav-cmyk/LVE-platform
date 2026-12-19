import { describe, expect, it, vi } from 'vitest'
import { publishThenEmail } from '@/lib/proposal-email-flow'

const input = { to: 'a@b.test', cc: '', message: 'hi' }
const emailOk = () => vi.fn(async () => ({ ok: true as const, to: 'a@b.test' }))

describe('publishThenEmail (audit #1: lock only on Send email)', () => {
  it('locks first, then emails', async () => {
    const order: string[] = []
    const publish = vi.fn(async () => { order.push('lock'); return { ok: true as const, url: 'u' } })
    const email = vi.fn(async () => { order.push('email'); return { ok: true as const, to: 'a@b.test' } })
    expect(await publishThenEmail(publish, input, email)).toEqual({ ok: true, to: 'a@b.test', published: true })
    expect(order).toEqual(['lock', 'email'])
  })
  it('a lock that fails sends nothing', async () => {
    const email = emailOk()
    expect(await publishThenEmail(async () => ({ ok: false, message: 'This version is locked.' }), input, email))
      .toEqual({ ok: false, message: 'This version is locked.', published: false })
    expect(email).not.toHaveBeenCalled()
  })
  it('$0 lines the server found after all: nothing locked or sent, and says why', async () => {
    const email = emailOk()
    const r = await publishThenEmail(async () => ({ ok: false, needsConfirm: 2 }), input, email)
    expect(r).toMatchObject({ ok: false, published: false })
    expect(email).not.toHaveBeenCalled()
  })
  it('already sent: just emails', async () => {
    const email = emailOk()
    expect(await publishThenEmail(undefined, input, email)).toEqual({ ok: true, to: 'a@b.test', published: false })
  })
  it('locked but the email failed: says so, and that it is locked', async () => {
    const r = await publishThenEmail(async () => ({ ok: true, url: 'u' }), input, async () => ({ ok: false, message: 'The email was not sent: x' }))
    expect(r).toEqual({ ok: false, message: 'The email was not sent: x', published: true })
  })
  it('a bad address is caught before anything is locked', async () => {
    const publish = vi.fn(async () => ({ ok: true as const, url: 'u' }))
    expect(await publishThenEmail(publish, { to: 'nope', cc: '', message: '' }, emailOk()))
      .toEqual({ ok: false, message: 'nope is not an email address.', published: false })
    expect(publish).not.toHaveBeenCalled()
  })
})
