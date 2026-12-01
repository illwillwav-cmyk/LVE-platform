import { createClient } from '@/lib/supabase/server'

// Called by the proposal page after it mounts. A logged-in app user looking at their own link is not a view.
export async function POST(_request: Request, { params }: RouteContext<'/p/[token]/viewed'>) {
  const { token } = await params
  const db = await createClient()
  const { data } = await db.auth.getClaims()
  // With no session this client is anon; an unknown token changes nothing and gets the same reply.
  if (!data?.claims) {
    const { error } = await db.rpc('mark_proposal_viewed', { p_token: token })
    if (error) console.error('mark_proposal_viewed failed:', error.code, error.message) // never log the token
  }
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } })
}
