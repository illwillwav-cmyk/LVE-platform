import { createClient } from '@supabase/supabase-js'
import { type APIRequestContext, expect, test } from '@playwright/test'

test('the consent page, reached signed out, goes to login and keeps the way back', async ({ page }) => {
  await page.goto('/oauth/consent?authorization_id=abc')
  await expect(page).toHaveURL(/\/login\?next=%2Foauth%2Fconsent%3Fauthorization_id%3Dabc/)
})

// API level: real tokens from the lane's Supabase, real POSTs to /api/mcp.
async function tokenFor(email: string, password: string) {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!)
  const { data, error } = await sb.auth.signInWithPassword({ email, password })
  if (error) throw error
  return data.session.access_token
}
const rpc = (request: APIRequestContext, token: string | null, method: string, params?: object) =>
  request.post('/api/mcp', {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    data: { jsonrpc: '2.0', id: 1, method, params },
  })
const call = async (request: APIRequestContext, token: string, name: string, args: object) => {
  const res = await rpc(request, token, 'tools/call', { name, arguments: args })
  const body = await res.json().catch(() => null)
  if (!body?.result) throw new Error(`${name}: HTTP ${res.status()}, ${JSON.stringify(body?.error ?? body)}`)
  return body.result
}

test.describe('MCP API', () => {
  let office = ''
  let tech = ''
  let supervisor = ''
  test.beforeAll(async () => {
    const e = process.env
    office = await tokenFor(e.SEED_OFFICE_EMAIL!, e.SEED_OFFICE_PASSWORD!)
    tech = await tokenFor(e.SEED_TECH_EMAIL!, e.SEED_TECH_PASSWORD!)
    supervisor = await tokenFor(e.SEED_SUPERVISOR_EMAIL!, e.SEED_SUPERVISOR_PASSWORD!)
  })

  test('office lists tools and reads data; credentials stay blocked', async ({ request }) => {
    const list = await (await rpc(request, office, 'tools/list')).json()
    const names = list.result.tools.map((t: { name: string }) => t.name)
    expect(names).toEqual(expect.arrayContaining(['lve_select', 'estimate_get']))

    const sel = await call(request, office, 'lve_select', { table: 'estimates', limit: 1 })
    expect(sel.isError).toBeFalsy()

    const blocked = await call(request, office, 'lve_select', { table: 'site_credentials' })
    expect(blocked.isError).toBe(true)

    // Link tokens: no alias, cast or filter reaches them; a filter named select cannot strip an update's filter.
    for (const args of [{ table: 'proposals', select: 'id,link:token' }, { table: 'proposals', select: 'token::int' }, { table: 'proposals', filters: [{ column: 'token', op: 'like', value: 'a%' }] }]) {
      expect((await call(request, office, 'lve_select', args)).isError).toBe(true)
    }
    expect((await call(request, office, 'lve_update', { table: 'estimates', values: { title: 'x' }, filters: [{ column: 'select', op: 'eq', value: 'id' }] })).isError).toBe(true)

    const batch = await request.post('/api/mcp', { headers: { Authorization: `Bearer ${office}` }, data: [{ jsonrpc: '2.0', id: 1, method: 'ping' }] })
    expect((await batch.json()).error.code).toBe(-32600)
  })

  test('office creates an estimate through the MCP, then reads and prices it with the smart tools', async ({ request }) => {
    const text = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text)
    const rows = (r: { content: { text: string }[] }) => { const v = text(r); return Array.isArray(v) ? v : v.rows }
    // An estimate needs a customer: take one, or make one through the MCP.
    let customer = rows(await call(request, office, 'lve_select', { table: 'customers', limit: 1 }))[0]
    if (!customer) {
      const made = await call(request, office, 'lve_insert', { table: 'customers', rows: [{ name: 'MCP E2E Customer', jobber_id: 'mcp-e2e' }] })
      expect(made.isError, made.content[0].text).toBeFalsy()
      customer = rows(await call(request, office, 'lve_select', { table: 'customers', limit: 1 }))[0]
    }
    const created = await call(request, office, 'lve_call', { function: 'create_estimate', args: { p_title: 'mcp e2e', p_customer_id: customer.id } })
    expect(created.isError, created.content[0].text).toBeFalsy()
    const v = text(created)
    const id: string = typeof v === 'string' ? v : v.result ?? v.data
    expect(id).toMatch(/^[0-9a-f-]{36}$/)

    const got = await call(request, office, 'estimate_get', { estimate_id: id })
    expect(got.isError, got.content[0].text).toBeFalsy()
    const est = text(got)
    expect(est).toHaveProperty('sections')
    expect(est).toHaveProperty('totals')

    const items = rows(await call(request, office, 'lve_select', { table: 'items', filters: [{ column: 'is_active', op: 'eq', value: true }], limit: 1 }))
    if (!items.length) return // the seed has no catalogue item: nothing to price
    const versions = rows(await call(request, office, 'lve_select', { table: 'estimate_versions', filters: [{ column: 'estimate_id', op: 'eq', value: id }], limit: 1 }))
    const sec = await call(request, office, 'lve_insert', { table: 'estimate_sections', rows: [{ version_id: versions[0].id, name: 'S', sort_order: 1 }] })
    expect(sec.isError, sec.content[0].text).toBeFalsy()
    const section = rows(await call(request, office, 'lve_select', { table: 'estimate_sections', filters: [{ column: 'version_id', op: 'eq', value: versions[0].id }], limit: 1 }))[0]
    const found = text(await call(request, office, 'catalog_search', { text: items[0].name, estimate_id: id, limit: 50 }))
    const hit = found.items.find((i: any) => i.id === items[0].id) // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(hit, 'catalog_search returns the item').toBeTruthy()
    expect(hit.item_cost_cents).toBe(items[0].unit_cost_cents)
    const added = await call(request, office, 'estimate_add_item', { estimate_id: id, section_id: section.id, item_id: items[0].id, quantity: 2 })
    expect(added.isError, added.content[0].text).toBeFalsy()
    const after = text(await call(request, office, 'estimate_get', { estimate_id: id }))
    expect(JSON.stringify(after.sections)).toContain(items[0].id)
    expect(after.totals.totalCents).toBeGreaterThan(0)
  })

  for (const who of ['tech', 'supervisor'] as const) {
    test(`${who} is refused every method`, async ({ request }) => {
      const token = who === 'tech' ? tech : supervisor
      for (const method of ['initialize', 'tools/list']) expect((await rpc(request, token, method)).status()).toBe(403)
      expect((await rpc(request, token, 'tools/call', { name: 'lve_select', arguments: { table: 'estimates' } })).status()).toBe(403)
    })
  }

  test('no token gets 401 pointing at the resource metadata', async ({ request }) => {
    const res = await rpc(request, null, 'tools/list')
    expect(res.status()).toBe(401)
    expect(res.headers()['www-authenticate']).toContain('resource_metadata=')
  })

  test('protected resource metadata names the Supabase auth server', async ({ request }) => {
    const meta = await (await request.get('/.well-known/oauth-protected-resource')).json()
    expect(meta.authorization_servers[0]).toMatch(/\/auth\/v1$/)
  })
})
