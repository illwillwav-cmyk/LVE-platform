import { beforeEach, describe, expect, it, vi } from 'vitest'

// Server side of View as: vault writes (they use the secret key) and the office actions refuse while viewing.
const TECH = '11111111-1111-4111-8111-111111111111'
const state = vi.hoisted(() => ({ viewAs: null as string | null, adminFrom: [] as string[] }))
const MSG = 'Read only while viewing as Terry Tech.'

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (n: string) => (n === 'lve_view_as' && state.viewAs ? { value: state.viewAs } : undefined), set: vi.fn(), delete: vi.fn() }),
}))
vi.mock('@/lib/auth', async (orig) => ({
  ...(await orig<typeof import('@/lib/auth')>()),
  getSessionRole: async () => ({
    userId: 'office-1', role: 'office',
    supabase: {
      auth: { getClaims: async () => ({ data: { claims: { sub: 'office-1', session_id: 's1' } } }) },
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: TECH, full_name: 'Terry Tech', role: 'tech' }, error: null }) }) }) }),
    },
  }),
  requireOffice: async () => { throw new Error('requireOffice must not be reached while viewing') },
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    auth: { admin: { getUserById: async () => ({ data: { user: { banned_until: null } }, error: null }) } },
    from: (t: string) => { state.adminFrom.push(t); throw new Error('no table access expected') },
  }),
}))
vi.mock('@/lib/vault-crypto', async (orig) => ({ ...(await orig<typeof import('@/lib/vault-crypto')>()), readVaultKeys: () => ({}) }))

const req = (method: string, body: unknown = {}) =>
  new Request('http://localhost/api/vault/logins', { method, headers: { origin: 'http://localhost', 'content-type': 'application/json' }, body: JSON.stringify(body) })

beforeEach(() => { state.viewAs = TECH; state.adminFrom = [] })

describe('vault writes while viewing as', () => {
  it('refuse adding, changing or deleting a login, and adding a passkey, with 409 and nothing touched', async () => {
    const logins = await import('@/app/api/vault/logins/route')
    const passkey = await import('@/app/api/vault/passkey/route')
    for (const res of [await logins.POST(req('POST', { site: TECH })), await logins.DELETE(req('DELETE', { id: TECH })),
      await passkey.POST(req('POST', { step: 'options', password: 'x' }))]) {
      expect(res.status).toBe(409)
      expect((await res.json()).message).toBe(MSG)
    }
    expect(state.adminFrom).toEqual([])
  })
  it('refuse the office vault writes (remove devices, mark changed, note reviews) with 409 and nothing touched', async () => {
    const office = await import('@/app/api/vault/office/route')
    const notes = await import('@/app/api/vault/notes/route')
    for (const res of [await office.POST(req('POST', { action: 'remove_devices', userId: TECH })), await notes.POST(req('POST', { id: TECH }))]) {
      expect(res.status).toBe(409)
      expect((await res.json()).message).toBe(MSG)
    }
    expect(state.adminFrom).toEqual([])
  })
  it('are not refused by this guard when not viewing (the usual unlock check answers instead)', async () => {
    state.viewAs = null
    const logins = await import('@/app/api/vault/logins/route')
    expect((await logins.POST(req('POST', {}))).status).toBe(401)
  })
})

describe('office actions while viewing as', () => {
  it('refuse before doing anything', async () => {
    const { setAccess } = await import('@/app/(app)/actions')
    const { deleteRfi } = await import('@/app/(app)/rfis/actions')
    const { emailProposal } = await import('@/app/(app)/proposal-email-actions')
    expect(await setAccess('x', true)).toEqual({ ok: false, message: MSG })
    expect(await deleteRfi('x')).toEqual({ ok: false, message: MSG })
    expect(await emailProposal('x', { to: 'a@b.c', cc: '', message: '' })).toEqual({ ok: false, message: MSG })
  })
})
