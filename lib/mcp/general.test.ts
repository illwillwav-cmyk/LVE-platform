/* eslint-disable @typescript-eslint/no-explicit-any */
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { generateSchema } from '../../scripts/mcp-schema.mjs'
import { blockedFunction, blockedTable, embedsBlocked, generalTools, hooks } from './general'
import type { McpCtx } from './session'

type Call = [string, ...unknown[]]
/** Recording fake: every chain method is logged; awaiting the chain yields `result`. */
function fake(result: any = { data: [], error: null }, rpcResult: any = { data: null, error: null }) {
  const calls: Call[] = []
  const chain: any = new Proxy({}, {
    get: (_t, p: string) => p === 'then'
      ? (res: any) => res(result)
      : (...a: unknown[]) => { calls.push([p, ...a]); return chain },
  })
  const db = {
    from: vi.fn((t: string) => { calls.push(['from', t]); return chain }),
    rpc: vi.fn((f: string, a: unknown) => { calls.push(['rpc', f, a]); return Promise.resolve(rpcResult) }),
  }
  return { ctx: { db } as unknown as McpCtx, db, calls }
}
const run = (tool: keyof typeof generalTools, ctx: McpCtx, args: any) => generalTools[tool].run(ctx, args) as Promise<any>

describe('block lists', () => {
  it('tables', () => {
    expect(blockedTable('vault_note_strips')).toBe(true)
    expect(blockedTable('site_credentials')).toBe(true)
    expect(blockedTable('estimates')).toBe(false)
  })
  it('push devices: the AI cannot add a device that gets the person\'s notices', () => {
    expect(blockedTable('push_subscriptions')).toBe(true)
    expect(blockedFunction('save_push_subscription')).toBe(true)
  })
  it('token is blocked anywhere in a select: alias, embed, cast, quoted', () => {
    for (const sel of ['id,link:token', 'id, proposals(t:token)', 'token::int', 'id,proposals(token::text)', '"token"', 'to ken', 'id,TOKEN']) expect(embedsBlocked(sel)).toBe('token')
    expect(embedsBlocked('id, token_count')).toBeNull()
  })
  it('embeds, including aliases', () => {
    expect(embedsBlocked('id, creds:site_credentials(*)')).toBe('site_credentials')
    expect(embedsBlocked('*, customer:customers(name)')).toBeNull()
  })
  it('functions', () => {
    expect(blockedFunction('accept_estimate_to_job')).toBe(true)
    expect(blockedFunction('vault_gate')).toBe(true)
    expect(blockedFunction('convert_job_walk_to_estimate')).toBe(false)
    expect(blockedFunction('trash_record')).toBe(false)
    for (const fn of ['create_job', 'answer_rfi', 'get_proposal_by_token', 'get_rfi_by_token', 'mark_proposal_viewed', 'mark_rfi_viewed']) expect(blockedFunction(fn)).toBe(true)
  })
})

describe('bypass attempts', () => {
  it('embedsBlocked sees through whitespace postgrest-js strips', () => {
    expect(embedsBlocked('id, c:site_ credentials(*)')).toBe('site_credentials')
    expect(embedsBlocked('c:vau\tlt_notes(*)')).toBe('vault_notes')
  })
  it('select/insert refuse URL-shaped table names before from()', async () => {
    const f = fake()
    for (const table of ['tasks?', 'a/../site_credentials', 'site_credentials?a=1']) {
      await expect(run('lve_select', f.ctx, { table })).rejects.toThrow()
      await expect(run('lve_insert', f.ctx, { table, rows: [{ a: 1 }] })).rejects.toThrow()
    }
    expect(f.db.from).not.toHaveBeenCalled()
  })
  it('lve_call refuses URL-shaped function names before rpc()', async () => {
    const f = fake()
    for (const fn of ['publish_proposal?x', '../site_credentials', 'x/../vault_gate']) {
      await expect(run('lve_call', f.ctx, { function: fn })).rejects.toThrow()
    }
    expect(f.db.rpc).not.toHaveBeenCalled()
  })
})

describe('lve_select', () => {
  it('refuses blocked table and embed without touching the db', async () => {
    const f = fake()
    await expect(run('lve_select', f.ctx, { table: 'site_credentials' })).rejects.toThrow(/not available/)
    await expect(run('lve_select', f.ctx, { table: 'estimates', select: '*, creds:site_credentials(*)' })).rejects.toThrow(/site_credentials/)
    expect(f.db.from).not.toHaveBeenCalled()
  })
  it('caps limit at 200 and applies filters', async () => {
    const f = fake()
    await run('lve_select', f.ctx, { table: 'estimates', limit: 9999, filters: [{ column: 'id', op: 'in', value: ['a', 'b'] }] })
    expect(f.calls).toContainEqual(['limit', 200])
    expect(f.calls).toContainEqual(['in', 'id', ['a', 'b']])
  })
  it('in passes values as a list, so a comma stays inside one value', async () => {
    const f = fake()
    await run('lve_select', f.ctx, { table: 'customers', filters: [{ column: 'name', op: 'in', value: ['Smith, Inc', 'x'] }] })
    expect(f.calls).toContainEqual(['in', 'name', ['Smith, Inc', 'x']])
    await expect(run('lve_select', f.ctx, { table: 'customers', filters: [{ column: 'name', op: 'in', value: 'a,b' }] })).rejects.toThrow(/list/)
  })
})

describe('filter and order columns', () => {
  const bad = ['select', 'order', 'limit', 'offset', 'or', 'and', 'not', 'on_conflict', 'columns', 'token', 'proposals.token', 'a,b', 'id;x', 'Id', 'site_credentials.id', 'x.vault_notes', 'a.b.c', 'x.select']
  it('update/delete/select refuse reserved, token, blocked and malformed columns before touching the db', async () => {
    for (const column of bad) {
      const f = fake()
      const filters = [{ column, op: 'eq', value: 'x' }]
      await expect(run('lve_update', f.ctx, { table: 'estimates', values: { title: 'x' }, filters })).rejects.toThrow()
      await expect(run('lve_delete', f.ctx, { table: 'estimate_lines', filters })).rejects.toThrow()
      await expect(run('lve_select', f.ctx, { table: 'estimates', filters })).rejects.toThrow()
      await expect(run('lve_select', f.ctx, { table: 'estimates', order: { column } })).rejects.toThrow()
      expect(f.db.from).not.toHaveBeenCalled()
    }
  })
  it("filter column 'select' cannot turn an update into an unfiltered one", async () => {
    const f = fake()
    await expect(run('lve_update', f.ctx, { table: 'estimates', values: { title: 'x' }, filters: [{ column: 'select', op: 'eq', value: 'id' }] }))
      .rejects.toThrow(/select/)
    expect(f.calls.some((c) => c[0] === 'update')).toBe(false)
  })
  it('filters given as an object are refused with a clear message', async () => {
    const f = fake()
    const filters = { column: 'id', op: 'eq', value: 'x' }
    await expect(run('lve_update', f.ctx, { table: 'estimates', values: { a: 1 }, filters })).rejects.toThrow('Give filters as a list')
    await expect(run('lve_delete', f.ctx, { table: 'estimate_lines', filters })).rejects.toThrow('Give filters as a list')
    await expect(run('lve_select', f.ctx, { table: 'estimates', filters })).rejects.toThrow('Give filters as a list')
    expect(f.db.from).not.toHaveBeenCalled()
  })
  it('embedded columns still work', async () => {
    const f = fake()
    await run('lve_select', f.ctx, { table: 'estimates', select: '*, customer:customers(name)', filters: [{ column: 'customers.name', op: 'ilike', value: '%a%' }], order: { column: 'created_at' } })
    expect(f.calls).toContainEqual(['filter', 'customers.name', 'ilike', '%a%'])
    expect(f.calls).toContainEqual(['order', 'created_at', { ascending: true }])
  })
})

describe('lve_update / lve_delete', () => {
  it('require a filter', async () => {
    const f = fake()
    await expect(run('lve_update', f.ctx, { table: 'estimates', values: { a: 1 }, filters: [] })).rejects.toThrow('Give at least one filter')
    await expect(run('lve_delete', f.ctx, { table: 'estimate_lines', filters: [] })).rejects.toThrow('Give at least one filter')
    expect(f.db.from).not.toHaveBeenCalled()
  })
  it('update of 0 rows says so', async () => {
    const f = fake({ data: [], error: null })
    expect(await run('lve_update', f.ctx, { table: 'estimates', values: { a: 1 }, filters: [{ column: 'id', op: 'eq', value: 'x' }] })).toEqual({
      changed: 0,
      note: 'No rows changed: they may not exist, be hidden from you, or be on a locked estimate version.',
    })
  })
  it('sanitizes crew text on insert and update', async () => {
    const f = fake({ data: [{ id: 1 }], error: null })
    await run('lve_insert', f.ctx, { table: 'tasks', rows: [{ title: 'Pull 4 cables @ $35/ea' }] })
    const ins: any = f.calls.find((c) => c[0] === 'insert')![1]
    expect(JSON.stringify(ins)).not.toContain('$35')
    await run('lve_update', f.ctx, { table: 'jobs', values: { scope_of_work: 'Mount camera $120' }, filters: [{ column: 'id', op: 'eq', value: 'x' }] })
    expect(JSON.stringify(f.calls.find((c) => c[0] === 'update')![1])).not.toContain('$120')
  })
  it('estimate-line writes fire the hook', async () => {
    const f = fake({ data: [{ id: 1 }], error: null })
    hooks.afterEstimateWrite = vi.fn(async () => {})
    await run('lve_insert', f.ctx, { table: 'estimate_lines', rows: [{ a: 1 }] })
    expect(hooks.afterEstimateWrite).toHaveBeenCalledWith(f.ctx, 'estimate_lines', [{ id: 1 }])
    hooks.afterEstimateWrite = undefined
  })
  it('trash-kind delete calls trash_record, not .delete()', async () => {
    const f = fake({ data: [{ id: 'a' }, { id: 'b' }], error: null })
    const r = await run('lve_delete', f.ctx, { table: 'estimates', filters: [{ column: 'id', op: 'in', value: ['a', 'b'] }] })
    expect(f.calls.some((c) => c[0] === 'delete')).toBe(false)
    expect(f.db.rpc).toHaveBeenCalledTimes(2)
    expect(f.db.rpc).toHaveBeenCalledWith('trash_record', { p_kind: 'estimate', p_id: 'a' })
    expect(r.trashed).toBe(2)
  })
  it('trash function error is returned verbatim', async () => {
    const f = fake({ data: [{ id: 'a' }], error: null }, { data: null, error: { code: 'P0001', message: 'Customer has 3 estimates and 2 jobs; delete those first.' } })
    await expect(run('lve_delete', f.ctx, { table: 'customers', filters: [{ column: 'id', op: 'eq', value: 'a' }] })).rejects.toThrow('Customer has 3 estimates and 2 jobs; delete those first.')
  })
  it('other tables still use .delete()', async () => {
    const f = fake({ data: [{ id: 'a' }], error: null })
    const r = await run('lve_delete', f.ctx, { table: 'estimate_lines', filters: [{ column: 'id', op: 'eq', value: 'a' }] })
    expect(f.calls.some((c) => c[0] === 'delete')).toBe(true)
    expect(f.db.rpc).not.toHaveBeenCalled()
    expect(r.deleted).toBe(1)
  })
})

describe('lve_call', () => {
  it('steers blocked functions', async () => {
    const f = fake()
    await expect(run('lve_call', f.ctx, { function: 'publish_proposal' })).rejects.toThrow('Use proposal_send instead.')
    await expect(run('lve_call', f.ctx, { function: 'accept_estimate_to_job' })).rejects.toThrow('Use estimate_accept_to_job instead.')
    await expect(run('lve_call', f.ctx, { function: 'vault_gate' })).rejects.toThrow('That function is not available through the connector.')
    await expect(run('lve_call', f.ctx, { function: 'create_job' })).rejects.toThrow('Use estimate_accept_to_job instead.')
    await expect(run('lve_call', f.ctx, { function: 'publish_project_proposal' })).rejects.toThrow('Use proposal_send instead.')
    for (const fn of ['answer_rfi', 'get_proposal_by_token', 'get_rfi_by_token', 'mark_proposal_viewed', 'mark_rfi_viewed']) {
      await expect(run('lve_call', f.ctx, { function: fn })).rejects.toThrow('That function is not available through the connector.')
    }
    expect(f.db.rpc).not.toHaveBeenCalled()
  })
  it('steering ignores inherited names like constructor', async () => {
    const f = fake({}, { data: null, error: null })
    await run('lve_call', f.ctx, { function: 'constructor' })
    expect(f.db.rpc).toHaveBeenCalledWith('constructor', {})
  })
  it('passes allowed functions through', async () => {
    const f = fake({}, { data: { ok: 1 }, error: null })
    expect(await run('lve_call', f.ctx, { function: 'restore_record', args: { p_id: 'a' } })).toEqual({ ok: 1 })
    expect(f.db.rpc).toHaveBeenCalledWith('restore_record', { p_id: 'a' })
  })
})

describe('lve_schema', () => {
  it('lists no blocked names', async () => {
    const r = await run('lve_schema', fake().ctx, {})
    expect(r.tables.some(blockedTable)).toBe(false)
    expect(r.functions.some(blockedFunction)).toBe(false)
    expect(r.tables).not.toContain('site_credentials')
    expect(r.functions).not.toContain('publish_proposal')
  })
  it('shows columns', async () => {
    expect((await run('lve_schema', fake().ctx, { table: 'estimates' })).columns).toContain('value_cents')
  })
  it('schema.json is not stale', () => {
    expect(JSON.parse(readFileSync('lib/mcp/schema.json', 'utf8'))).toEqual(generateSchema(readFileSync('lib/database.types.ts', 'utf8')))
  })
})
