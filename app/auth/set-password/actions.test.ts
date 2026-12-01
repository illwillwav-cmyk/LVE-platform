import { beforeEach, describe, expect, it, vi } from 'vitest'
import { choosePassword } from './actions'

const { auth, updateUserById } = vi.hoisted(() => ({
  auth: { getUser: vi.fn(), updateUser: vi.fn() },
  updateUserById: vi.fn(),
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth }) }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ auth: { admin: { updateUserById } } }) }))

const flagged = { data: { user: { id: 'u9', app_metadata: { must_change_password: true } } }, error: null }

describe('choosePassword', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    auth.getUser.mockResolvedValue(flagged)
    auth.updateUser.mockResolvedValue({ data: { user: {} }, error: null })
    updateUserById.mockResolvedValue({ data: { user: {} }, error: null })
  })

  it('sets the password with their own session, then clears the flag', async () => {
    expect(await choosePassword('a-new-password')).toEqual({ ok: true })
    expect(auth.updateUser).toHaveBeenCalledWith({ password: 'a-new-password' })
    expect(updateUserById).toHaveBeenCalledWith('u9', { app_metadata: { must_change_password: false } })
  })

  it('keeps the flag when the starting password is reused, and says so plainly', async () => {
    auth.updateUser.mockResolvedValue({ data: { user: null }, error: { code: 'same_password', message: 'New password should be different' } })
    expect(await choosePassword('abcd-efgh-jkmn')).toEqual({ ok: false, message: 'Choose a password different from your starting one.' })
    expect(updateUserById).not.toHaveBeenCalled()
  })

  it('refuses without a session and changes nothing', async () => {
    auth.getUser.mockResolvedValue({ data: { user: null }, error: { message: 'no session' } })
    expect(await choosePassword('a-new-password')).toMatchObject({ ok: false })
    expect(auth.updateUser).not.toHaveBeenCalled()
    expect(updateUserById).not.toHaveBeenCalled()
  })

  it('leaves the admin client alone for someone who was never flagged (an old invite link)', async () => {
    auth.getUser.mockResolvedValue({ data: { user: { id: 'u9', app_metadata: {} } }, error: null })
    expect(await choosePassword('a-new-password')).toEqual({ ok: true })
    expect(updateUserById).not.toHaveBeenCalled()
  })
})
