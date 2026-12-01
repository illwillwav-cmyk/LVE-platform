import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addSupplier, findVendor, normalizeVendorName, type SupplierRow } from '@/lib/suppliers'

const adi: SupplierRow = { id: 's1', name: 'ADI', email: '', created_at: '2026-11-17' }

// A fake client: each list answers with the next rows in `lists`; the insert answers with `insertError` when set.
let lists: SupplierRow[][] = []
let insertError: { code: string; message: string } | null = null
let inserted: unknown[] = []
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    from: () => ({
      insert: (row: { name: string }) => {
        inserted.push(row)
        return { select: () => ({ single: async () => (insertError ? { data: null, error: insertError } : { data: { ...row, id: 'new', created_at: '' }, error: null }) }) }
      },
      select: () => ({ order: async () => ({ data: lists.shift() ?? [], error: null }) }),
    }),
  }),
}))
beforeEach(() => { lists = []; insertError = null; inserted = [] })

describe('suppliers', () => {
  it('trims and collapses spaces in a vendor name', () => expect(normalizeVendorName('  A.D.I   Inc ')).toBe('A.D.I Inc'))
  it('finds a vendor ignoring case and spaces', () => expect(findVendor([adi], ' adi ')).toBe(adi))
  it('returns the existing vendor without adding one', async () => {
    lists = [[adi]]
    expect(await addSupplier(' adi ')).toBe(adi)
    expect(inserted).toEqual([])
  })
  it('adds a new vendor under its cleaned name', async () => {
    expect((await addSupplier('  Anixter  Inc ')).name).toBe('Anixter Inc')
    expect(inserted).toEqual([{ name: 'Anixter Inc' }])
  })
  it('returns the row another office user added in the meantime', async () => {
    lists = [[], [adi]]
    insertError = { code: '23505', message: 'duplicate key' }
    expect(await addSupplier('adi')).toBe(adi)
  })
  it('fails on any other error', async () => {
    insertError = { code: '42501', message: 'permission denied' }
    await expect(addSupplier('ADI')).rejects.toThrow('permission denied')
  })
  it('refuses a blank name', async () => {
    await expect(addSupplier('   ')).rejects.toThrow('Give the vendor a name')
    expect(inserted).toEqual([])
  })
})
