import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import type { ProposalSnapshot } from '@/lib/proposal'
import { renderProposalPdf } from '@/lib/proposal-pdf'

export const runtime = 'nodejs'
const hidden = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }

// Public, no login: the token is the only input. Reads the stored snapshot as anon and never records a view.
export async function GET(_request: Request, { params }: RouteContext<'/p/[token]/pdf'>) {
  const { token } = await params
  const db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await db.rpc('get_proposal_by_token', { p_token: token })
  if (error) throw error
  if (!data) return new Response(null, { status: 404, headers: hidden })
  const { snapshot } = data as unknown as { snapshot: ProposalSnapshot }
  const pdf = await renderProposalPdf(snapshot)
  return new Response(new Uint8Array(pdf), {
    headers: {
      ...hidden,
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="Proposal ${snapshot.number.replace(/[^\w .-]/g, '')}.pdf"`,
    },
  })
}
