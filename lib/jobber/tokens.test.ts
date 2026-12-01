import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTokenManager, JobberReauthRequired, type TokenStore } from './tokens'

const now = 1_800_000_000_000
type Tokens = { accessToken: string | null; refreshToken: string | null; accessExpiresAt: number | null }

function memoryStore(initial: Tokens, order: string[] = []) {
  let current = { ...initial }
  let leased = false
  const store: TokenStore & { saved: Tokens | null; needsReauth: boolean } = {
    saved: null,
    needsReauth: false,
    read: async () => ({ ...current }),
    claimRefresh: async () => (leased ? false : (leased = true)),
    saveTokens: async (t) => {
      order.push('saveTokens')
      current = { ...t }
      store.saved = { ...t }
      leased = false
      store.needsReauth = false
    },
    markNeedsReauth: async () => {
      store.needsReauth = true
      leased = false
    },
  }
  return store
}

function tokenReply(access: string, refresh: string, order: string[] = []) {
  return vi.fn<typeof fetch>(async () => {
    order.push('http')
    return Response.json({ access_token: access, refresh_token: refresh, expires_in: 3600 })
  })
}

const expired = { accessToken: 'a1', refreshToken: 'r1', accessExpiresAt: now - 1 }

beforeEach(() => {
  vi.stubEnv('JOBBER_CLIENT_ID', 'test-client-id')
  vi.stubEnv('JOBBER_CLIENT_SECRET', 'test-client-secret')
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

describe('token manager', () => {
  it('returns the stored token without calling Jobber when it has more than 60 s left', async () => {
    const store = memoryStore({ accessToken: 'a1', refreshToken: 'r1', accessExpiresAt: now + 61_000 })
    const http = tokenReply('a2', 'r2')
    const m = createTokenManager(store, http, () => now)
    expect(await m.getAccessToken()).toBe('a1')
    expect(http).not.toHaveBeenCalled()
  })

  it('refreshes a token with 60 s or less left', async () => {
    const store = memoryStore({ accessToken: 'a1', refreshToken: 'r1', accessExpiresAt: now + 60_000 })
    const http = tokenReply('a2', 'r2')
    expect(await createTokenManager(store, http, () => now).getAccessToken()).toBe('a2')
  })

  it('refreshes an expired token and saves BOTH new tokens before returning', async () => {
    const order: string[] = []
    const store = memoryStore(expired, order)
    const http = tokenReply('a2', 'r2', order)
    const m = createTokenManager(store, http, () => now)
    const token = await m.getAccessToken()
    order.push('return')
    expect(token).toBe('a2')
    const [url, init] = http.mock.calls[0]
    expect(url).toBe('https://api.getjobber.com/api/oauth/token')
    const body = new URLSearchParams(String(init!.body))
    expect(String(init!.body)).toContain('grant_type=refresh_token')
    expect(body.get('refresh_token')).toBe('r1')
    expect(body.get('client_id')).toBe('test-client-id')
    expect(body.get('client_secret')).toBe('test-client-secret')
    expect(store.saved).toEqual({ accessToken: 'a2', refreshToken: 'r2', accessExpiresAt: now + 3600_000 })
    expect(order).toEqual(['http', 'saveTokens', 'return'])
  })

  it('refreshes when forced even if the token looks fresh', async () => {
    const store = memoryStore({ accessToken: 'a1', refreshToken: 'r1', accessExpiresAt: now + 3600_000 })
    const http = tokenReply('a2', 'r2')
    expect(await createTokenManager(store, http, () => now).getAccessToken({ force: true })).toBe('a2')
    expect(http).toHaveBeenCalledTimes(1)
  })

  it('refreshes once when two callers ask at the same moment', async () => {
    vi.useFakeTimers()
    const store = memoryStore(expired)
    const http = tokenReply('a2', 'r2')
    const m = createTokenManager(store, http, () => now)
    const both = Promise.all([m.getAccessToken(), m.getAccessToken()])
    await vi.advanceTimersByTimeAsync(500)
    const [x, y] = await both
    expect(http).toHaveBeenCalledTimes(1)
    expect(x).toBe('a2')
    expect(y).toBe('a2')
  })

  it('a caller without the lease gives up after 20 re-reads', async () => {
    vi.useFakeTimers()
    const store = memoryStore(expired)
    store.claimRefresh = async () => false // another server holds the lease and never finishes
    const http = tokenReply('a2', 'r2')
    const result = createTokenManager(store, http, () => now).getAccessToken()
    const settled = expect(result).rejects.toThrow(/refresh/i)
    await vi.advanceTimersByTimeAsync(20 * 500)
    await settled
    expect(http).not.toHaveBeenCalled()
  })

  it('marks the connection for re-authorisation when Jobber rejects the refresh token', async () => {
    const store = memoryStore(expired)
    const http = vi.fn(async () => Response.json({ error: 'invalid_grant' }, { status: 401 }))
    const m = createTokenManager(store, http, () => now)
    await expect(m.getAccessToken()).rejects.toBeInstanceOf(JobberReauthRequired)
    expect(store.needsReauth).toBe(true)
    expect(store.saved).toBeNull()
  })

  it('needs re-authorisation when never connected', async () => {
    const store = memoryStore({ accessToken: null, refreshToken: null, accessExpiresAt: null })
    const http = tokenReply('a2', 'r2')
    await expect(createTokenManager(store, http, () => now).getAccessToken()).rejects.toBeInstanceOf(JobberReauthRequired)
    expect(http).not.toHaveBeenCalled()
  })

  it('never puts a token in an error message', async () => {
    const store = memoryStore(expired)
    const http = vi.fn(async () => new Response('server error echoing r1 and test-client-secret', { status: 500 }))
    const error = await createTokenManager(store, http, () => now).getAccessToken().catch((e: Error) => e)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).not.toMatch(/r1|a1|test-client-secret/)
    expect(store.needsReauth).toBe(false)
  })

  it('times out a hung token request as an ordinary error, well inside the 30 s lease', async () => {
    const store = memoryStore(expired)
    let signal: AbortSignal | undefined
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    const http = vi.fn<typeof fetch>(async (_url, init) => {
      signal = init!.signal!
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError')
    })
    const error = await createTokenManager(store, http, () => now).getAccessToken().catch((e: Error) => e)
    expect(signal).toBeInstanceOf(AbortSignal)
    expect(timeout).toHaveBeenCalledWith(20_000)
    expect(error).not.toBeInstanceOf(JobberReauthRequired)
    expect((error as Error).message).toBe('Jobber token request timed out')
    expect(store.needsReauth).toBe(false)
    expect(store.saved).toBeNull()
  })

  it('exchanges an authorisation code and saves the tokens', async () => {
    const store = memoryStore({ accessToken: null, refreshToken: null, accessExpiresAt: null })
    const http = tokenReply('a1', 'r1')
    await createTokenManager(store, http, () => now).exchangeCode('code-1', 'http://localhost:3000/api/jobber/callback')
    expect(String(http.mock.calls[0][1]!.body)).toContain('grant_type=authorization_code')
    const body = new URLSearchParams(String(http.mock.calls[0][1]!.body))
    expect(body.get('code')).toBe('code-1')
    expect(body.get('redirect_uri')).toBe('http://localhost:3000/api/jobber/callback')
    expect(store.saved).toEqual({ accessToken: 'a1', refreshToken: 'r1', accessExpiresAt: now + 3600_000 })
  })
})
