import { generateRegistrationOptions, verifyRegistrationResponse, type RegistrationResponseJSON } from '@simplewebauthn/server'
import { ADD_DEVICE_REFUSED, deviceCode, deviceNameFrom } from '@/lib/vault'
import { toPg } from '@/lib/vault-crypto'
import {
  checkPassword, failed, logEvent, passwordAllowed, readUnlock, reply, setChallenge, setUnlock, takeChallenge, vaultRequest, webauthnRp,
  type VaultCtx,
} from '@/lib/vault-server'

// Someone who already has a device adds another only while unlocked with one of those devices (or when the office
// allows the LVE password): otherwise a phished password plus the attacker's own phone would be enough.
async function mayAddDevice(ctx: VaultCtx): Promise<boolean> {
  if (await passwordAllowed(ctx)) return true   // also true for someone with no device yet
  const unlock = await readUnlock(ctx)
  return unlock?.method === 'passkey' && !!unlock.passkeyId
}

export const runtime = 'nodejs'

// "Set up Face ID / fingerprint for LVE": registers a passkey on this device.
//   {step:'options', password} → the person's LVE password first (a stolen session alone can't add a device) and, if
//     they already have a device, a current unlock made with it; then a registration challenge for a platform
//     authenticator with user verification required;
//   {step:'verify', response} → checks the same rule again, stores the passkey, tells the office (the bell) and
//     unlocks this browser for 10 minutes.
export async function POST(request: Request) {
  const ctx = await vaultRequest(request, { write: true })
  if (ctx instanceof Response) return ctx
  const body = (await request.json().catch(() => null)) as { step?: string; password?: unknown; response?: RegistrationResponseJSON } | null
  const { origin, rpID } = webauthnRp(request)
  try {
    if (body?.step === 'options') {
      if (!(await mayAddDevice(ctx))) return reply(403, { message: ADD_DEVICE_REFUSED })
      const check = await checkPassword(ctx, body.password)
      if (check === 'limit') return reply(429, { message: 'Too many wrong passwords. Wait 10 minutes and try again.' })
      if (check === 'wrong') return reply(401, { message: 'That password is wrong.' })
      const [{ data: user }, { data: profile }, { data: keys }] = await Promise.all([
        ctx.admin.auth.admin.getUserById(ctx.userId),
        ctx.admin.from('profiles').select('full_name').eq('id', ctx.userId).maybeSingle(),
        ctx.admin.from('webauthn_credentials').select('credential_id, transports').eq('user_id', ctx.userId),
      ])
      const options = await generateRegistrationOptions({
        rpName: 'LVE', rpID, userName: user?.user?.email ?? ctx.userId, userDisplayName: profile?.full_name ?? '',
        userID: new TextEncoder().encode(ctx.userId), attestationType: 'none',
        excludeCredentials: (keys ?? []).map((k) => ({ id: k.credential_id, transports: k.transports })),
        authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' },
      })
      await setChallenge(ctx, 'register', options.challenge)
      return reply(200, { options })
    }
    if (body?.step === 'verify' && body.response) {
      if (!(await mayAddDevice(ctx))) return reply(403, { message: ADD_DEVICE_REFUSED })
      const challenge = await takeChallenge(ctx, 'register')
      if (!challenge) return reply(400, { message: 'That took too long. Start again.' })
      const result = await verifyRegistrationResponse({
        response: body.response, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
      }).catch(() => null)
      if (!result?.verified || !result.registrationInfo.userVerified) return reply(401, { message: 'That check didn’t pass. Try again.' })
      const c = result.registrationInfo.credential
      const device = deviceNameFrom(ctx.userAgent)
      const { data: key, error } = await ctx.admin.from('webauthn_credentials').insert({
        user_id: ctx.userId, credential_id: c.id, public_key: toPg(Buffer.from(c.publicKey)), counter: c.counter,
        transports: c.transports ?? [], device_name: device,
      }).select('id').single()
      if (error?.code === '23505') return reply(409, { message: 'This device is already set up.' })
      if (error) return failed('register', error)
      await logEvent(ctx, { action: 'device_added', passkey_id: key.id, device_name: device, method: 'passkey' })
      const told = await ctx.admin.rpc('vault_notify_device_added', { p_user: ctx.userId, p_detail: deviceCode(device) })
      if (told.error) console.error('vault device notice failed:', told.error.code)   // the device is added and logged either way
      return reply(200, { unlockedUntil: await setUnlock(ctx, key.id, 'passkey', device) })
    }
  } catch (e) {
    return failed('register', e)
  }
  return reply(400, { message: 'Couldn’t read that.' })
}
