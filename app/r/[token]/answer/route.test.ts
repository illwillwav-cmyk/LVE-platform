import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  rfi: null as Record<string, unknown> | null,
  answerError: null as { code?: string; message: string } | null,
}))
const rpc = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ rpc }) }))
import { POST } from './route'

const snapshot = { subject: 'Door', sections: [{ id: 's1', title: 'A', questions: [{ id: 'q1', text: 'Which?', detail: '', choices: ['One', 'Two'] }] }] }
const good = { answers: { q1: { choices: [1], text: 'Yes' } }, name: 'Pat Doe', email: 'pat@example.test' }
const call = (body: unknown, token = 't'.repeat(43), headers: Record<string, string> = {}) =>
  POST(new Request(`http://x/r/${token}/answer`, {
    method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9, 10.0.0.1', 'user-agent': 'Test UA', ...headers },
  }), { params: Promise.resolve({ token }) })
const answerCalls = () => rpc.mock.calls.filter(([fn]) => fn === 'answer_rfi')

describe('RFI answer route', () => {
  beforeEach(() => {
    state.rfi = { snapshot, status: 'sent', answers: null, answered_name: null, answered_at: null }
    state.answerError = null
    rpc.mockReset()
    rpc.mockImplementation(async (fn: string) => fn === 'get_rfi_by_token'
      ? { data: state.rfi, error: null }
      : { data: state.answerError ? null : 'id', error: state.answerError })
  })

  // Only checks that every 404 carries the same body; that get_rfi_by_token hides drafts is covered by pgTAP
  // (supabase/tests/80_rfis.test.sql).
  it('404s an unknown token, with the same body each time', async () => {
    state.rfi = null
    const a = await call(good, 'random')
    const b = await call(good, 'another-random')
    expect(a.status).toBe(404)
    expect(await a.json()).toEqual({ message: 'This RFI link isn\'t valid.' })
    expect(b.status).toBe(404)
    expect(await b.json()).toEqual({ message: 'This RFI link isn\'t valid.' })
    expect(a.headers.get('cache-control')).toBe('no-store')
    expect(a.headers.get('x-robots-tag')).toBe('noindex')
    expect(answerCalls()).toHaveLength(0)
  })

  it('400s a choice that does not exist without calling answer_rfi', async () => {
    const res = await call({ ...good, answers: { q1: { choices: [2], text: '' } } })
    expect(res.status).toBe(400)
    expect((await res.json()).message).toBe('An answer picks a choice that does not exist.')
    expect(answerCalls()).toHaveLength(0)
  })

  it.each([
    [{ ...good, name: '  ' }],
    [{ ...good, email: 'not-an-email' }],
    [{ ...good, name: 7 }],
    ['not json'],
    [[1, 2]],
  ])('400s a bad body %#', async (body) => {
    expect((await call(body)).status).toBe(400)
    expect(answerCalls()).toHaveLength(0)
  })

  it('413s a body over 512 KB, by header and by actual length', async () => {
    const big = { ...good, answers: { q1: { choices: [], text: 'x'.repeat(512 * 1024) } } }
    expect((await call(big)).status).toBe(413)
    expect((await call(good, undefined, { 'content-length': String(512 * 1024 + 1) })).status).toBe(413)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('does not refuse a ~100 KB body for size', async () => {
    // 25 questions of 4,000 characters each
    const qs = Array.from({ length: 25 }, (_, i) => ({ id: `q${i}`, text: 'Q', detail: '', choices: [] }))
    state.rfi = { ...state.rfi, snapshot: { ...snapshot, sections: [{ id: 's1', title: 'A', questions: qs }] } }
    const answers = Object.fromEntries(qs.map((q) => [q.id, { choices: [], text: 'x'.repeat(4000) }]))
    const res = await call({ ...good, answers })
    expect(res.status).toBe(200)
    expect(answerCalls()).toHaveLength(1)
  })

  it('answers with the request IP and device', async () => {
    const res = await call(good)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(answerCalls()[0][1]).toEqual({
      p_token: 't'.repeat(43), p_answers: good.answers, p_name: 'Pat Doe', p_email: 'pat@example.test',
      p_ip: '203.0.113.9', p_user_agent: 'Test UA',
    })
  })

  it('409s an already answered RFI', async () => {
    state.rfi = { ...state.rfi, status: 'answered' }
    const res = await call(good)
    expect(res.status).toBe(409)
    expect((await res.json()).message).toBe('This RFI was already answered.')
    expect(answerCalls()).toHaveLength(0)
  })

  it('409s when answer_rfi says the RFI is not open (answered meanwhile)', async () => {
    state.answerError = { code: 'P0001', message: 'rfi is not open' }
    const res = await call(good)
    expect(res.status).toBe(409)
    expect((await res.json()).message).toBe('This RFI was already answered.')
  })

  it('400s answer_rfi validation errors, 500s anything else', async () => {
    state.answerError = { code: 'P0001', message: 'email is not valid' }
    expect((await call(good)).status).toBe(400)
    state.answerError = { code: 'XX000', message: 'boom' }
    expect((await call(good)).status).toBe(500)
  })

  describe('answer kinds', () => {
    const kinds = { subject: 'Door', sections: [{ id: 's1', title: 'A', questions: [
      { id: 'q1', text: 'Which?', detail: '', choices: ['Yes', 'No'], kind: 'one' },
      { id: 'q2', text: 'How high?', detail: '', choices: [], kind: 'number', unit: 'in.' },
      { id: 'q3', text: 'When?', detail: '', choices: [], kind: 'date' },
    ] }] }
    beforeEach(() => { state.rfi = { ...state.rfi, snapshot: kinds } })

    it('400s two ticks on a pick-one question without calling answer_rfi', async () => {
      const res = await call({ ...good, answers: { q1: { choices: [0, 1], text: '' } } })
      expect(res.status).toBe(400)
      expect((await res.json()).message).toBe('Pick one answer for Q1.')
      expect(answerCalls()).toHaveLength(0)
    })

    // the form sends '.5' as '0.5' (normaliseNumber, unit-tested in lib/rfi.test.ts)
    it('accepts a normalised number and a date as value', async () => {
      const answers = { q1: { choices: [0], text: '' }, q2: { choices: [], text: '', value: '0.5' }, q3: { choices: [], text: '', value: '2026-12-12' } }
      const res = await call({ ...good, answers })
      expect(res.status).toBe(200)
      expect(answerCalls()[0][1].p_answers).toEqual(answers)
    })

    it.each(['answer does not fit the question', 'date is not valid', 'number is not valid'])('400s answer_rfi refusing: %s', async (message) => {
      state.answerError = { code: 'P0001', message }
      const res = await call({ ...good, answers: { q3: { choices: [], text: '', value: '2026-12-12' } } })
      expect(res.status).toBe(400)
      expect((await res.json()).message).toBe('Some answers could not be accepted. Reload the page and try again.')
    })
  })
})
