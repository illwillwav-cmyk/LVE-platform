import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { rfiFileName, type RfiAnswers, type RfiSnapshot } from '@/lib/rfi'
import { renderRfiPdf } from '@/lib/rfi-pdf'
import { createAdminClient } from '@/lib/supabase/admin'

export const runtime = 'nodejs'
const hidden = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }

// Public, no login: the token is the only input. The blank form while sent, the answered copy once answered, both
// from the stored snapshot; never records a view.
export async function GET(_request: Request, { params }: RouteContext<'/r/[token]/pdf'>) {
  const { token } = await params
  const db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await db.rpc('get_rfi_by_token', { p_token: token })
  if (error) throw error
  if (!data) return new Response(null, { status: 404, headers: hidden })
  const r = data as unknown as { snapshot: RfiSnapshot; status: string; answers: RfiAnswers | null; answered_name: string | null; answered_at: string | null }
  let answered
  if (r.status === 'answered') {
    // The customer's own email goes on their copy, as on the office copy; get_rfi_by_token leaves it out so the page never holds it.
    const { data: row, error: e } = await createAdminClient().from('rfis').select('answered_email').eq('token', token).maybeSingle()
    if (e) throw e
    answered = { answers: r.answers ?? {}, name: r.answered_name ?? '', email: row?.answered_email ?? '', at: r.answered_at ?? '' }
  }
  const pdf = await renderRfiPdf(r.snapshot, { answered })
  const name = rfiFileName(r.snapshot.number ?? '', r.snapshot.subject)
  return new Response(new Uint8Array(pdf), {
    headers: {
      ...hidden,
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
    },
  })
}
