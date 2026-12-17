// Crew-safe: who a notice is pushed to, and the line each recipient sees. Never imports a money module.
import { gone, noticeLine, type Area, type Notification, type NoticeRow } from './notifications'

type Role = 'office' | 'supervisor' | 'tech'

export const areaOf = (role: Role): Area => (role === 'office' ? 'office' : role === 'supervisor' ? 'field' : 'tech')

export function pushTargets(
  n: Pick<Notification, 'recipient_id' | 'to_leads' | 'actor_id' | 'created_at'>,
  people: { id: string; role: string; created_at: string }[],
): string[] {
  if (n.recipient_id) return n.recipient_id === n.actor_id ? [] : [n.recipient_id]
  if (!n.to_leads) return []
  return people.filter((p) => (p.role === 'office' || p.role === 'supervisor') && p.created_at <= n.created_at && p.id !== n.actor_id).map((p) => p.id)
}

// What push_audience says this person's RLS lets them see: the bids gate, and which of the batch's roadblocks.
export type PushPerson = { role: string; sees_bids: boolean; roadblocks: string[] }

// The server reads with the admin client (no RLS), so strip here what RLS would hide from this person.
export function pushMessage(n: NoticeRow, p: PushPerson): { title: 'LVE'; body: string; url: string } | null {
  const role = p.role as Role
  const seen: NoticeRow = { ...n }
  if (role !== 'office' || !p.sees_bids) { seen.signature = null; seen.followUp = null }
  if (role !== 'office') seen.rfi = null
  if (role === 'tech' && seen.actionItem) seen.actionItem = { ...seen.actionItem, report: null }
  if (n.kind === 'roadblock_raised' && !(n.roadblock_id && p.roadblocks.includes(n.roadblock_id))) seen.roadblock = null
  const line = noticeLine(seen, areaOf(role))
  if (line === gone) return null
  return { title: 'LVE', body: line.text.length > 200 ? `${line.text.slice(0, 199)}…` : line.text, url: line.href ?? '/' }
}
