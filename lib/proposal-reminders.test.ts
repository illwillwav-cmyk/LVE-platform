import { describe, expect, it, vi } from 'vitest'
import { runProposalReminders } from './proposal-reminders'

// A stand-in for the secret-key client: each table answers with its rows whatever the filters.
function fakeDb(trash: { kind: string; record_id: string }[], estimate: Record<string, unknown> = {}) {
  const rows: Record<string, unknown[]> = {
    proposal_emails: [{ estimate_id: 'e1', version_id: 'v1', kind: 'sent', to_email: 'jane@example.com', cc: [], sent_by: 'u1', sent_at: '2026-12-01T16:00:00Z', error: null }],
    estimates: [{ id: 'e1', title: 'Gate', status: 'sent', current_version_id: 'v1', reminders_on: true, change_order_job_id: null, customer_id: 'c1', property_id: 's1', parent_estimate_id: null, ...estimate }],
    proposals: [{ id: 'p1', version_id: 'v1', token: 'tok', number: 'E-1 v1' }],
    proposal_signatures: [],
    profiles: [{ id: 'u1', full_name: 'Olive' }],
  }
  const query = (data: unknown): unknown => new Proxy({}, {
    get: (_, k) => (k === 'then' ? (ok: (v: unknown) => void) => ok({ data, error: null }) : () => query(data)),
  })
  return {
    from: (t: string) => query(t === 'proposal_emails' || t === 'notifications' ? (rows[t] ?? { id: 'log1' }) : rows[t]),
    rpc: (fn: string) => query(fn === 'trash_list' ? trash : null),
    auth: { admin: { getUserById: async () => ({ data: { user: { email: 'olive@example.com' } } }) } },
  }
}

describe('runProposalReminders', () => {
  const opts = { now: new Date('2026-12-04T15:00:00Z'), siteUrl: 'https://lve.test', fromAddress: 'LVE <lve@example.com>' }
  it('follows up a sent proposal', async () => {
    const send = vi.fn(async () => ({ id: 'm1' }))
    expect(await runProposalReminders(fakeDb([]) as never, send, opts)).toEqual({ sent: 1, failed: 0 })
  })
  it('never follows up an estimate in the Trash', async () => {
    const send = vi.fn(async () => ({ id: 'm1' }))
    expect(await runProposalReminders(fakeDb([{ kind: 'estimate', record_id: 'e1' }]) as never, send, opts)).toEqual({ sent: 0, failed: 0 })
    expect(send).not.toHaveBeenCalled()
  })
  it('never follows up an estimate hidden under something in the Trash', async () => {
    const send = vi.fn(async () => ({ id: 'm1' }))
    const under = [
      [{ kind: 'job', record_id: 'j1' }, { change_order_job_id: 'j1' }],
      [{ kind: 'customer', record_id: 'c1' }, {}],
      [{ kind: 'site', record_id: 's1' }, {}],
      [{ kind: 'estimate', record_id: 'pr1' }, { parent_estimate_id: 'pr1' }],
    ] as const
    for (const [t, e] of under) expect(await runProposalReminders(fakeDb([t], e) as never, send, opts)).toEqual({ sent: 0, failed: 0 })
    expect(send).not.toHaveBeenCalled()
  })
})
