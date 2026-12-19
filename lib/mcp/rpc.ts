import type { McpCtx } from './session'
import { INSTRUCTIONS } from './guide'

export type Tool = {
  description: string
  inputSchema: object
  annotations?: object
  run: (ctx: McpCtx, args: any) => Promise<unknown> // eslint-disable-line @typescript-eslint/no-explicit-any
}

const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']

/** Removes every `token` key at any depth (public-link tokens must never leave through a tool). */
export function scrubTokens<T>(x: T): T {
  if (Array.isArray(x)) return x.map(scrubTokens) as T
  if (x && typeof x === 'object') {
    return Object.fromEntries(Object.entries(x).filter(([k]) => k !== 'token').map(([k, v]) => [k, scrubTokens(v)])) as T
  }
  return x
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** Error text from Postgres or a provider can echo a value (a bad cast of a token, a link in an email error): hide public links and token-like runs. */
export const scrubText = (s: string) => s
  .replace(/\/[pr]\/\S*/g, '[link hidden]')
  .replace(/[A-Za-z0-9+/_=-]{24,}/g, (m) => (UUID.test(m) || !/\d/.test(m) ? m : '[hidden]')) // ids and constraint names stay readable

export function protectedResource(origin: string) {
  return { resource: `${origin}/api/mcp`, authorization_servers: [`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1`] }
}

const err = (id: unknown, code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } })

/** One JSON-RPC message. Returns null for a notification (no reply). */
export async function handleRpc(body: unknown, ctx: McpCtx, tools: Record<string, Tool>): Promise<object | null> {
  const m = body as { id?: unknown; method?: unknown; params?: any } | null // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!m || typeof m !== 'object' || typeof m.method !== 'string') return err(m && typeof m === 'object' ? m.id : null, -32600, 'Invalid request')
  if (m.id === undefined) return null
  const ok = (result: unknown) => ({ jsonrpc: '2.0', id: m.id, result })
  switch (m.method) {
    case 'initialize': {
      const v = m.params?.protocolVersion
      return ok({
        protocolVersion: VERSIONS.includes(v) ? v : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'lve', version: '1.0.0' },
        instructions: INSTRUCTIONS,
      })
    }
    case 'ping':
      return ok({})
    case 'tools/list':
      return ok({ tools: Object.entries(tools).map(([name, t]) => ({ name, description: t.description, inputSchema: t.inputSchema, ...(t.annotations ? { annotations: t.annotations } : {}) })) })
    case 'tools/call': {
      const tool = typeof m.params?.name === 'string' && Object.hasOwn(tools, m.params.name) ? tools[m.params.name] : null
      if (!tool) return err(m.id, -32602, `Unknown tool: ${m.params?.name}`)
      try {
        const result = scrubTokens(await tool.run(ctx, m.params.arguments ?? {}))
        return ok({ content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] })
      } catch (e) {
        return ok({ isError: true, content: [{ type: 'text', text: scrubText(e instanceof Error ? e.message : String(e)) }] })
      }
    }
    default:
      return err(m.id, -32601, `Method not found: ${m.method}`)
  }
}
