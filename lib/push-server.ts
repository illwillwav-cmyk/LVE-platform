// Server only: sends the bell's notices to opted-in devices. The caller passes the admin client and the sender.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { noticeSelect, type NoticeRow } from './notifications'
import { pushMessage, pushTargets } from './push'

type Sub = { endpoint: string; p256dh: string; auth: string }
type Send = (sub: Sub, payload: string) => Promise<unknown>

// shortcut: a notice whose transaction commits more than 5 s after its created_at is skipped, and a run killed mid-send
// loses its pushes (the cursor moves first, so a hung endpoint can't repeat a batch every minute); upgrade = a per-notice pushed flag.
const SETTLE_MS = 5000
// A notice this old by the time it is sent is stale on a lock screen; the cursor still moves past it.
const MAX_AGE_MS = 60 * 60 * 1000

export async function runPush(db: SupabaseClient<Database>, send: Send, now: Date): Promise<{ notices: number; sent: number; dropped: number }> {
  const cursor = await db.from('push_cursor').select('last_at').single()
  if (cursor.error) throw cursor.error
  const found = await db.from('notifications').select(noticeSelect)
    .gt('created_at', cursor.data.last_at).lte('created_at', new Date(now.getTime() - SETTLE_MS).toISOString())
    .order('created_at', { ascending: true }).limit(500)
  if (found.error) throw found.error
  const notices = found.data as unknown as NoticeRow[]
  if (!notices.length) return { notices: 0, sent: 0, dropped: 0 }
  const fresh = notices.filter((n) => now.getTime() - new Date(n.created_at).getTime() <= MAX_AGE_MS)
  // Removed (banned) people are not in the audience; each row says what that person's RLS lets them see.
  // shortcut: only roadblock notices are checked against the Trash (push_audience); other notices about a job trashed in
  // the last minute still push, since this admin client sees trashed rows; upgrade = push_audience also returns the batch's trashed job ids.
  const audience = await db.rpc('push_audience', { p_roadblocks: [...new Set(fresh.flatMap((n) => (n.roadblock_id ? [n.roadblock_id] : [])))] })
  if (audience.error) throw audience.error
  const people = new Map(audience.data.map((p) => [p.id, p]))
  const plan = fresh.flatMap((n) => pushTargets(n, audience.data).flatMap((id) => {
    const person = people.get(id)
    const msg = person && pushMessage(n, person)
    return msg ? [{ user_id: id, payload: JSON.stringify(msg) }] : []
  }))
  // before sending (see the shortcut above)
  const upd = await db.from('push_cursor').update({ last_at: notices[notices.length - 1].created_at }).eq('id', true)
  if (upd.error) throw upd.error
  let sent = 0, dropped = 0
  if (plan.length) {
    const subs = await db.from('push_subscriptions').select('user_id, endpoint, p256dh, auth').in('user_id', [...new Set(plan.map((p) => p.user_id))])
    if (subs.error) throw subs.error
    const jobs = plan.flatMap((p) => subs.data.filter((s) => s.user_id === p.user_id).map((s) => ({ s, payload: p.payload })))
    const results = await Promise.allSettled(jobs.map((j) => send(j.s, j.payload)))
    for (const [i, r] of results.entries()) {
      if (r.status === 'fulfilled') { sent++; continue }
      const code = (r.reason as { statusCode?: number })?.statusCode
      if (code === 404 || code === 410) {
        const del = await db.from('push_subscriptions').delete().eq('endpoint', jobs[i].s.endpoint)
        if (del.error) console.error('push: could not delete a dead subscription', del.error.message)
        dropped++
      } else console.error('push: send failed', code ?? '', r.reason)
    }
  }
  return { notices: notices.length, sent, dropped }
}
