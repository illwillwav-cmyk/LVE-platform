import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { JOBBER_TOKEN_URL } from './live'

const LEASE_WAIT_MS = 500
const LEASE_WAIT_TRIES = 20
// Shorter than the 30 s lease, so a hung request cannot outlive it and let a second refresh start.
const REQUEST_TIMEOUT_MS = 20_000

type StoredTokens = { accessToken: string | null; refreshToken: string | null; accessExpiresAt: number | null }
type NewTokens = { accessToken: string; refreshToken: string; accessExpiresAt: number }

export interface TokenStore {
  read(): Promise<StoredTokens>
  /** true if this caller now holds the 30-second refresh lease */
  claimRefresh(): Promise<boolean>
  /** also clears the lease and needs_reauth */
  saveTokens(t: NewTokens): Promise<void>
  markNeedsReauth(): Promise<void>
}

export class JobberReauthRequired extends Error {
  constructor() {
    super('Reconnect Jobber in Settings')
    this.name = 'JobberReauthRequired'
  }
}

// Every error here names only an HTTP status or code: token values, the client secret and reply bodies never reach a message or a log.
export function createTokenManager(store: TokenStore, http: typeof fetch, now: () => number = Date.now) {
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

  async function requestTokens(params: Record<string, string>): Promise<NewTokens> {
    const clientId = process.env.JOBBER_CLIENT_ID
    const clientSecret = process.env.JOBBER_CLIENT_SECRET
    if (!clientId || !clientSecret) throw new Error('JOBBER_CLIENT_ID and JOBBER_CLIENT_SECRET must be set')
    let res: Response
    try {
      res = await http(JOBBER_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...params }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
    } catch (e) {
      // Fixed messages: a network error's text is not ours to vouch for. Neither case means the token is dead.
      throw new Error(e instanceof Error && e.name === 'TimeoutError' ? 'Jobber token request timed out' : 'Jobber token request failed (network error)')
    }
    // Assumed (not in the docs we have): a dead refresh token or code comes back as 400 or 401, as in standard OAuth.
    if (res.status === 400 || res.status === 401) throw new JobberReauthRequired()
    if (!res.ok) throw new Error(`Jobber token request failed (HTTP ${res.status})`)
    const body = await res.json().catch(() => null)
    if (typeof body?.access_token !== 'string' || typeof body?.refresh_token !== 'string' || typeof body?.expires_in !== 'number')
      throw new Error('Jobber token reply was not in the expected shape')
    return { accessToken: body.access_token, refreshToken: body.refresh_token, accessExpiresAt: now() + body.expires_in * 1000 }
  }

  async function refresh(seen: string | null): Promise<string> {
    if (!(await store.claimRefresh())) {
      // Another caller holds the lease: wait for the token it saves.
      for (let i = 0; i < LEASE_WAIT_TRIES; i++) {
        await sleep(LEASE_WAIT_MS)
        const t = await store.read()
        if (t.accessToken && t.accessToken !== seen && (t.accessExpiresAt ?? 0) - now() > 60_000) return t.accessToken
      }
      throw new Error('Timed out waiting for another Jobber token refresh')
    }
    // Re-read under the lease: someone may have rotated the refresh token since our first read.
    const { refreshToken } = await store.read()
    if (!refreshToken) {
      await store.markNeedsReauth()
      throw new JobberReauthRequired()
    }
    let tokens: NewTokens
    try {
      tokens = await requestTokens({ grant_type: 'refresh_token', refresh_token: refreshToken })
    } catch (e) {
      if (e instanceof JobberReauthRequired) await store.markNeedsReauth()
      // Otherwise the lease lapses on its own after 30 s.
      throw e
    }
    // Rotation: the old refresh token is already dead, so both new tokens are saved before anything else.
    await store.saveTokens(tokens)
    return tokens.accessToken
  }

  return {
    async getAccessToken(opts: { force?: boolean } = {}): Promise<string> {
      const t = await store.read()
      if (!t.refreshToken) throw new JobberReauthRequired()
      if (!opts.force && t.accessToken && (t.accessExpiresAt ?? 0) - now() > 60_000) return t.accessToken
      return refresh(t.accessToken)
    },
    async exchangeCode(code: string, redirectUri: string): Promise<void> {
      await store.saveTokens(await requestTokens({ grant_type: 'authorization_code', code, redirect_uri: redirectUri }))
    },
  }
}

// Errors carry only the Postgres code: a constraint message ("Failing row contains ...") could include token values.
export function supabaseTokenStore(admin: SupabaseClient<Database>): TokenStore {
  const fail = (what: string, code: string) => new Error(`Could not ${what} the Jobber connection (${code})`)
  return {
    async read() {
      const { data, error } = await admin
        .from('jobber_connection')
        .select('access_token, refresh_token, access_expires_at')
        .single()
      if (error) throw fail('read', error.code)
      return {
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        accessExpiresAt: data.access_expires_at ? Date.parse(data.access_expires_at) : null,
      }
    },
    async claimRefresh() {
      // Database clock: see claim_jobber_refresh() in the jobber migration.
      const { data, error } = await admin.rpc('claim_jobber_refresh')
      if (error) throw fail('lease', error.code)
      return data === true
    },
    async saveTokens(t) {
      const { error } = await admin
        .from('jobber_connection')
        .update({
          access_token: t.accessToken,
          refresh_token: t.refreshToken,
          access_expires_at: new Date(t.accessExpiresAt).toISOString(),
          refresh_started_at: null,
          needs_reauth: false,
        })
        .eq('id', true)
      if (error) throw fail('save', error.code)
    },
    async markNeedsReauth() {
      const { error } = await admin
        .from('jobber_connection')
        .update({ needs_reauth: true, refresh_started_at: null })
        .eq('id', true)
      if (error) throw fail('update', error.code)
    },
  }
}
