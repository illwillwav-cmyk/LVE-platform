import { ForbiddenError, requireOffice } from '@/lib/auth'
import { buildRfiSnapshot, rfiFileName, type RfiAnswers, type RfiSnapshot } from '@/lib/rfi'
import { fetchRfiParent } from '@/lib/rfi-parent'
import { renderRfiPdf } from '@/lib/rfi-pdf'

// Office only: a draft renders from the live row (marked DRAFT); a sent or answered RFI from what the customer saw.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  let supabase
  try {
    ;({ supabase } = await requireOffice())
  } catch (e) {
    if (e instanceof ForbiddenError) return new Response('Forbidden', { status: 403 })
    throw e
  }
  const { id } = await params
  const { data: row, error } = await supabase.from('rfis').select('*').eq('id', id).maybeSingle()
  if (error?.code === '22P02' || (!error && !row)) return new Response('Not found', { status: 404 })
  if (error) throw error
  let snapshot: RfiSnapshot
  if (row!.status === 'draft' || !row!.snapshot) {
    const parent = await fetchRfiParent(supabase, row!)
    snapshot = buildRfiSnapshot(row!, parent?.customerLine ?? '')
  } else {
    snapshot = row!.snapshot as unknown as RfiSnapshot
  }
  const answered = row!.status === 'answered'
    ? { answers: (row!.answers ?? {}) as unknown as RfiAnswers, name: row!.answered_name ?? '', email: row!.answered_email ?? '', at: row!.answered_at ?? '' }
    : undefined
  const pdf = await renderRfiPdf(snapshot, { draft: row!.status === 'draft', answered })
  const name = rfiFileName(snapshot.number ?? row!.number ?? 'DRAFT', snapshot.subject)
  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      // Preview PDF asks for inline so the browser shows it in the new tab instead of saving it.
      'Content-Disposition': `${new URL(request.url).searchParams.has('inline') ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
      'Cache-Control': 'no-store',
    },
  })
}
