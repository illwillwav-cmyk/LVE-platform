import { fetchAll } from '@/lib/paging'
import { guessLogin, readLoginFields, removeLines, secretLines, type FlaggedNote } from '@/lib/vault'
import { lineMac, noteAad, noteMac, seal, toPg } from '@/lib/vault-crypto'
import {
  failed, isUuid, logEvent, readUnlock, reply, sealLogin, unlockFields, vaultRequest, type VaultCtx,
} from '@/lib/vault-server'

export const runtime = 'nodejs'

type Note = { id: string; property_id: string | null; customer_id?: string; body: string; author_name: string; created_at: string; job_number?: number | null }

const siteLabel = (p: { name: string; street1: string; city: string }) => p.name || [p.street1, p.city].filter(Boolean).join(', ') || 'No address'

async function readNote(ctx: VaultCtx, kind: string, id: string) {
  const r = kind === 'site'
    ? await ctx.admin.from('site_notes').select('id, property_id, body').eq('id', id).maybeSingle()
    : await ctx.admin.from('jobber_notes').select('id, property_id, customer_id, body').eq('id', id).maybeSingle()
  if (r.error) throw r.error
  return r.data as (Pick<Note, 'id' | 'property_id' | 'body'> & { customer_id?: string }) | null
}

// Office → Vault → Review notes: site and Jobber notes that look like they hold a password, code or login, except
// those the office already decided on (matched by a keyed hash of the note as it stood after the decision).
export async function GET(request: Request) {
  const ctx = await vaultRequest(request, { office: true })
  if (ctx instanceof Response) return ctx
  // The list shows the notes' passwords as they stand, so it needs the check and is logged.
  const unlock = await readUnlock(ctx)
  if (!unlock) return reply(401, { locked: true, message: 'Check it’s you first.' })
  try {
    await logEvent(ctx, { action: 'review_notes', ...unlockFields(unlock) })
    const [site, jobber, reviews, props] = await Promise.all([
      fetchAll<Note>((a, b) => ctx.admin.from('site_notes').select('id, property_id, body, author_name, created_at').order('id').range(a, b)),
      fetchAll<Note>((a, b) => ctx.admin.from('jobber_notes').select('id, property_id, customer_id, body, author_name, created_at, job_number').order('id').range(a, b)),
      fetchAll<{ note_id: string; body_mac: string }>((a, b) => ctx.admin.from('vault_note_reviews').select('note_id, body_mac').order('id').range(a, b)),
      fetchAll<{ id: string; customer_id: string; name: string; street1: string; city: string }>((a, b) =>
        ctx.admin.from('properties').select('id, customer_id, name, street1, city').order('id').range(a, b)),
    ])
    const decided = new Set(reviews.map((r) => `${r.note_id}:${r.body_mac}`))
    const byId = new Map(props.map((p) => [p.id, p]))
    const flagged: FlaggedNote[] = []
    for (const [kind, notes] of [['site', site], ['jobber', jobber]] as const) {
      for (const n of notes) {
        const lines = secretLines(n.body)
        if (!lines.length || decided.has(`${n.id}:${noteMac(ctx.vk, n.body)}`)) continue
        const p = n.property_id ? byId.get(n.property_id) : undefined
        const sites = p ? [{ id: p.id, label: siteLabel(p) }]
          : props.filter((x) => x.customer_id === n.customer_id).map((x) => ({ id: x.id, label: siteLabel(x) }))
        const lineText = n.body.split('\n')
        flagged.push({
          kind, id: n.id, propertyId: n.property_id, site: p ? siteLabel(p) : 'Customer note', sites, author: n.author_name,
          createdAt: n.created_at, jobNumber: n.job_number ?? null, body: n.body, lines, guess: guessLogin(lines.map((i) => lineText[i])),
        })
      }
    }
    flagged.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    return reply(200, { notes: flagged })
  } catch (e) {
    return failed('notes', e)
  }
}

// {action:'dismiss', noteKind, id} → Not a password.  {action:'move', noteKind, id, lines, propertyId, login fields} → Move to vault.
export async function POST(request: Request) {
  const ctx = await vaultRequest(request, { office: true, write: true })
  if (ctx instanceof Response) return ctx
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const kind = body?.noteKind
  if (!body || (kind !== 'site' && kind !== 'jobber') || !isUuid(body.id)) return reply(400, { message: 'Which note?' })
  try {
    const note = await readNote(ctx, kind, body.id)
    if (!note) return reply(404, { message: 'That note is gone.' })
    if (body.action === 'dismiss') {
      const { error } = await ctx.admin.from('vault_note_reviews').insert({
        note_kind: kind, note_id: note.id, status: 'dismissed', body_mac: noteMac(ctx.vk, note.body), reviewed_by: ctx.userId,
      })
      if (error) return failed('dismiss', error)
      await logEvent(ctx, { action: 'dismiss_note', property_id: note.property_id })
      return reply(200, {})
    }
    if (body.action !== 'move') return reply(400, { message: 'Couldn’t read that.' })
    // Moving saves a login, so it needs the same check as any save.
    const unlock = await readUnlock(ctx)
    if (!unlock) return reply(401, { locked: true, message: 'Check it’s you first.' })
    const f = readLoginFields(body)
    if (typeof f === 'string') return reply(400, { message: f })
    const bodyLines = note.body.split('\n')
    const count = bodyLines.length
    const lines = Array.isArray(body.lines) ? [...new Set(body.lines)].filter((i): i is number => Number.isInteger(i) && i >= 0 && i < count) : []
    if (!lines.length) return reply(400, { message: 'Tick the lines to move.' })
    const propertyId = note.property_id ?? body.propertyId
    if (!isUuid(propertyId)) return reply(400, { message: 'Pick the site this login is for.' })
    if (!note.property_id) {
      const p = await ctx.admin.from('properties').select('customer_id').eq('id', propertyId).maybeSingle()
      if (p.error || p.data?.customer_id !== note.customer_id) return reply(400, { message: 'Pick one of this customer’s sites.' })
    }
    const newBody = removeLines(note.body, lines)
    const original = seal(ctx.vk, note.body, noteAad(kind, note.id))
    const id = crypto.randomUUID()
    const { error } = await ctx.admin.rpc('vault_move_note', {
      p_note_kind: kind, p_note_id: note.id, p_old_body: note.body, p_new_body: newBody, p_body_mac: noteMac(ctx.vk, newBody),
      p_original: toPg(original.ciphertext), p_original_nonce: toPg(original.nonce), p_original_key_id: original.keyId,
      p_id: id, p_actor: ctx.userId, p_property: propertyId, p_kind: f.kind, p_name: f.name, p_username: f.username, p_url: f.url,
      ...sealLogin(ctx, id, f.secret, f.notes),
      p_passkey: unlock.passkeyId as string, p_method: unlock.method, p_device_name: unlock.deviceName, p_ip: ctx.ip, p_user_agent: ctx.userAgent,
      // a Jobber import brings the old text back: remember the moved lines so the import takes them out again
      p_line_macs: kind === 'jobber' ? lines.filter((i) => bodyLines[i].trim()).map((i) => lineMac(ctx.vk, bodyLines[i])) : [],
    })
    if (error?.code === '40001') return reply(409, { message: 'Someone changed this note. Reload and try again.' })
    if (error) return failed('move', error)
    return reply(200, { id, jobber: kind === 'jobber' })
  } catch (e) {
    return failed('notes', e)
  }
}
