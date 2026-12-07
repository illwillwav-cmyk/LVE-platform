import { readLoginFields, type VaultLogin } from '@/lib/vault'
import {
  canUseSite, failed, isUuid, logEvent, openLogin, readUnlock, reply, sealLogin, unlockFields, vaultRequest,
} from '@/lib/vault-server'

export const runtime = 'nodejs'

// A site's logins as the list shows them: never the password or the notes. The list itself names portals, cloud
// accounts and usernames, so it also needs the check and is logged.
export async function GET(request: Request) {
  const ctx = await vaultRequest(request)
  if (ctx instanceof Response) return ctx
  const unlock = await readUnlock(ctx)
  if (!unlock) return reply(401, { locked: true, message: 'Check it’s you first.' })
  const site = new URL(request.url).searchParams.get('site')
  if (!isUuid(site) || !(await canUseSite(ctx, site))) return reply(403, { message: 'You can’t see this site’s logins.' })
  try {
    await logEvent(ctx, { action: 'list_logins', property_id: site, ...unlockFields(unlock) })
  } catch (e) {
    return failed('list', e)
  }
  const { data, error } = await ctx.admin.from('site_credentials')
    .select('id, property_id, device_id, kind, name, username, url, notes_nonce, updated_at, device:devices(label, location), updater:profiles!site_credentials_updated_by_fkey(full_name)')
    .eq('property_id', site).is('deleted_at', null).order('name').order('id')
  if (error) return failed('list', error)
  const logins: VaultLogin[] = data.map((r) => ({
    id: r.id, propertyId: r.property_id, deviceId: r.device_id,
    deviceLabel: r.device ? r.device.label || r.device.location : '', kind: r.kind as VaultLogin['kind'], name: r.name,
    username: r.username, url: r.url, hasNotes: !!r.notes_nonce, updatedBy: r.updater?.full_name ?? '', updatedAt: r.updated_at,
  }))
  return reply(200, { logins })
}

// Add or change a login (body.id present = change). Needs this browser unlocked in the last 10 minutes.
export async function POST(request: Request) {
  const ctx = await vaultRequest(request, { write: true })
  if (ctx instanceof Response) return ctx
  const unlock = await readUnlock(ctx)
  if (!unlock) return reply(401, { locked: true, message: 'Check it’s you first.' })
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return reply(400, { message: 'Couldn’t read the form.' })
  const f = readLoginFields(body)
  if (typeof f === 'string') return reply(400, { message: f })
  const propertyId = body.propertyId
  const deviceId = body.deviceId ? body.deviceId : null
  if (!isUuid(propertyId) || (deviceId !== null && !isUuid(deviceId)) || (body.id !== undefined && !isUuid(body.id))) {
    return reply(400, { message: 'Couldn’t read the form.' })
  }
  if (!(await canUseSite(ctx, propertyId))) return reply(403, { message: 'You can’t add logins at this site.' })
  const id = (body.id as string | undefined) ?? crypto.randomUUID()
  try {
    // Changed the password, or only other fields? Only a new password counts as "changed" for a leaver's logins.
    let secretChanged = true
    if (body.id) {
      const old = await ctx.admin.from('site_credentials')
        .select('id, secret_ciphertext, secret_nonce, notes_ciphertext, notes_nonce, key_id').eq('id', id).maybeSingle()
      if (old.error) return failed('save', old.error)
      if (old.data) secretChanged = openLogin(ctx, old.data).secret !== f.secret
    }
    const { error } = await ctx.admin.rpc('vault_save_login', {
      p_id: id, p_actor: ctx.userId, p_property: propertyId, p_device: deviceId as string, p_kind: f.kind, p_name: f.name,
      p_username: f.username, p_url: f.url, ...sealLogin(ctx, id, f.secret, f.notes),
      p_passkey: unlock.passkeyId as string, p_method: unlock.method, p_device_name: unlock.deviceName, p_ip: ctx.ip, p_user_agent: ctx.userAgent,
      p_secret_changed: secretChanged,
    })
    if (error?.code === '23503') return reply(400, { message: 'That device is not at this site.' })
    if (error?.code === 'P0002') return reply(409, { message: 'This login was deleted.' })
    if (error?.code === '22023') return reply(409, { message: 'This login belongs to another site.' })
    if (error) return failed('save', error)
  } catch (e) {
    return failed('save', e)
  }
  return reply(200, { id })
}

// Delete a login (office). It is hidden at once; its encrypted values stay for the activity log.
export async function DELETE(request: Request) {
  const ctx = await vaultRequest(request, { office: true, write: true })
  if (ctx instanceof Response) return ctx
  const unlock = await readUnlock(ctx)
  if (!unlock) return reply(401, { locked: true, message: 'Check it’s you first.' })
  const id = new URL(request.url).searchParams.get('id')
  if (!isUuid(id)) return reply(400, { message: 'Which login?' })
  const { data, error } = await ctx.admin.from('site_credentials').update({ deleted_at: new Date().toISOString() })
    .eq('id', id).is('deleted_at', null).select('property_id').maybeSingle()
  if (error) return failed('delete', error)
  if (!data) return reply(404, { message: 'That login is already gone.' })
  try {
    await logEvent(ctx, { action: 'delete', credential_id: id, property_id: data.property_id, ...unlockFields(unlock) })
  } catch (e) {
    return failed('delete', e)
  }
  return reply(200, {})
}
