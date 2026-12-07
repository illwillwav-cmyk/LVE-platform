// Server only: what every vault route checks first. The person (asked of the auth server each time, so removing
// someone's access stops them at once), the vault key, the same-origin rule for writes, and the unlock token.
import { createClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { getSessionRole, type Role } from '@/lib/auth'
import { clientIp } from '@/lib/e-signing'
import { createAdminClient } from '@/lib/supabase/admin'
import { fromPg, loginAad, open, readToken, readVaultKeys, seal, signToken, toPg, type VaultKeys } from '@/lib/vault-crypto'
import { deviceNameFrom, VAULT_NOT_READY } from '@/lib/vault'
import { viewingAsRefusal } from '@/lib/view-as'

export const UNLOCK_COOKIE = 'lve_vault_unlock'
export const CHALLENGE_COOKIE = 'lve_vault_challenge'
export const UNLOCK_MS = 10 * 60_000
export const REVEALS_PER_10_MIN = 30
export const PASSWORD_TRIES_PER_10_MIN = 5

const NO_STORE = { 'Cache-Control': 'no-store', Pragma: 'no-cache' }
export const reply = (status: number, body: Record<string, unknown> = {}) => Response.json(body, { status, headers: NO_STORE })

export function siteOrigin(request: Request): string {
  return new URL(process.env.NEXT_PUBLIC_SITE_URL || request.url).origin
}

export type VaultCtx = {
  vk: VaultKeys; userId: string; sessionId: string; role: Role; admin: ReturnType<typeof createAdminClient>
  supabase: NonNullable<Awaited<ReturnType<typeof getSessionRole>>>['supabase']; ip: string; userAgent: string
}

/** The checks every vault route makes, or the refusal to send. write: a route that changes the vault (refused while
 * an office user is viewing as someone: View as is read only, and these writes go through the secret key). */
export async function vaultRequest(request: Request, opts: { office?: boolean; write?: boolean } = {}): Promise<VaultCtx | Response> {
  const vk = readVaultKeys()
  if (!vk) return reply(503, { message: `${VAULT_NOT_READY}.` })
  // Cookies are SameSite=Strict, and a write must also come from LVE's own pages.
  if (request.method !== 'GET' && request.headers.get('origin') !== siteOrigin(request)) return reply(403, { message: 'Refused.' })
  const session = await getSessionRole()
  if (!session || !session.role) return reply(401, { message: 'Sign in again.' })
  if (opts.office && session.role !== 'office') return reply(403, { message: 'Only the office can do that.' })
  const readOnly = opts.write ? await viewingAsRefusal() : null
  if (readOnly) return reply(409, { message: readOnly.message })
  // The unlock is bound to this sign-in: after signing out and in again (or on another browser) it is gone.
  const claims = (await session.supabase.auth.getClaims()).data?.claims
  const sessionId = typeof claims?.session_id === 'string' ? claims.session_id : ''
  if (!sessionId) return reply(401, { message: 'Sign in again.' })
  return {
    vk, userId: session.userId, sessionId, role: session.role, supabase: session.supabase, admin: createAdminClient(),
    ip: clientIp(request.headers), userAgent: (request.headers.get('user-agent') ?? '').slice(0, 500),
  }
}

type Unlock = { u: string; s: string; p: string | null; m: 'passkey' | 'password'; d: string; exp: number }
export type Unlocked = { passkeyId: string | null; method: 'passkey' | 'password'; deviceName: string; until: number }

export async function setUnlock(ctx: VaultCtx, passkeyId: string | null, method: Unlock['m'], deviceName: string): Promise<number> {
  const exp = Date.now() + UNLOCK_MS
  const token = signToken(ctx.vk, 'unlock', { u: ctx.userId, s: ctx.sessionId, p: passkeyId, m: method, d: deviceName, exp })
  ;(await cookies()).set(UNLOCK_COOKIE, token, { httpOnly: true, secure: true, sameSite: 'strict', path: '/api/vault', maxAge: UNLOCK_MS / 1000 })
  return exp
}

/** The unlock this person made in the last 10 minutes on this browser, if its passkey is still theirs. */
export async function readUnlock(ctx: VaultCtx): Promise<Unlocked | null> {
  const t = readToken<Unlock>(ctx.vk, 'unlock', (await cookies()).get(UNLOCK_COOKIE)?.value)
  if (!t || t.u !== ctx.userId || t.s !== ctx.sessionId) return null
  if (t.p) {
    // A device the office removed (lost phone) stops unlocking at once.
    const { data, error } = await ctx.admin.from('webauthn_credentials').select('id').eq('id', t.p).eq('user_id', ctx.userId).maybeSingle()
    if (error || !data) return null
  }
  return { passkeyId: t.p, method: t.m, deviceName: t.d, until: t.exp }
}

/** Clears this browser's unlock (sign-out calls /api/vault/lock). */
export async function clearUnlock() {
  ;(await cookies()).delete({ name: UNLOCK_COOKIE, path: '/api/vault' })
}

export async function setChallenge(ctx: VaultCtx, kind: 'register' | 'unlock', challenge: string) {
  const token = signToken(ctx.vk, 'challenge', { u: ctx.userId, s: ctx.sessionId, k: kind, c: challenge, j: crypto.randomUUID(), exp: Date.now() + 5 * 60_000 })
  ;(await cookies()).set(CHALLENGE_COOKIE, token, { httpOnly: true, secure: true, sameSite: 'strict', path: '/api/vault', maxAge: 300 })
}

/** The challenge this server gave this person for this step. Used once: its id is recorded, so a replayed cookie
 *  is refused even within its 5 minutes. */
export async function takeChallenge(ctx: VaultCtx, kind: 'register' | 'unlock'): Promise<string | null> {
  const jar = await cookies()
  const t = readToken<{ u: string; s: string; k: string; c: string; j: string; exp: number }>(ctx.vk, 'challenge', jar.get(CHALLENGE_COOKIE)?.value)
  jar.delete({ name: CHALLENGE_COOKIE, path: '/api/vault' })
  if (!t || t.u !== ctx.userId || t.s !== ctx.sessionId || t.k !== kind || typeof t.j !== 'string') return null
  await ctx.admin.from('vault_used_tokens').delete().lt('expires_at', new Date().toISOString())
  const { error } = await ctx.admin.from('vault_used_tokens').insert({ jti: t.j, expires_at: new Date(t.exp).toISOString() })
  return error ? null : t.c   // a duplicate id = already used
}

export function webauthnRp(request: Request) {
  const origin = siteOrigin(request)
  return { origin, rpID: new URL(origin).hostname }
}

/** Who may see and use a site's logins: everyone in LVE (default), or the office plus crew on an active job there. */
export async function canUseSite(ctx: VaultCtx, propertyId: string): Promise<boolean> {
  const site = await ctx.admin.from('properties').select('id').eq('id', propertyId).maybeSingle()
  if (site.error || !site.data) return false
  if (ctx.role === 'office') return true
  const settings = await ctx.admin.from('company_settings').select('vault_reveal_scope').limit(1).maybeSingle()
  if (settings.error) return false
  if ((settings.data?.vault_reveal_scope ?? 'everyone') === 'everyone') return true
  // the person's own jobs RLS: a tech sees the jobs they're on, a supervisor active jobs
  const jobs = await ctx.supabase.from('jobs').select('id').eq('property_id', propertyId).eq('status', 'active').limit(1)
  return !jobs.error && (jobs.data?.length ?? 0) > 0
}


export type EventRow = {
  action: string; credential_id?: string | null; property_id?: string | null; about_user_id?: string | null
  passkey_id?: string | null; device_name?: string; method?: 'passkey' | 'password' | null
}

/** Writes the audit row; throws if it can't, so the caller sends no secret without its row. */
export async function logEvent(ctx: VaultCtx, row: EventRow) {
  const { error } = await ctx.admin.from('credential_events').insert({ ...row, user_id: ctx.userId, ip: ctx.ip, user_agent: ctx.userAgent })
  if (error) throw new Error('Could not write the activity log.')
}

/** Counts and writes the audit row under a per-person database lock (vault_gate), so parallel requests can't all
 *  slip under the limit. False = at the limit, nothing written. Called before anything is decrypted. */
export async function gate(ctx: VaultCtx, action: string, counted: string[], limit: number, row: Omit<EventRow, 'action'> = {}): Promise<boolean> {
  const { data, error } = await ctx.admin.rpc('vault_gate', {
    p_user: ctx.userId, p_action: action, p_count_actions: counted, p_limit: limit,
    p_credential: (row.credential_id ?? null) as string, p_property: (row.property_id ?? null) as string,
    p_passkey: (row.passkey_id ?? null) as string, p_device_name: row.device_name ?? '', p_method: (row.method ?? null) as string,
    p_ip: ctx.ip, p_user_agent: ctx.userAgent,
  })
  if (error) throw new Error('Could not write the activity log.')
  return data === true
}

/** Whether this person may use the password instead of Face ID / fingerprint: only with no device set up, unless the
 *  office allows it in Settings → Vault. */
export async function passwordAllowed(ctx: VaultCtx): Promise<boolean> {
  const [keys, settings] = await Promise.all([
    ctx.admin.from('webauthn_credentials').select('id', { count: 'exact', head: true }).eq('user_id', ctx.userId),
    ctx.admin.from('company_settings').select('vault_allow_password').limit(1).maybeSingle(),
  ])
  if (keys.error || settings.error) throw new Error('Could not read the vault settings.')
  return (keys.count ?? 0) === 0 || settings.data?.vault_allow_password === true
}

/** For an event row made while unlocked. */
export const unlockFields = (u: Unlocked) => ({ passkey_id: u.passkeyId, device_name: u.deviceName, method: u.method })

/** Never the error's own text: it could name a value. */
export function failed(where: string, e: unknown) {
  console.error(`vault ${where} failed:`, e instanceof Error ? e.name : 'error')
  return reply(500, { message: 'Something went wrong. Nothing was shown or saved. Try again.' })
}

export const isUuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)

/** The ciphertext arguments vault_save_login and vault_move_note take, made here with the current key. */
export function sealLogin(ctx: VaultCtx, id: string, secret: string, notes: string) {
  const s = seal(ctx.vk, secret, loginAad(id, 'secret'))
  const n = notes.trim() ? seal(ctx.vk, notes, loginAad(id, 'notes')) : null
  return {
    p_secret: toPg(s.ciphertext), p_secret_nonce: toPg(s.nonce),
    // null = no notes (the generated types call every function argument a string)
    p_notes: (n ? toPg(n.ciphertext) : null) as string, p_notes_nonce: (n ? toPg(n.nonce) : null) as string, p_key_id: s.keyId,
  }
}

/** A stored login's password and notes. */
export function openLogin(ctx: VaultCtx, row: { id: string; secret_ciphertext: string; secret_nonce: string; notes_ciphertext: string | null; notes_nonce: string | null; key_id: string }) {
  const secret = open(ctx.vk, { ciphertext: fromPg(row.secret_ciphertext), nonce: fromPg(row.secret_nonce), keyId: row.key_id }, loginAad(row.id, 'secret'))
  const notes = row.notes_ciphertext && row.notes_nonce
    ? open(ctx.vk, { ciphertext: fromPg(row.notes_ciphertext), nonce: fromPg(row.notes_nonce), keyId: row.key_id }, loginAad(row.id, 'notes'))
    : ''
  return { secret, notes }
}

/** Re-checks the person's LVE password with Supabase auth, without touching their session. Every attempt is written
 *  (under the same lock) before Supabase is asked, and 5 attempts in 10 minutes stop further checks. Wrong ones are also
 *  logged as such; the caller logs the success. */
export async function checkPassword(ctx: VaultCtx, password: unknown): Promise<'ok' | 'wrong' | 'limit'> {
  if (typeof password !== 'string' || !password || password.length > 200) return 'wrong'
  const device = deviceNameFrom(ctx.userAgent)
  if (!(await gate(ctx, 'password_attempt', ['password_attempt'], PASSWORD_TRIES_PER_10_MIN, { device_name: device, method: 'password' }))) return 'limit'
  const { data: user } = await ctx.admin.auth.admin.getUserById(ctx.userId)
  const email = user?.user?.email
  if (!email) return 'wrong'
  const probe = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data, error } = await probe.auth.signInWithPassword({ email, password })
  if (error || !data.session) {
    await logEvent(ctx, { action: 'password_failed', device_name: device, method: 'password' })
    return 'wrong'
  }
  await ctx.admin.auth.admin.signOut(data.session.access_token, 'local') // that check's own session only
  return 'ok'
}
