import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import type { Database } from '@/lib/database.types'
import { confirmText, recordHref, restoreRecord, trashRecord } from '@/lib/trash'

const db = (error: { message: string } | null, calls: unknown[][] = []) =>
  ({ rpc: async (...a: unknown[]) => { calls.push(a); return { data: null, error } } }) as unknown as SupabaseClient<Database>

describe('trashRecord and restoreRecord', () => {
  it('call the functions with the kind and id', async () => {
    const calls: unknown[][] = []
    await trashRecord(db(null, calls), 'job', 'j1')
    await restoreRecord(db(null, calls), 'site', 's1')
    expect(calls).toEqual([['trash_record', { p_kind: 'job', p_id: 'j1' }], ['restore_record', { p_kind: 'site', p_id: 's1' }]])
  })
  it('throw the database’s own sentence, which says what to delete first', async () => {
    await expect(trashRecord(db({ message: 'Cust still has 1 job. Delete those first.' }), 'customer', 'c1'))
      .rejects.toThrow('Cust still has 1 job. Delete those first.')
  })
})

describe('confirmText', () => {
  it('names the record, what goes with it, and where to get it back', () =>
    expect(confirmText('job', 'J-1003 · Gate', false)).toBe(
      'Delete “J-1003 · Gate”? Its tasks, time, materials, POs and files go with it. Delete its warranty service calls first. You can restore it from Settings → Trash.'))
  it('says which estimates the database keeps', () =>
    expect(confirmText('estimate', 'E-1006', false)).toBe(
      'Delete “E-1006”? Its versions, drawings and proposals go with it. Delete its job first (for a project, its phases and their jobs). An approved change order stays while its job does. You can restore it from Settings → Trash.'))
  it('says Jobber is left alone when it is linked', () =>
    expect(confirmText('estimate', 'E-1006', true)).toContain('It stays in Jobber; delete it there yourself if you want it gone.'))
})

it('recordHref opens each kind’s own page', () => {
  expect(recordHref('estimate', 'e')).toBe('/estimates/e')
  expect(recordHref('job', 'j')).toBe('/jobs/j')
  expect(recordHref('site', 's')).toBe('/sites/s')
  expect(recordHref('meeting_report', 'm')).toBe('/meetings/m')
  expect(recordHref('purchase_order', 'p')).toBe('/purchasing')
})
