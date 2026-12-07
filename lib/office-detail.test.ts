import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import type { Database } from '@/lib/database.types'
import { fetchOfficeBudget, fetchOfficeEstimate, fetchOfficeMaterials, fetchOfficeSite, officeDetailKey } from '@/lib/office-detail'
import { shouldPersistKey } from '@/lib/offline-cache'

vi.mock('@/lib/job-costing', () => ({ fetchJobCosts: async () => new Map([['j1', { jobId: 'j1', hasEstimate: true }]]) }))

// A stand-in for the Supabase client: every chained call returns the same builder; awaiting it gives the table's rows,
// maybeSingle the first row. `reads` records the tables read.
function fakeDb(rows: Record<string, unknown[]>) {
  const reads: string[] = []
  const builder = (table: string): unknown => new Proxy({}, {
    get: (_t, prop) => prop === 'then'
      ? (ok: (v: unknown) => void) => ok({ data: rows[table] ?? [], error: null })
      : prop === 'maybeSingle' ? async () => ({ data: rows[table]?.[0] ?? null, error: null })
      : () => builder(table),
  })
  const db = { from: (table: string) => { reads.push(table); return builder(table) } } as unknown as SupabaseClient<Database>
  return { db, reads }
}

const job = { id: 'j1', estimate_id: 'e1', customer_id: 'c1', property_id: 'p1' }

describe('office detail', () => {
  it('keys start with office-detail and are never kept on the phone', () => {
    expect(officeDetailKey('j1', 'budget')).toEqual(['office-detail', 'j1', 'budget'])
    for (const part of ['budget', 'materials', 'site', 'estimate'] as const) expect(shouldPersistKey(officeDetailKey('j1', part))).toBe(false)
  })

  it('budget: the job cost and its change orders', async () => {
    const { db } = fakeDb({ estimates: [{ id: 'co1', change_order_no: 1, title: 'Extra camera', status: 'accepted', value_cents: 50000 }] })
    expect(await fetchOfficeBudget(db, 'j1')).toEqual({ cost: { jobId: 'j1', hasEstimate: true }, changeOrders: [expect.objectContaining({ id: 'co1' })] })
  })

  it('materials: each PO totalled, on site when verified, and requests counted by status', async () => {
    const { db } = fakeDb({
      job_purchase_orders: [
        { id: 'po1', po_number: '1001', vendor_name: 'ADI', status: 'ordered', verified_on_site_at: null },
        { id: 'po2', po_number: '1002', vendor_name: 'Anixter', status: 'picked_up', verified_on_site_at: '2026-12-01T00:00:00Z' },
      ],
      job_purchase_order_items: [
        { po_id: 'po1', quantity_ordered: 10, quantity_received: 4 }, { po_id: 'po1', quantity_ordered: 2, quantity_received: 2 },
      ],
      material_requests: [{ id: 'r1', status: 'requested' }, { id: 'r2', status: 'requested' }, { id: 'r3', status: 'delivered' }],
    })
    expect(await fetchOfficeMaterials(db, 'j1')).toEqual({
      pos: [
        { id: 'po1', po_number: '1001', vendor_name: 'ADI', status: 'ordered', lines: 2, ordered: 12, received: 6, onSite: false },
        { id: 'po2', po_number: '1002', vendor_name: 'Anixter', status: 'picked_up', lines: 0, ordered: 0, received: 0, onSite: true },
      ],
      requests: { requested: 2, delivered: 1 },
    })
  })

  it('site: the customer and the site notes, newest first', async () => {
    const { db } = fakeDb({
      customers: [{ id: 'c1', name: 'Alex Sample', company_name: 'Sample Co', phone: '555', email: 'a@example.com' }],
      site_notes: [{ id: 'n1', body: 'Gate code at the office', created_at: '2026-12-01T00:00:00Z' }],
      jobber_notes: [{ id: 'n2', body: 'Dog on site', kind: 'customer', created_at: '2026-12-02T00:00:00Z' }],
    })
    const site = await fetchOfficeSite(db, job)
    expect(site.customer?.company_name).toBe('Sample Co')
    expect(site.notes.map((n) => n.note.id)).toEqual(['n2', 'n1'])
  })

  it('site: a job with no customer or site reads nothing', async () => {
    const { db, reads } = fakeDb({})
    expect(await fetchOfficeSite(db, { ...job, customer_id: null, property_id: null })).toEqual({ customer: null, notes: [] })
    expect(reads).toEqual([])
  })

  it('estimate: the estimate, its proposal and the RFIs with who answered', async () => {
    const { db } = fakeDb({
      estimates: [{ id: 'e1', estimate_number: 42, title: 'Cameras', status: 'accepted', current_version_id: 'v1' }],
      proposals: [{ scope: 'Install 8 cameras', token: 't1', sent_at: '2026-11-01T00:00:00Z' }],
      rfis: [{ id: 'r1', number: 'ALV-RFI-SC-001', subject: 'Mounts', status: 'answered', estimate_id: 'e1', answered_at: '2026-11-03T00:00:00Z', answered_name: 'Pat' }],
    })
    const est = await fetchOfficeEstimate(db, job)
    expect(est.estimate).toEqual({ id: 'e1', estimate_number: 42, title: 'Cameras', status: 'accepted' })
    expect(est.proposal).toEqual({ scope: 'Install 8 cameras', token: 't1', sent_at: '2026-11-01T00:00:00Z' })
    expect(est.rfis).toEqual([expect.objectContaining({ id: 'r1', answered_name: 'Pat', answered_at: '2026-11-03T00:00:00Z' })])
  })

  it('estimate: a job with no estimate still lists its own RFIs', async () => {
    const { db, reads } = fakeDb({ rfis: [{ id: 'r2', status: 'sent' }] })
    const est = await fetchOfficeEstimate(db, { ...job, estimate_id: null })
    expect(est).toEqual({ estimate: null, proposal: null, rfis: [{ id: 'r2', status: 'sent', answered_at: null, answered_name: null }] })
    expect(reads).toEqual(['rfis'])
  })
})
