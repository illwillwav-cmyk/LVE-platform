import ExcelJS from 'exceljs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BomRead } from '@/lib/bom'
import type { EstimateData } from '@/lib/estimate-data'
import { example } from '@/lib/estimate-fixture'

const state = vi.hoisted(() => ({
  role: null as string | null, status: 'accepted', fetched: [] as unknown[][], tables: [] as string[], rpcs: [] as unknown[][],
  bom: { data: null as unknown, error: null as { code: string } | null },
}))
const sessionDb = vi.hoisted(() => ({
  auth: {
    getClaims: async () => ({ data: state.role ? { claims: { sub: 'u1' } } : null }),
    getUser: async () => ({ data: { user: state.role ? { id: 'u1' } : null } }),
  },
  // my_permissions: the seeded roles' defaults (the session lookup); anything else is the route's own call
  rpc: async (...args: unknown[]) => args[0] === 'my_permissions' ? { data: (state.role === 'office' ? ['settings.edit', 'money.costs', 'money.labor', 'money.sell', 'purchasing.requests', 'purchasing.po', 'purchasing.receive'] : state.role === 'supervisor' ? ['money.costs', 'purchasing.receive'] : []), error: null } : (state.rpcs.push(args), state.bom),
  from: (table: string) => (state.tables.push(table), {
    select: () => ({
      eq: () => ({ maybeSingle: async () => ({ data: state.role ? { role: state.role } : null, error: null }) }),
      order: () => ({ range: async () => ({ data: table === 'items' ? [{ id: 'cam', manufacturer: 'Axis', part_number: 'P3265', name: 'Dome camera', unit: 'ea' }] : [], error: null }) }),
      single: async () => ({ data: { company_name: 'Acme' }, error: null }),
    }),
  }),
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => sessionDb }))
vi.mock('@/lib/supabase/admin', () => { throw new Error('the export must not use the admin client') })
vi.mock('@/lib/estimate-data', async (orig) => ({
  ...(await orig<typeof import('@/lib/estimate-data')>()),
  fetchEstimateData: async (...args: unknown[]) => {
    state.fetched.push(args)
    return {
      ...example,
      estimate: { ...example.estimate, status: state.status, accepted_at: '2026-11-14T01:00:00Z' },
      version: { ...example.version, version_no: 2 },
      lines: example.lines.map((l) => (l.id === 'l1' ? { ...l, item_id: 'cam' } : l)),
    } as EstimateData
  },
}))
import { GET } from './route'

// A ?version is ignored: the BOM is always the accepted (current) version.
const call = () => GET(new Request('http://x/estimates/e1/bom?version=v1'), { params: Promise.resolve({ id: 'e1' }) })

describe('BOM export route', () => {
  beforeEach(() => {
    state.role = null; state.status = 'accepted'; state.fetched = []; state.tables = []; state.rpcs = []; state.bom = { data: null, error: null }
  })

  it('gives an office user the accepted version\'s BOM, loaded with their own session', async () => {
    state.role = 'office'
    const res = await call()
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="E-1001-v2-BOM.xlsx"')
    expect(state.fetched).toEqual([[sessionDb, 'e1']])
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(await res.arrayBuffer())
    const ws = wb.getWorksheet('BOM')!
    expect(ws.getRow(2).getCell(5).value).toBe('Acme')
    const axisRow = ws.getRows(1, ws.rowCount)!.find((r) => r.getCell(2).value === 'Axis')!
    // the catalogue's words for the part, and only the base section (the alternate was not accepted)
    expect((axisRow.values as unknown[]).slice(2, 7)).toEqual(['Axis', 'P3265', 'Dome camera', 'ea', 12])
  })

  it('gives a supervisor the same BOM from job_bom alone, never reading the estimate or company settings', async () => {
    state.role = 'supervisor'
    const read: BomRead = {
      company_name: 'Acme', estimate_number: 1001, title: 'Test', customer: { name: 'C', company_name: '' },
      accepted_at: '2026-11-14T01:00:00Z', accepted_alternate_ids: [], version_no: 2, cable_waste_bp: 1000, material_waste_bp: 0,
      sections: example.sections.map(({ id, name, sort_order, is_alternate }) => ({ id, name, sort_order, is_alternate })),
      lines: example.lines.map(({ id, section_id, sort_order, item_id, description, unit, measure, quantity, run_count, drop_per_run, waste_bp, unit_cost_cents }) =>
        ({ id, section_id, sort_order, item_id: id === 'l1' ? 'cam' : item_id, description, unit, measure, quantity, run_count, drop_per_run, waste_bp, unit_cost_cents })),
      components: example.components.map(({ id, line_id, item_id, description, unit, quantity_per, unit_cost_cents, sort_order }) =>
        ({ id, line_id, item_id, description, unit, quantity_per, unit_cost_cents, sort_order })),
    }
    state.bom = { data: read, error: null }
    const res = await call()
    expect(res.status).toBe(200)
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="E-1001-v2-BOM.xlsx"')
    expect(state.rpcs).toEqual([['job_bom', { p_estimate_id: 'e1' }]])
    expect(state.fetched).toEqual([])
    expect(state.tables).not.toContain('company_settings')
    expect(state.tables).not.toContain('estimates')
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(await res.arrayBuffer())
    const ws = wb.getWorksheet('BOM')!
    expect(ws.getRow(2).getCell(5).value).toBe('Acme')
    const axisRow = ws.getRows(1, ws.rowCount)!.find((r) => r.getCell(2).value === 'Axis')!
    expect((axisRow.values as unknown[]).slice(2, 7)).toEqual(['Axis', 'P3265', 'Dome camera', 'ea', 12])
  })

  it.each([
    ['no active job it can see', { data: null, error: null }],
    ['a malformed id', { data: null, error: { code: '22P02' } }],
  ])('answers a supervisor 404 for %s', async (_what, bom) => {
    state.role = 'supervisor'
    state.bom = bom
    const res = await call()
    expect(res.status).toBe(404)
    expect(state.fetched).toEqual([])
    expect(state.tables).not.toContain('company_settings')
  })

  it('refuses a tech', async () => {
    state.role = 'tech'
    expect((await call()).status).toBe(403)
    expect(state.fetched).toEqual([])
  })

  it.each([['tech'], [null]])('refuses %s with 403 and reads nothing', async (role) => {
    state.role = role
    const res = await call()
    expect(res.status).toBe(403)
    expect(await res.text()).toBe('Forbidden')
    expect(state.fetched).toEqual([])
  })

  it.each([['draft'], ['sent'], ['declined']])('refuses a %s estimate with 409', async (status) => {
    state.role = 'office'
    state.status = status
    const res = await call()
    expect(res.status).toBe(409)
    expect(await res.text()).toBe('Available once the estimate is accepted')
    expect(res.headers.get('content-disposition')).toBeNull()
  })
})
