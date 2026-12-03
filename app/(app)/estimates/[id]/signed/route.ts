import { ForbiddenError, requireOffice } from '@/lib/auth'
import { signedFileName } from '@/lib/e-signing'
import { loadSignedPdf } from '@/lib/e-signing-server'

export const runtime = 'nodejs'
const notFound = () => new Response('Not found', { status: 404 })

// Office only: the signed copy of this estimate's proposal for ?version=, as stored when it was signed, read with the caller's own session.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  let supabase
  try {
    ;({ supabase } = await requireOffice())
  } catch (e) {
    if (e instanceof ForbiddenError) return new Response('Forbidden', { status: 403 })
    throw e
  }
  const { id } = await params
  const versionId = new URL(request.url).searchParams.get('version') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(versionId)) return notFound()
  const found = await loadSignedPdf(supabase, { versionId })
  if (!found || found.estimateId !== id) return notFound()
  return new Response(found.pdf, {
    headers: { 'Cache-Control': 'no-store', 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${signedFileName(found.number)}"` },
  })
}
