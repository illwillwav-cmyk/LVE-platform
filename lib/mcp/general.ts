/* eslint-disable @typescript-eslint/no-explicit-any -- supabase-js query builders are dynamic by table name here */
import { sanitizeCrewText } from '@/lib/task-scope'
import schema from './schema.json'
import type { Tool } from './rpc'
import type { McpCtx } from './session'

// Keep both lists in step with scripts/mcp-schema.mjs.
const BLOCKED_TABLES = new Set(['jobber_connection', 'webauthn_credentials', 'site_credentials', 'site_credential_versions', 'credential_events', 'push_subscriptions'])
const BLOCKED_FUNCTIONS = new Set([
  'sign_proposal', 'claim_jobber_refresh', 'claim_jobber_sync', 'publish_proposal', 'publish_project_proposal', 'send_rfi',
  'accept_estimate_to_job', 'accept_project_to_jobs', 'approve_change_order', 'create_job',
  // the customer side of public links
  'answer_rfi', 'get_proposal_by_token', 'get_rfi_by_token', 'mark_proposal_viewed', 'mark_rfi_viewed',
  // a device that receives the person's notices
  'save_push_subscription',
])
const FUNCTION_STEERING: Record<string, string> = {
  publish_proposal: 'Use proposal_send instead.',
  publish_project_proposal: 'Use proposal_send instead.',
  accept_estimate_to_job: 'Use estimate_accept_to_job instead.',
  accept_project_to_jobs: 'Use estimate_accept_to_job instead.',
  create_job: 'Use estimate_accept_to_job instead.',
  approve_change_order: 'Use change_order_approve instead.',
}

export const blockedTable = (name: string) => BLOCKED_TABLES.has(name) || name.startsWith('vault_')
export const blockedFunction = (name: string) => BLOCKED_FUNCTIONS.has(name) || name.startsWith('vault_')

// Public-link tokens: never selected, aliased, cast (its error text would echo it), filtered or ordered on.
const isToken = (name: string) => name.toLowerCase() === 'token'

/** The first blocked table (or the token column) named anywhere in a PostgREST select (aliases, casts, !hints and nested embeds included), else null. */
export function embedsBlocked(select: string): string | null {
  // postgrest-js drops whitespace outside double quotes before sending, so scan what it will send.
  const sent = select.split('"').map((part, i) => (i % 2 ? part : part.replace(/\s+/g, ''))).join('"')
  const hit = (sent.match(/[A-Za-z_]\w*/g) ?? []).find((n) => blockedTable(n) || isToken(n))
  return hit === undefined ? null : isToken(hit) ? 'token' : hit
}

/** Hooks other modules fill in (Task 4 recomputes estimate totals). */
export const hooks: { afterEstimateWrite?: (ctx: McpCtx, table: string, rows: unknown[]) => Promise<void> } = {}
const ESTIMATE_TABLES = new Set(['estimate_lines', 'estimate_line_components', 'estimate_sections'])

// table -> kind accepted by trash_record(p_kind, p_id).
const TRASH_KIND: Record<string, string> = {
  estimates: 'estimate', jobs: 'job', customers: 'customer', properties: 'site',
  job_walks: 'walk', meeting_reports: 'meeting_report', job_purchase_orders: 'purchase_order',
}

// Fields crew can see: strip prices from them.
const CREW_TEXT: Record<string, string[]> = { tasks: ['title', 'description'], jobs: ['scope_of_work'] }
const crewSafe = (table: string, row: Record<string, unknown>) => {
  const out = { ...row }
  for (const k of CREW_TEXT[table] ?? []) if (typeof out[k] === 'string') out[k] = sanitizeCrewText(out[k] as string)
  return out
}

type Filter = { column: string; op: string; value: unknown }
const OPS = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'is', 'in']

// A column (or embed.column) name goes into the URL as a query key, where these names mean something else to PostgREST:
// a filter named `select` would be overwritten by .select() and leave an update or delete with no filter at all.
const COLUMN = /^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?$/
const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'or', 'and', 'not', 'on_conflict', 'columns'])
function checkColumn(column: unknown): string {
  if (typeof column !== 'string' || !COLUMN.test(column)) throw new Error(`Give a plain column name (or embed.column): ${String(column)}`)
  for (const part of column.split('.')) {
    if (RESERVED.has(part)) throw new Error(`${part} can't be used as a column name here.`)
    if (blockedTable(part) || isToken(part)) throw new Error(`${part} is not available through the connector.`)
  }
  return column
}

const LIST = 'Give filters as a list of { column, op, value }.'
// Called before from(), so a bad filter never reaches a query.
function checkFilters(filters: unknown): Filter[] {
  if (!Array.isArray(filters)) throw new Error(LIST)
  return filters.map((f: Filter) => {
    if (!f || typeof f !== 'object') throw new Error(LIST)
    if (!OPS.includes(f.op)) throw new Error(`Unknown filter op: ${f.op}`)
    if (f.op === 'in' && !Array.isArray(f.value)) throw new Error('Give the value of an in filter as a list.')
    return { ...f, column: checkColumn(f.column) }
  })
}
function applyFilters(q: any, filters: Filter[]): any {
  let out = q
  // .in() quotes each value, so a comma inside one stays inside it.
  for (const f of filters) out = f.op === 'in' ? out.in(f.column, f.value) : out.filter(f.column, f.op, f.op === 'is' ? String(f.value) : f.value)
  return out
}

const IDENT = /^[a-z_][a-z0-9_]*$/ // names go straight into the request URL
function checkTable(table: unknown): string {
  if (typeof table !== 'string' || !IDENT.test(table)) throw new Error('Give a plain table name (lowercase letters, digits, underscores).')
  if (blockedTable(table)) throw new Error('That table is not available through the connector.')
  return table
}
function needFilters(filters: unknown): Filter[] {
  const checked = checkFilters(filters)
  if (checked.length === 0) throw new Error('Give at least one filter')
  return checked
}
function fail(error: { message: string } | null) {
  if (error) throw new Error(error.message)
}
async function afterWrite(ctx: McpCtx, table: string, rows: unknown[]) {
  if (ESTIMATE_TABLES.has(table) && hooks.afterEstimateWrite) await hooks.afterEstimateWrite(ctx, table, rows)
}

const FILTERS_SCHEMA = {
  type: 'array',
  description: 'Row filters, ANDed.',
  items: {
    type: 'object',
    properties: { column: { type: 'string' }, op: { type: 'string', enum: OPS }, value: {} },
    required: ['column', 'op', 'value'],
  },
}
const tableProp = { type: 'string', description: 'Table name (see lve_schema).' }
const obj = (properties: object, required: string[]) => ({ type: 'object', properties, required })

export const generalTools: Record<'lve_schema' | 'lve_select' | 'lve_insert' | 'lve_update' | 'lve_delete' | 'lve_call', Tool> = {
  lve_schema: {
    description: 'List LVE tables and functions, or the columns of one table / argument names of one function.',
    inputSchema: obj({ table: { type: 'string' }, function: { type: 'string' } }, []),
    annotations: { readOnlyHint: true },
    async run(_ctx, a) {
      const tables = schema.tables as Record<string, string[]>
      const functions = schema.functions as Record<string, string[]>
      if (a.table) {
        if (blockedTable(a.table) || !tables[a.table]) throw new Error(`Unknown table: ${a.table}`)
        return { table: a.table, columns: tables[a.table] }
      }
      if (a.function) {
        if (blockedFunction(a.function) || !functions[a.function]) throw new Error(`Unknown function: ${a.function}`)
        return { function: a.function, args: functions[a.function] }
      }
      return { tables: Object.keys(tables).filter((n) => !blockedTable(n)), functions: Object.keys(functions).filter((n) => !blockedFunction(n)) }
    },
  },
  lve_select: {
    description: 'Read rows (PostgREST select syntax; embeds allowed). Returns at most 200 rows.',
    inputSchema: obj({
      table: tableProp,
      select: { type: 'string', description: "Default '*'." },
      filters: FILTERS_SCHEMA,
      order: { type: 'object', properties: { column: { type: 'string' }, ascending: { type: 'boolean' } }, required: ['column'] },
      limit: { type: 'number', description: 'Default 50, max 200.' },
    }, ['table']),
    annotations: { readOnlyHint: true },
    async run(ctx, a) {
      const table = checkTable(a.table)
      const select = typeof a.select === 'string' && a.select ? a.select : '*'
      const bad = embedsBlocked(select)
      if (bad) throw new Error(`${bad} is not available through the connector.`)
      const orderBy = a.order?.column !== undefined ? checkColumn(a.order.column) : null
      const filters = checkFilters(a.filters ?? [])
      let q = applyFilters(ctx.db.from(table as never).select(select) as any, filters)
      if (orderBy) q = q.order(orderBy, { ascending: a.order.ascending ?? true })
      const { data, error } = await q.limit(Math.min(Math.max(Number(a.limit) || 50, 1), 200))
      fail(error)
      return data
    },
  },
  lve_insert: {
    description: 'Insert rows. Prices are stripped from crew-visible text (task titles/descriptions, job scope).',
    inputSchema: obj({ table: tableProp, rows: { type: 'array', items: { type: 'object' } } }, ['table', 'rows']),
    async run(ctx, a) {
      const table = checkTable(a.table)
      if (!Array.isArray(a.rows) || !a.rows.length) throw new Error('Give at least one row.')
      const { data, error } = await ctx.db.from(table as never).insert(a.rows.map((r: Record<string, unknown>) => crewSafe(table, r)) as never).select()
      fail(error)
      await afterWrite(ctx, table, data ?? [])
      return data
    },
  },
  lve_update: {
    description: 'Update rows matching the filters (at least one required).',
    inputSchema: obj({ table: tableProp, values: { type: 'object' }, filters: FILTERS_SCHEMA }, ['table', 'values', 'filters']),
    async run(ctx, a) {
      const table = checkTable(a.table)
      const filters = needFilters(a.filters)
      const { data, error } = await applyFilters(ctx.db.from(table as never).update(crewSafe(table, a.values ?? {}) as never) as any, filters).select()
      fail(error)
      if (!data?.length) return { changed: 0, note: 'No rows changed: they may not exist, be hidden from you, or be on a locked estimate version.' }
      await afterWrite(ctx, table, data)
      return { changed: data.length, rows: data }
    },
  },
  lve_delete: {
    description: "Delete rows matching the filters (at least one required). Estimates, jobs, customers, sites, walks, meeting reports and purchase orders go to LVE's Trash instead.",
    inputSchema: obj({ table: tableProp, filters: FILTERS_SCHEMA }, ['table', 'filters']),
    annotations: { destructiveHint: true },
    async run(ctx, a) {
      const table = checkTable(a.table)
      const filters = needFilters(a.filters)
      const kind = TRASH_KIND[table]
      if (kind) {
        const { data, error } = (await applyFilters(ctx.db.from(table as never).select('id') as any, filters)) as { data: { id: string }[] | null; error: { message: string } | null }
        fail(error)
        for (const row of data ?? []) {
          const r = await ctx.db.rpc('trash_record', { p_kind: kind, p_id: row.id })
          fail(r.error)
        }
        return { trashed: data?.length ?? 0, note: "Moved to LVE's Trash; restore with lve_call restore_record." }
      }
      const { data, error } = await applyFilters(ctx.db.from(table as never).delete() as any, filters).select()
      fail(error)
      if (!data?.length) return { deleted: 0, note: 'No rows deleted: they may not exist or be hidden from you.' }
      await afterWrite(ctx, table, data)
      return { deleted: data.length }
    },
  },
  lve_call: {
    description: 'Call a database function by name (see lve_schema for names and argument names).',
    inputSchema: obj({ function: { type: 'string' }, args: { type: 'object' } }, ['function']),
    async run(ctx, a) {
      const fn = String(a.function ?? '')
      if (!IDENT.test(fn)) throw new Error('Give a plain function name (lowercase letters, digits, underscores).')
      if (Object.hasOwn(FUNCTION_STEERING, fn)) throw new Error(FUNCTION_STEERING[fn])
      if (blockedFunction(fn)) throw new Error('That function is not available through the connector.')
      const { data, error } = await ctx.db.rpc(fn as never, (a.args ?? {}) as never)
      fail(error)
      return data
    },
  },
}
