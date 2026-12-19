import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'

export type McpCtx = { db: SupabaseClient<Database>; userId: string; origin: string }

const json = (status: number, message: string, headers: Record<string, string> = {}) =>
  Response.json({ jsonrpc: '2.0', id: null, error: { code: -32001, message } }, { status, headers })

/** The person behind a bearer token, as a client that acts as them (row-level security decides everything), or a refusal. */
export async function mcpSession(req: Request): Promise<McpCtx | Response> {
  const origin = new URL(req.url).origin
  const auth = req.headers.get('authorization') ?? ''
  const token = /^Bearer\s+(.+)$/i.exec(auth)?.[1]
  if (!token) {
    return json(401, 'Sign in required.', { 'WWW-Authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"` })
  }
  const db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false },
  })
  // getUser asks the auth server, so a banned person's unexpired token fails here.
  const { data, error } = await db.auth.getUser(token)
  if (error || !data.user) {
    return json(401, 'Invalid or expired token.', { 'WWW-Authenticate': `Bearer error="invalid_token", resource_metadata="${origin}/.well-known/oauth-protected-resource"` })
  }
  const { data: profile, error: perr } = await db.from('profiles').select('role').eq('id', data.user.id).maybeSingle()
  if (perr) return json(500, 'Profile lookup failed.')
  if (profile?.role !== 'office' || data.user.app_metadata?.must_change_password) return json(403, 'The LVE connector is for the office.')
  return { db, userId: data.user.id, origin }
}
