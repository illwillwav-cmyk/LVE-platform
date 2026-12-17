import { describe, expect, it, vi } from 'vitest'
import { runPush } from './push-server'

type Sub = { user_id: string; endpoint: string; p256dh: string; auth: string }

// A chainable stand-in for the admin client: every query method returns the same thenable; it resolves to the table's rows.
function fakeDb(t: { cursor?: string; notices: unknown[]; profiles: unknown[]; subs: Sub[] }) {
  const log = { deleted: [] as string[], cursor: null as string | null, noticeQuery: [] as unknown[][], order: [] as string[], rpc: [] as unknown[] }
  const from = (table: string) => {
    let op = 'select'
    let arg: unknown
    const chain: Record<string, unknown> = {
      select: () => chain,
      delete: () => { op = 'delete'; return chain },
      update: (v: { last_at: string }) => { op = 'update'; log.cursor = v.last_at; log.order.push('cursor'); return chain },
      in: () => chain, order: () => chain, limit: () => chain, single: () => chain,
      gt: (...a: unknown[]) => { log.noticeQuery.push(a); return chain },
      lte: (...a: unknown[]) => { log.noticeQuery.push(a); return chain },
      eq: (_c: string, v: unknown) => { arg = v; return chain },
      then: (ok: (r: unknown) => unknown) => {
        if (op === 'delete') log.deleted.push(arg as string)
        const data = op !== 'select' ? null : table === 'push_cursor' ? { last_at: t.cursor ?? '2026-01-01T00:00:00Z' }
          : table === 'notifications' ? t.notices : t.subs
        return Promise.resolve({ data, error: null }).then(ok)
      },
    }
    return chain
  }
  const rpc = (name: string, args: unknown) => { log.rpc.push([name, args]); return Promise.resolve({ data: t.profiles, error: null }) }
  return { db: { from, rpc } as never, log }
}

const people = [{ id: 'tech1', role: 'tech', created_at: '2026-01-01T00:00:00Z', sees_bids: false, roadblocks: [] }]
const notice = (created_at: string) => ({
  id: created_at, kind: 'action_item', recipient_id: 'tech1', actor_id: 'boss', to_leads: false, created_at,
  actionItem: { id: 'a', title: 'Order cable', report_id: 'r', report: { report: 'Kickoff' } },
})
const sub = (endpoint: string): Sub => ({ user_id: 'tech1', endpoint, p256dh: 'p', auth: 'a' })
const now = new Date('2026-12-16T12:00:00Z')

describe('runPush', () => {
  it('sends nothing when there are no notices, and leaves the cursor alone', async () => {
    const { db, log } = fakeDb({ notices: [], profiles: people, subs: [sub('e1')] })
    const send = vi.fn()
    expect(await runPush(db, send, now)).toEqual({ notices: 0, sent: 0, dropped: 0 })
    expect(send).not.toHaveBeenCalled()
    expect(log.cursor).toBeNull()
  })

  it('sends each notice to the recipient device, hides the report from a tech, and moves the cursor to the last notice', async () => {
    const { db, log } = fakeDb({ notices: [notice('2026-12-16T11:00:00Z'), notice('2026-12-16T11:30:00Z')], profiles: people, subs: [sub('e1')] })
    const send = vi.fn().mockResolvedValue(undefined)
    expect(await runPush(db, send, now)).toEqual({ notices: 2, sent: 2, dropped: 0 })
    const body = JSON.parse(send.mock.calls[0][1])
    expect(body.body).toBe('New action item: Order cable')
    expect(send.mock.calls[0][1]).not.toContain('Kickoff')
    expect(log.cursor).toBe('2026-12-16T11:30:00Z')
    expect(log.noticeQuery).toContainEqual(['created_at', '2026-12-16T11:59:55.000Z'])
  })

  it('moves the cursor before sending, so a run killed mid-send does not repeat the batch', async () => {
    const { db, log } = fakeDb({ notices: [notice('2026-12-16T11:00:00Z')], profiles: people, subs: [sub('e1')] })
    const send = vi.fn(async () => { log.order.push('send') })
    await runPush(db, send, now)
    expect(log.order).toEqual(['cursor', 'send'])
  })

  it('skips notices over an hour old but still moves the cursor past them', async () => {
    const { db, log } = fakeDb({ notices: [notice('2026-12-16T10:59:59Z'), notice('2026-12-16T11:00:00Z')], profiles: people, subs: [sub('e1')] })
    const send = vi.fn().mockResolvedValue(undefined)
    expect(await runPush(db, send, now)).toEqual({ notices: 2, sent: 1, dropped: 0 })
    expect(log.cursor).toBe('2026-12-16T11:00:00Z')
  })

  it('asks push_audience about the batch\'s roadblocks and sends nobody it leaves out', async () => {
    const rb = { ...notice('2026-12-16T11:00:00Z'), roadblock_id: 'R1' }
    const { db, log } = fakeDb({ notices: [rb], profiles: [], subs: [sub('e1')] })
    const send = vi.fn()
    expect(await runPush(db, send, now)).toEqual({ notices: 1, sent: 0, dropped: 0 })
    expect(log.rpc).toEqual([['push_audience', { p_roadblocks: ['R1'] }]])
    expect(send).not.toHaveBeenCalled()
  })

  it('deletes a subscription the push service answers 410 or 404', async () => {
    const { db, log } = fakeDb({ notices: [notice('2026-12-16T11:00:00Z')], profiles: people, subs: [sub('gone'), sub('missing'), sub('ok')] })
    const send = vi.fn(async (s: { endpoint: string }) => {
      if (s.endpoint === 'gone') throw Object.assign(new Error('gone'), { statusCode: 410 })
      if (s.endpoint === 'missing') throw Object.assign(new Error('nf'), { statusCode: 404 })
    })
    expect(await runPush(db, send as never, now)).toEqual({ notices: 1, sent: 1, dropped: 2 })
    expect(log.deleted).toEqual(['gone', 'missing'])
  })

  it('keeps a subscription after a 500 and logs it', async () => {
    const { db, log } = fakeDb({ notices: [notice('2026-12-16T11:00:00Z')], profiles: people, subs: [sub('e1')] })
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const send = vi.fn().mockRejectedValue(Object.assign(new Error('boom'), { statusCode: 500 }))
    expect(await runPush(db, send, now)).toEqual({ notices: 1, sent: 0, dropped: 0 })
    expect(log.deleted).toEqual([])
    expect(err).toHaveBeenCalled()
    err.mockRestore()
  })
})
