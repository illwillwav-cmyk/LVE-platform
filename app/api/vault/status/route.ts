import { passwordAllowed, reply, readUnlock, vaultRequest } from '@/lib/vault-server'
import { readVaultKeys } from '@/lib/vault-crypto'
import type { VaultStatus } from '@/lib/vault'

export const runtime = 'nodejs'

// Whether the vault is set up, whether this browser is unlocked (and until when), and how many passkeys the person has.
export async function GET(request: Request) {
  if (!readVaultKeys()) return reply(200, { ready: false, unlockedUntil: null, passkeys: 0, passwordOk: false } satisfies VaultStatus)
  const ctx = await vaultRequest(request)
  if (ctx instanceof Response) return ctx
  const [unlock, keys, passwordOk] = await Promise.all([
    readUnlock(ctx),
    ctx.admin.from('webauthn_credentials').select('id', { count: 'exact', head: true }).eq('user_id', ctx.userId),
    passwordAllowed(ctx).catch(() => false),
  ])
  return reply(200, { ready: true, unlockedUntil: unlock?.until ?? null, passkeys: keys.count ?? 0, passwordOk } satisfies VaultStatus)
}
