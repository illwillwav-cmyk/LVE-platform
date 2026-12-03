import { signedFileName } from '@/lib/e-signing'
import { loadSignedPdf } from '@/lib/e-signing-server'
import { createAdminClient } from '@/lib/supabase/admin'

export const runtime = 'nodejs'
const hidden = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }

// Public, no login: the signed copy of the proposal behind this link, as stored when it was signed. The token is the only key.
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const found = await loadSignedPdf(createAdminClient(), { token })
  if (!found) return new Response(null, { status: 404, headers: hidden })
  return new Response(found.pdf, {
    headers: { ...hidden, 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${signedFileName(found.number)}"` },
  })
}
