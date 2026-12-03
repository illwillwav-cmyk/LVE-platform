import { generateAuthenticationOptions, verifyAuthenticationResponse, type AuthenticationResponseJSON } from '@simplewebauthn/server'
import { deviceNameFrom } from '@/lib/vault'
import { fromPg } from '@/lib/vault-crypto'
import {
  checkPassword, failed, logEvent, passwordAllowed, reply, setChallenge, setUnlock, takeChallenge, vaultRequest, webauthnRp,
} from '@/lib/vault-server'

export const runtime = 'nodejs'

// Unlocks reveals and saves on this browser for 10 minutes:
//   {step:'options'} → a challenge for the person's passkeys (Face ID, fingerprint, Windows Hello);
//   {step:'verify', response} → checks it with user verification required;
//   {step:'password', password} → the fallback for someone with no Face ID / fingerprint set up (or anyone, if the
//     office allows it in Settings → Vault), logged as a password check.
export async function POST(request: Request) {
  const ctx = await vaultRequest(request)
  if (ctx instanceof Response) return ctx
  const body = (await request.json().catch(() => null)) as { step?: string; response?: AuthenticationResponseJSON; password?: unknown } | null
  const { origin, rpID } = webauthnRp(request)
  try {
    if (body?.step === 'options') {
      const { data: keys, error } = await ctx.admin.from('webauthn_credentials').select('credential_id, transports').eq('user_id', ctx.userId)
      if (error) return failed('unlock options', error)
      if (!keys.length) return reply(409, { noPasskey: true, message: 'Set up Face ID / fingerprint on this device first.' })
      const options = await generateAuthenticationOptions({
        rpID, userVerification: 'required', allowCredentials: keys.map((k) => ({ id: k.credential_id, transports: k.transports })),
      })
      await setChallenge(ctx, 'unlock', options.challenge)
      return reply(200, { options })
    }
    if (body?.step === 'verify' && body.response && typeof body.response.id === 'string') {
      const challenge = await takeChallenge(ctx, 'unlock')
      if (!challenge) return reply(400, { message: 'That took too long. Try again.' })
      const { data: key, error } = await ctx.admin.from('webauthn_credentials')
        .select('id, credential_id, public_key, counter, transports, device_name')
        .eq('credential_id', body.response.id).eq('user_id', ctx.userId).maybeSingle()
      if (error) return failed('unlock', error)
      if (!key) return reply(401, { message: 'This device isn’t set up for you. Set up Face ID / fingerprint again.' })
      const result = await verifyAuthenticationResponse({
        response: body.response, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
        credential: { id: key.credential_id, publicKey: fromPg(key.public_key), counter: Number(key.counter), transports: key.transports },
      }).catch(() => null)
      if (!result?.verified || !result.authenticationInfo.userVerified) return reply(401, { message: 'That check didn’t pass. Try again.' })
      // Only if nobody used this passkey in between (a cloned authenticator or a replay loses the race and is refused).
      const moved = await ctx.admin.from('webauthn_credentials')
        .update({ counter: result.authenticationInfo.newCounter, last_used_at: new Date().toISOString() })
        .eq('id', key.id).eq('counter', key.counter).select('id')
      if (moved.error || moved.data.length !== 1) return reply(401, { message: 'That check didn’t pass. Try again.' })
      await logEvent(ctx, { action: 'unlock', passkey_id: key.id, device_name: key.device_name, method: 'passkey' })
      return reply(200, { unlockedUntil: await setUnlock(ctx, key.id, 'passkey', key.device_name) })
    }
    if (body?.step === 'password') {
      if (!(await passwordAllowed(ctx))) {
        return reply(403, { message: 'You have Face ID / fingerprint set up. Use it, or ask the office to allow the LVE password.' })
      }
      const check = await checkPassword(ctx, body.password)
      if (check === 'limit') return reply(429, { message: 'Too many wrong passwords. Wait 10 minutes and try again.' })
      if (check === 'wrong') return reply(401, { message: 'That password is wrong.' })
      const device = deviceNameFrom(ctx.userAgent)
      await logEvent(ctx, { action: 'password_check', device_name: device, method: 'password' })
      return reply(200, { unlockedUntil: await setUnlock(ctx, null, 'password', device) })
    }
  } catch (e) {
    return failed('unlock', e)
  }
  return reply(400, { message: 'Couldn’t read that.' })
}
