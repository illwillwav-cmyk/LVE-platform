import { beforeEach, describe, expect, it, vi } from 'vitest'
import { accessRemoved, ForbiddenError, homeFor, requireOffice, requirePerm, requirePrices } from '@/lib/auth'

const state = vi.hoisted(() => ({
  sub: null as string | null,
  tokenSub: null as string | null,
  banned: false,
  mustChange: false,
  role: null as string | null,
  profileError: null as { message: string } | null,
  profileQueriedFor: null as string | null,
  perms: null as string[] | null,   // null: the role's defaults (what my_permissions answers with the seeded roles)
  permError: null as { message: string } | null,
}))
const DEFAULTS: Record<string, string[]> = {
  office: ['settings.edit', 'money.costs', 'money.labor', 'money.sell', 'purchasing.requests', 'purchasing.po', 'purchasing.receive'],
  supervisor: ['money.costs', 'purchasing.receive'],
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      // getClaims only reads the token, so it still has an id for a banned user.
      getClaims: async () => ({ data: state.sub ? { claims: { sub: state.tokenSub ?? state.sub } } : null, error: null }),
      // getUser asks the auth server, which refuses a banned user even while their token is unexpired.
      getUser: async () =>
        state.sub && !state.banned
          ? { data: { user: { id: state.sub, app_metadata: { must_change_password: state.mustChange } } }, error: null }
          : { data: { user: null }, error: { message: state.banned ? 'User is banned' : 'no session' } },
    },
    rpc: async (fn: string) => fn === 'my_permissions' && !state.permError
      ? { data: state.perms ?? DEFAULTS[state.role ?? ''] ?? [], error: null }
      : { data: null, error: state.permError ?? { message: `unexpected rpc ${fn}` } },
    from: (table: string) => ({
      select: () => ({
        eq: (column: string, value: string) => ({
          maybeSingle: async () => {
            state.profileQueriedFor = `${table}.${column}=${value}`
            return state.profileError
              ? { data: null, error: state.profileError }
              : { data: state.role ? { role: state.role } : null, error: null }
          },
        }),
      }),
    }),
  }),
}))

describe('requireOffice', () => {
  beforeEach(() => {
    state.sub = null
    state.tokenSub = null
    state.banned = false
    state.mustChange = false
    state.role = null
    state.profileError = null
    state.profileQueriedFor = null
  })

  it('refuses someone still on a starting password, whatever their role', async () => {
    state.sub = 'u1'
    state.role = 'office'
    state.mustChange = true
    await expect(requireOffice()).rejects.toBeInstanceOf(ForbiddenError)
    await expect(requirePrices()).rejects.toBeInstanceOf(ForbiddenError)
  })

  it('refuses when the token and the auth server disagree on who it is', async () => {
    state.sub = 'u1'
    state.tokenSub = 'u9'
    state.role = 'office'
    await expect(requireOffice()).rejects.toBeInstanceOf(ForbiddenError)
  })

  it('returns the user id for an office user', async () => {
    state.sub = 'u1'
    state.role = 'office'
    expect((await requireOffice()).userId).toBe('u1')
    expect(state.profileQueriedFor).toBe('profiles.id=u1')
  })

  it('throws ForbiddenError for a tech', async () => {
    state.sub = 'u2'
    state.role = 'tech'
    await expect(requireOffice()).rejects.toBeInstanceOf(ForbiddenError)
  })

  it('throws ForbiddenError with no session', async () => {
    await expect(requireOffice()).rejects.toBeInstanceOf(ForbiddenError)
    expect(state.profileQueriedFor).toBeNull()
  })

  it('treats a removed (banned) user as signed out', async () => {
    state.sub = 'u1'
    state.role = 'office'
    state.banned = true
    await expect(requireOffice()).rejects.toBeInstanceOf(ForbiddenError)
  })

  it('throws ForbiddenError when the user has no profile row', async () => {
    state.sub = 'u3'
    await expect(requireOffice()).rejects.toBeInstanceOf(ForbiddenError)
  })

  it('rethrows a profile lookup failure instead of treating it as forbidden', async () => {
    state.sub = 'u1'
    state.profileError = { message: 'connection refused' }
    const result = requireOffice()
    await expect(result).rejects.not.toBeInstanceOf(ForbiddenError)
    await expect(result).rejects.toThrow('connection refused')
  })
})

describe('requirePrices', () => {
  beforeEach(() => {
    state.sub = null
    state.banned = false
    state.role = null
    state.profileError = null
  })

  it('lets office and supervisors see prices, not techs', async () => {
    state.sub = 'u1'
    state.role = 'office'
    expect(await requirePrices()).toMatchObject({ userId: 'u1', role: 'office' })
    state.role = 'supervisor'
    expect(await requirePrices()).toMatchObject({ userId: 'u1', role: 'supervisor' })
    state.role = 'tech'
    await expect(requirePrices()).rejects.toBeInstanceOf(ForbiddenError)
    state.sub = null
    await expect(requirePrices()).rejects.toBeInstanceOf(ForbiddenError)
  })
})

describe('requirePerm', () => {
  beforeEach(() => {
    state.sub = 'u1'
    state.banned = false
    state.role = 'office'
    state.profileError = null
    state.perms = null
    state.permError = null
  })

  it('lets an office user holding the permission through', async () => {
    state.perms = ['people.manage']
    expect(await requirePerm('people.manage')).toMatchObject({ userId: 'u1' })
  })
  it('refuses an office user without it', async () => {
    await expect(requirePerm('people.manage')).rejects.toBeInstanceOf(ForbiddenError)
  })
  it('refuses the wrong base even with the permission (office pages live under (app))', async () => {
    state.role = 'supervisor'
    state.perms = ['money.costs', 'purchasing.requests']
    await expect(requirePerm('purchasing.requests')).rejects.toBeInstanceOf(ForbiddenError)
  })
  it('refuses a removed user', async () => {
    state.perms = ['people.manage']
    state.banned = true
    await expect(requirePerm('people.manage')).rejects.toBeInstanceOf(ForbiddenError)
  })
  it('rethrows a failed permission lookup instead of treating it as forbidden', async () => {
    state.permError = { message: 'timeout' }
    await expect(requirePerm('settings.edit')).rejects.toThrow('timeout')
  })
  it('requirePrices needs See costs', async () => {
    state.perms = ['money.labor']
    await expect(requirePrices()).rejects.toBeInstanceOf(ForbiddenError)
    state.role = 'supervisor'
    state.perms = []
    await expect(requirePrices()).rejects.toBeInstanceOf(ForbiddenError)
  })
})

describe('homeFor', () => {
  it('sends each role home', () => { expect(homeFor('office')).toBe('/'); expect(homeFor('tech')).toBe('/my'); expect(homeFor(null)).toBe('/no-access') })
  it('sends a supervisor to the field app', () => expect(homeFor('supervisor')).toBe('/field'))
})

describe('accessRemoved', () => {
  const now = new Date('2026-11-15T12:00:00Z')
  it('is true only while the ban runs', () => {
    expect(accessRemoved('2126-10-22T06:20:22Z', now)).toBe(true)
    expect(accessRemoved('2026-11-15T11:59:59Z', now)).toBe(false)
    expect(accessRemoved(undefined, now)).toBe(false)
    expect(accessRemoved(null, now)).toBe(false)
  })
})
