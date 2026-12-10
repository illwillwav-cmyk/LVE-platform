// Crew-safe: meeting action items as their owners see them (design 2026-12-10-lve-meeting-reports). RLS shows a tech only
// the items they own; the office and supervisors read all of them. Never imports lib/meetings (office and supervisors).
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'

export type ActionOwner = { position: number; name: string; email: string | null; org: string | null; user_id: string | null }
export type ActionItem = {
  id: string; report_id: string; title: string; due: string | null; due_text: string | null; site: string | null
  priority: 'high' | 'normal' | null; status: 'open' | 'done'; owners: ActionOwner[]
}

export const TEAM_EMAIL = 'ops@acme-lv.test'
const first = (i: ActionItem) => i.owners.find((o) => o.position === 0) ?? i.owners[0]
export const isTeamItem = (i: ActionItem) => first(i)?.email?.toLowerCase() === TEAM_EMAIL
export const isWaitingOn = (i: ActionItem) => !!first(i) && first(i).org !== 'ALV'

// "DAILY OPERATIONS REPORT" → "Daily Operations Report"; a title already in mixed case stays as it is.
export const reportName = (s: string) => (s === s.toUpperCase() ? s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : s)

const byDue = (a: ActionItem, b: ActionItem) =>
  (a.due ?? '9999') < (b.due ?? '9999') ? -1 : (a.due ?? '9999') > (b.due ?? '9999') ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0

// Open items only, soonest due first (overdue lands first that way), undated last. Team items for the office and supervisors.
export function myActionList(rows: ActionItem[], userId: string, today: string, withTeam: boolean): { mine: ActionItem[]; team: ActionItem[] } {
  void today   // overdue is shown per row (dueLabel); the order alone puts it first
  const open = rows.filter((r) => r.status === 'open')
  return {
    mine: open.filter((r) => r.owners.some((o) => o.user_id === userId)).sort(byDue),
    team: withTeam ? open.filter((r) => isTeamItem(r) && !r.owners.some((o) => o.user_id === userId)).sort(byDue) : [],
  }
}

const dayFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' })
// "Overdue", "Today", "Fri, Dec 11", or the report's own words ("After notes") when it gave no date.
export function dueLabel(i: Pick<ActionItem, 'due' | 'due_text'>, today: string): { text: string; overdue: boolean } | null {
  if (!i.due) return i.due_text ? { text: i.due_text, overdue: false } : null
  if (i.due < today) return { text: 'Overdue', overdue: true }
  if (i.due === today) return { text: 'Today', overdue: false }
  return { text: dayFmt.format(new Date(`${i.due}T00:00:00Z`)), overdue: false }
}

export const ACTION_ITEM_COLUMNS = 'id, report_id, title, due, due_text, site, priority, status, owners:meeting_action_owners(position, name, email, org, user_id)'
export const myActionItemsKey = (userId: string) => ['action-items', 'mine', userId] as const

// Mine, plus team items when RLS lets me read them (office and supervisors). Open only; Home never shows done ones.
// Filtered in the database (an inner join on the owners that make it mine or the team's), so other people's items never
// crowd mine out of the limit.
export async function fetchMyActionItems(db: SupabaseClient<Database>, userId: string): Promise<ActionItem[]> {
  const { data, error } = await db.from('meeting_action_items').select(`${ACTION_ITEM_COLUMNS}, match:meeting_action_owners!inner(position)`)
    .eq('status', 'open').or(`user_id.eq.${userId},email.ilike.${TEAM_EMAIL}`, { referencedTable: 'match' })
    .order('due', { nullsFirst: false }).limit(500)
  if (error) throw error
  return (data as unknown as (ActionItem & { match: unknown })[]).map(({ match, ...i }) => { void match; return i })
    .filter((i) => i.owners.some((o) => o.user_id === userId) || isTeamItem(i))
}

export async function setActionItemDone(db: SupabaseClient<Database>, id: string, done: boolean): Promise<void> {
  const { error } = await db.rpc('set_action_item_done', { p_id: id, p_done: done })
  if (error) throw error
}

export async function linkMyActionItems(db: SupabaseClient<Database>): Promise<number> {
  const { data, error } = await db.rpc('link_my_action_items')
  if (error) throw error
  return data
}
