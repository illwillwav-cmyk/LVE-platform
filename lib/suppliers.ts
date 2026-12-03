// Vendors (database word: suppliers). Office only: RLS gives every other role no rows.
import type { Database } from '@/lib/database.types'
import { createClient } from '@/lib/supabase/client'

export type SupplierRow = Database['public']['Tables']['suppliers']['Row']

const listSuppliers = async (): Promise<SupplierRow[]> => {
  const { data, error } = await createClient().from('suppliers').select('*').order('name')
  if (error) throw error
  return data
}

// Every vendor save invalidates ['suppliers'], so it can stay fresh as long as the catalogue (lib/library.ts).
export const suppliersQuery = { queryKey: ['suppliers'], queryFn: listSuppliers, staleTime: 10 * 60_000 }

export const normalizeVendorName = (s: string) => s.trim().replace(/\s+/g, ' ')

const key = (s: string) => normalizeVendorName(s).toLowerCase()
export const findVendor = (rows: SupplierRow[], name: string) => rows.find((r) => key(r.name) === key(name))

// "ADI" and " adi " are one vendor: an existing one is returned, including one another office user just added.
export async function addSupplier(name: string): Promise<SupplierRow> {
  const clean = normalizeVendorName(name)
  if (!clean) throw new Error('Give the vendor a name')
  const existing = findVendor(await listSuppliers(), clean)
  if (existing) return existing
  const { data, error } = await createClient().from('suppliers').insert({ name: clean }).select().single()
  if (!error) return data
  const raced = error.code === '23505' ? findVendor(await listSuppliers(), clean) : undefined
  if (raced) return raced
  throw new Error(error.message)
}

export async function renameSupplier(id: string, name: string): Promise<void> {
  const clean = normalizeVendorName(name)
  if (!clean) throw new Error('Give the vendor a name')
  const { data, error } = await createClient().from('suppliers').update({ name: clean }).eq('id', id).select('id')
  if (error) throw new Error(error.code === '23505' ? `There is already a vendor called ${clean}` : error.message)
  if (data.length === 0) throw new Error('No row saved')
}

export const isValidVendorEmail = (email: string) => {
  const clean = email.trim()
  if (!clean) return true
  const parts = clean.split('@')
  return parts.length === 2 && parts[0].length > 0 && parts[1].length > 0 && !/\s/.test(clean)
}

export async function setSupplierEmail(id: string, email: string): Promise<void> {
  const clean = email.trim()
  if (!isValidVendorEmail(clean)) throw new Error('Enter an email like orders@adi.com')
  const { data, error } = await createClient().from('suppliers').update({ email: clean }).eq('id', id).select('id')
  if (error) throw new Error(error.message)
  if (data.length === 0) throw new Error('No row saved')
}

// Its items are left with no vendor (on delete set null).
export async function deleteSupplier(id: string): Promise<void> {
  const { error } = await createClient().from('suppliers').delete().eq('id', id)
  if (error) throw error
}

// An item saved with a vendor another office user has just deleted fails on the foreign key.
export const vendorGoneMessage = (e: unknown) =>
  (e as { code?: string } | null)?.code === '23503' ? 'That vendor was deleted. Pick another.' : undefined
