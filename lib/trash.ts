// Office only: the Trash (20261209120000_trash.sql). Deleting hides a record and what belongs to it everywhere;
// Settings → Trash restores it. The database refuses a parent that still has live work, in a sentence we show as is.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'

export type TrashKind = 'estimate' | 'job' | 'customer' | 'site' | 'walk' | 'meeting_report' | 'purchase_order'
export type TrashRow = Database['public']['Functions']['trash_list']['Returns'][number]

export const TRASH_KINDS: Record<TrashKind, { noun: string; list: string; goesWith: string }> = {
  estimate: { noun: 'Estimate', list: '/estimates', goesWith: 'Its versions, drawings and proposals go with it. Delete its job first (for a project, its phases and their jobs). An approved change order stays while its job does.' },
  job: { noun: 'Job', list: '/jobs', goesWith: 'Its tasks, time, materials, POs and files go with it. Delete its warranty service calls first.' },
  customer: { noun: 'Customer', list: '/customers', goesWith: '' },
  site: { noun: 'Site', list: '/sites', goesWith: '' },
  walk: { noun: 'Job walk', list: '/walks', goesWith: 'Its photos and notes go with it.' },
  meeting_report: { noun: 'Meeting report', list: '/meetings', goesWith: 'Its action items go with it.' },
  purchase_order: { noun: 'PO', list: '/purchasing', goesWith: 'Its lines go with it.' },
}

export const trashKey = ['trash'] as const

export async function trashRecord(db: SupabaseClient<Database>, kind: TrashKind, id: string) {
  const { error } = await db.rpc('trash_record', { p_kind: kind, p_id: id })
  if (error) throw new Error(error.message)
}

export async function restoreRecord(db: SupabaseClient<Database>, kind: TrashKind, id: string) {
  const { error } = await db.rpc('restore_record', { p_kind: kind, p_id: id })
  if (error) throw new Error(error.message)
}

export async function fetchTrash(db: SupabaseClient<Database>): Promise<TrashRow[]> {
  const { data, error } = await db.rpc('trash_list')
  if (error) throw new Error(error.message)
  return data ?? []
}

export const confirmText = (kind: TrashKind, name: string, inJobber: boolean) =>
  [`Delete “${name}”?`, TRASH_KINDS[kind].goesWith, 'You can restore it from Settings → Trash.',
    inJobber ? 'It stays in Jobber; delete it there yourself if you want it gone.' : ''].filter(Boolean).join(' ')

// POs have no page of their own; they open from Purchasing.
export const recordHref = (kind: TrashKind, id: string) =>
  kind === 'purchase_order' ? '/purchasing' : `${TRASH_KINDS[kind].list}/${id}`
