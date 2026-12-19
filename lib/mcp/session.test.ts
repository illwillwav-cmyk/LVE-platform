import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  user: { id: 'u1', app_metadata: {} } as { id: string; app_metadata: Record<string, unknown> } | null,
  role: 'office' as string | null,
}))
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: { getUser: async () => (state.user ? { data: { user: state.user }, error: null } : { data: { user: null }, error: { message: 'bad' } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.role ? { role: state.role } : null, error: null }) }) }) }),
  }),
}))

import { mcpSession } from './session'

const req = (auth?: string) => new Request('https://lve.test/api/mcp', { method: 'POST', headers: auth ? { Authorization: auth } : {} })

beforeEach(() => { state.user = { id: 'u1', app_metadata: {} }; state.role = 'office' })

describe('mcpSession', () => {
  it('401 with resource_metadata when no bearer', async () => {
    const r = (await mcpSession(req())) as Response
    expect(r.status).toBe(401)
    expect(r.headers.get('WWW-Authenticate')).toContain('resource_metadata="https://lve.test/.well-known/oauth-protected-resource"')
  })
  it('401 when getUser fails', async () => {
    state.user = null
    expect(((await mcpSession(req('Bearer x'))) as Response).status).toBe(401)
  })
  for (const role of ['tech', 'supervisor']) {
    it(`403 for ${role}`, async () => {
      state.role = role
      const r = (await mcpSession(req('Bearer x'))) as Response
      expect(r.status).toBe(403)
      expect((await r.json()).error.message).toBe('The LVE connector is for the office.')
    })
  }
  it('403 when must change password', async () => {
    state.user = { id: 'u1', app_metadata: { must_change_password: true } }
    expect(((await mcpSession(req('Bearer x'))) as Response).status).toBe(403)
  })
  it('ctx for office', async () => {
    const c = (await mcpSession(req('Bearer x'))) as { userId: string; origin: string }
    expect(c.userId).toBe('u1')
    expect(c.origin).toBe('https://lve.test')
  })
})
