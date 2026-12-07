import { failed, isUuid, logEvent, reply, vaultRequest } from '@/lib/vault-server'

export const runtime = 'nodejs'

// Office only, no secret involved:
//   {action:'mark_changed', credentialId, userId} → this login was changed after that person left;
//   {action:'remove_devices', userId} → remove every Face ID / fingerprint device of that person (lost phone).
export async function POST(request: Request) {
  const ctx = await vaultRequest(request, { office: true, write: true })
  if (ctx instanceof Response) return ctx
  const body = (await request.json().catch(() => null)) as { action?: string; credentialId?: unknown; userId?: unknown } | null
  if (!body || !isUuid(body.userId)) return reply(400, { message: 'Who?' })
  try {
    if (body.action === 'mark_changed' && isUuid(body.credentialId)) {
      const { data, error } = await ctx.admin.from('site_credentials').select('property_id').eq('id', body.credentialId).maybeSingle()
      if (error) return failed('mark changed', error)
      if (!data) return reply(404, { message: 'That login is gone.' })
      await logEvent(ctx, { action: 'mark_changed', credential_id: body.credentialId, property_id: data.property_id, about_user_id: body.userId })
      return reply(200, {})
    }
    if (body.action === 'remove_devices') {
      const { data, error } = await ctx.admin.from('webauthn_credentials').delete().eq('user_id', body.userId).select('device_name')
      if (error) return failed('remove devices', error)
      for (const d of data) await logEvent(ctx, { action: 'device_removed', about_user_id: body.userId, device_name: d.device_name })
      return reply(200, { removed: data.length })
    }
  } catch (e) {
    return failed('office', e)
  }
  return reply(400, { message: 'Couldn’t read that.' })
}
