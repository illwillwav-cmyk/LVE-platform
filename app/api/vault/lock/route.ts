import { clearUnlock, reply } from '@/lib/vault-server'

export const runtime = 'nodejs'

// Signing out locks the vault on this browser at once (the unlock is also tied to the sign-in, so it would not work
// for the next person anyway). Clearing a cookie needs no check.
export async function POST() {
  await clearUnlock()
  return reply(200, {})
}
