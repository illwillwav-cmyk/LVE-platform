import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ role: null as string | null, set: vi.fn() }))
vi.mock('@/lib/auth', async (orig) => ({ ...(await orig<typeof import('@/lib/auth')>()), getSessionRole: async () => (state.role ? { role: state.role } : null) }))
vi.mock('next/headers', () => ({ cookies: async () => ({ set: state.set }) }))

import { setMode } from '@/lib/mode-actions'

beforeEach(() => state.set.mockClear())

describe('setMode', () => {
  it('sets a year-long Lax cookie for office', async () => {
    state.role = 'office'
    expect(await setMode('field')).toEqual({ ok: true })
    expect(state.set).toHaveBeenCalledWith('lve_mode', 'field', expect.objectContaining({ path: '/', sameSite: 'lax', maxAge: 31536000 }))
  })
  it.each(['supervisor', 'tech', null])('refuses %s and sets no cookie', async (role) => {
    state.role = role
    expect((await setMode('field')).ok).toBe(false)
    expect(state.set).not.toHaveBeenCalled()
  })
  it('refuses a bad mode', async () => {
    state.role = 'office'
    expect((await setMode('x' as never)).ok).toBe(false)
    expect(state.set).not.toHaveBeenCalled()
  })
})
