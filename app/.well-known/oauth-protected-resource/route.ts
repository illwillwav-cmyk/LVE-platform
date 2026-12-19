import { protectedResource } from '@/lib/mcp/rpc'

export const dynamic = 'force-dynamic'

export const GET = (req: Request) =>
  Response.json(protectedResource(new URL(req.url).origin), { headers: { 'Access-Control-Allow-Origin': '*' } })
