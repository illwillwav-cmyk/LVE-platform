import {
  canUseSite, failed, gate, isUuid, openLogin, readUnlock, reply, REVEALS_PER_10_MIN, unlockFields, vaultRequest,
} from '@/lib/vault-server'

export const runtime = 'nodejs'

// One login's password and notes, to show for 30 seconds or to copy. Checks the person (a removed person is refused
// by the auth server), this browser's unlock and the site rule, then counts and writes the audit row in one locked
// step (vault_gate) before anything is decrypted: over the limit or no row, no secret. The answer is never stored.
export async function POST(request: Request) {
  const ctx = await vaultRequest(request)
  if (ctx instanceof Response) return ctx
  const unlock = await readUnlock(ctx)
  if (!unlock) return reply(401, { locked: true, message: 'Check it’s you first.' })
  const body = (await request.json().catch(() => null)) as { id?: unknown; action?: unknown } | null
  const action = body?.action === 'copy' ? 'copy' : 'reveal'
  if (!isUuid(body?.id)) return reply(400, { message: 'Which login?' })
  try {
    const { data: row, error } = await ctx.admin.from('site_credentials')
      .select('id, property_id, secret_ciphertext, secret_nonce, notes_ciphertext, notes_nonce, key_id')
      .eq('id', body.id).is('deleted_at', null).maybeSingle()
    if (error) return failed('reveal', error)
    if (!row || !(await canUseSite(ctx, row.property_id))) return reply(404, { message: 'That login is gone or not yours to see.' })
    if (!(await gate(ctx, action, ['reveal', 'copy'], REVEALS_PER_10_MIN, { credential_id: row.id, property_id: row.property_id, ...unlockFields(unlock) }))) {
      return reply(429, { message: 'Too many reveals in 10 minutes. Wait a few minutes and try again.' })
    }
    return reply(200, openLogin(ctx, row))
  } catch (e) {
    return failed('reveal', e)
  }
}
