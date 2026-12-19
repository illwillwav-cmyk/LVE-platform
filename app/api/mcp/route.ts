import { handleRpc, type Tool } from '@/lib/mcp/rpc'
import { catalogTool } from '@/lib/mcp/catalog'
import { estimateTools } from '@/lib/mcp/estimates' // also sets the general tools' estimate-value hook
import { generalTools } from '@/lib/mcp/general'
import { guideTool } from '@/lib/mcp/guide'
import { jobTools } from '@/lib/mcp/jobs'
import { proposalTools } from '@/lib/mcp/proposals'
import { mcpSession } from '@/lib/mcp/session'

export const dynamic = 'force-dynamic'

const tools: Record<string, Tool> = { ...generalTools, ...estimateTools, catalog_search: catalogTool, ...proposalTools, ...jobTools, lve_guide: guideTool }

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Mcp-Protocol-Version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Expose-Headers': 'WWW-Authenticate',
}
const withCors = (r: Response) => {
  Object.entries(CORS).forEach(([k, v]) => r.headers.set(k, v))
  return r
}

export async function POST(req: Request) {
  const ctx = await mcpSession(req)
  if (ctx instanceof Response) return withCors(ctx)
  let body: unknown
  try { body = await req.json() } catch {
    return withCors(Response.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, { status: 400 }))
  }
  // 2025-06-18 dropped JSON-RPC batching: refuse every array (empty ones included) rather than fan out tool calls.
  if (Array.isArray(body)) return withCors(Response.json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Batch requests are not supported' } }, { status: 400 }))
  const out = await handleRpc(body, ctx, tools)
  return withCors(out ? Response.json(out) : new Response(null, { status: 202 }))
}

export const GET = () => withCors(new Response(null, { status: 405, headers: { Allow: 'POST, OPTIONS' } }))
export const OPTIONS = () => withCors(new Response(null, { status: 204 }))
