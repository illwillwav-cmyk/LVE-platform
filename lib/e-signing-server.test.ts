import { describe, expect, it, vi } from 'vitest'

// A stand-in client: every table query answers with `row`; get_proposal_by_token answers with `live`.
function fakeDb(live: unknown) {
  const row = {
    id: 'p1', version_id: 'v1', snapshot: {}, text: '{}', signature: { signer_name: 'Ann', signed_at: 'x', proposal_number: 'E-1', signed_pdf_path: 'p1/s.pdf' },
    version: { estimate_id: 'e1' }, token: 'tok', status: 'sent', is_project: false,
  }
  const query = (data: unknown): unknown => new Proxy({}, {
    get: (_, k) => (k === 'then' ? (ok: (v: unknown) => void) => ok({ data, error: null }) : () => query(data)),
  })
  return {
    from: () => query(row),
    rpc: (fn: string) => query(fn === 'get_proposal_by_token' ? live : null),
    storage: { from: () => ({ download: async () => ({ data: new Blob(['pdf']), error: null }) }) },
  }
}
let db = fakeDb(null)
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => db }))
const { signingState, loadSignedPdf } = await import('./e-signing-server')

describe('a proposal whose estimate is hidden (in the Trash, or under something that is)', () => {
  it('has no signing state', async () => {
    db = fakeDb(null)
    expect(await signingState('tok')).toBeNull()
    db = fakeDb({ snapshot: {} })
    expect(await signingState('tok')).not.toBeNull()
  })
  it('has no signed copy, by token or by version', async () => {
    expect(await loadSignedPdf(fakeDb(null) as never, { token: 'tok' })).toBeNull()
    expect(await loadSignedPdf(fakeDb(null) as never, { versionId: 'v1' })).toBeNull()
    expect(await loadSignedPdf(fakeDb({ snapshot: {} }) as never, { versionId: 'v1' })).not.toBeNull()
  })
})
