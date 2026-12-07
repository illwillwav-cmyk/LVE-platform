import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EstimateData } from '@/lib/estimate-data'

const state = vi.hoisted(() => ({ role: null as string | null, fetched: [] as unknown[][] }))
const sessionDb = vi.hoisted(() => ({
  auth: {
    getClaims: async () => ({ data: state.role ? { claims: { sub: 'u1' } } : null }),
    getUser: async () => ({ data: { user: state.role ? { id: 'u1' } : null } }),
  },
  rpc: async () => ({ data: (state.role === 'office' ? ['settings.edit', 'money.costs', 'money.labor', 'money.sell', 'purchasing.requests', 'purchasing.po', 'purchasing.receive'] : state.role === 'supervisor' ? ['money.costs', 'purchasing.receive'] : []), error: null }),   // my_permissions: the seeded roles' defaults
  from: (table: string) => ({
    select: () => ({
      eq: () => ({ maybeSingle: async () => ({ data: table === 'profiles' && state.role ? { role: state.role } : null, error: null }) }),
      single: async () => ({ data: { company_name: 'Acme', address: '', phone: '', email: '' }, error: null }),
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
      estimate: { estimate_number: 1001, is_template: false, accepted_alternate_ids: [] },
      version: { version_no: 2, material_markup_bp: 0, labour_markup_bp: 0, overhead_bp: 0, tax_bp: 0, cable_waste_bp: 0, tax_labour: false, default_labour_class_id: null },
      isCurrent: true, rates: {}, sections: [], lines: [], components: [],
    } as unknown as EstimateData
  },
}))
import { GET } from './route'

const call = (url = 'http://x/estimates/e1/export?version=v2') => GET(new Request(url), { params: Promise.resolve({ id: 'e1' }) })

describe('estimate export route', () => {
  beforeEach(() => { state.role = null; state.fetched = [] })

  it('gives an office user a workbook for the version asked for, loaded with their own session', async () => {
    state.role = 'office'
    const res = await call()
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="E-1001-v2.xlsx"')
    expect(Buffer.from(await res.arrayBuffer()).subarray(0, 2).toString()).toBe('PK')
    expect(state.fetched[0][0]).toBe(sessionDb)
    expect(state.fetched[0].slice(1)).toEqual(['e1', 'v2'])
  })

  it('refuses a supervisor: the workbook holds labour, sell and margin (Q17)', async () => {
    state.role = 'supervisor'
    const res = await call()
    expect(res.status).toBe(403)
    expect(state.fetched).toEqual([])
  })

  it('refuses a tech', async () => {
    state.role = 'tech'
    expect((await call()).status).toBe(403)
    expect(state.fetched).toEqual([])
  })

  it.each([['tech'], [null]])('refuses %s with 403 and no workbook', async (role) => {
    state.role = role
    const res = await call()
    expect(res.status).toBe(403)
    expect(await res.text()).toBe('Forbidden')
    expect(state.fetched).toEqual([])
  })
})
