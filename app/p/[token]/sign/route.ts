import { clientIp, MAX_SIGNATURE_BYTES, readSignFields, SIGN_REFUSALS, signFieldsProblem, type SignatureRow } from '@/lib/e-signing'
import { pngProblem, signingState, SIGNATURES_BUCKET } from '@/lib/e-signing-server'
import { renderProposalPdf } from '@/lib/proposal-pdf'
import { createAdminClient } from '@/lib/supabase/admin'

export const runtime = 'nodejs'

const reply = (status: number, message = '') =>
  Response.json({ message }, { status, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } })
const CLOSED = {
  signed: SIGN_REFUSALS['proposal is already signed'],
  revised: SIGN_REFUSALS['proposal was revised'],
  not_open: SIGN_REFUSALS['proposal is not open'],
  project: SIGN_REFUSALS['a project proposal is not signed online'],
}

// Public, no login: the customer signs the proposal behind this link. The IP address and device come from this
// request, never the form. The drawn signature and the signed copy (rendered here once, from the record this request
// is about to write) are stored with the secret key before sign_proposal runs; it checks both are there and that the
// copy carries its hash and time, and writes the signature row only then. A signature that can't be drawn, or a copy
// that can't be stored, signs nothing; on any refusal both files are removed again. Rate limit: a signed link refuses every later attempt;
// there is no per-minute limit (shortcut: fine for a link only the customer has; add one if links are ever posted).
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (Number(request.headers.get('content-length') ?? 0) > MAX_SIGNATURE_BYTES + 64 * 1024) return reply(413, 'The signature image is too large.')
  const form = await request.formData().catch(() => null)
  if (!form) return reply(400, 'Couldn’t read the form. Reload the page and try again.')
  const f = readSignFields(form)
  const problem = signFieldsProblem(f)
  if (problem) return reply(400, problem)

  const state = await signingState(token)
  if (!state) return reply(404, SIGN_REFUSALS['proposal not found'])
  if (state.closed) return reply(409, CLOSED[state.closed])

  if (f.alternateIds.some((id) => !state.snapshot.alternates.some((a) => a.id === id))) {
    return reply(409, SIGN_REFUSALS['not an alternate of this proposal'])   // before storing anything
  }

  const admin = createAdminClient()
  const bucket = admin.storage.from(SIGNATURES_BUCKET)
  const stored: string[] = []
  const store = async (path: string, bytes: Uint8Array, contentType: string) => {
    const up = await bucket.upload(path, bytes, { contentType })
    if (up.error) console.error('signing upload failed:', up.error.message)
    else stored.push(path)
    return !up.error
  }
  const fail = async (status: number, message: string) => {
    if (stored.length) await bucket.remove(stored)   // a file with no signature row is one nobody finds
    return reply(status, message)
  }

  let png: Buffer | null = null
  let path: string | null = null
  if (!f.typed) {
    const file = form.get('signature')
    if (!(file instanceof Blob) || file.size === 0) return reply(400, SIGN_REFUSALS['signature is required'])
    if (file.size > MAX_SIGNATURE_BYTES) return reply(413, 'The signature image is too large.')
    png = Buffer.from(await file.arrayBuffer())
    const bad = pngProblem(png)
    if (bad) return reply(400, bad)
    path = `${state.proposalId}/${crypto.randomUUID()}.png`
    if (!(await store(path, png, 'image/png'))) return fail(500, 'Couldn’t save your signature. Try again.')
  }

  // the record as sign_proposal will write it (it trims nothing further and keeps each alternate once)
  const sig: SignatureRow = {
    id: '', proposal_id: state.proposalId, proposal_number: state.snapshot.number ?? '',
    signer_name: f.name.trim(), signer_title: f.title.trim(), signer_company: f.company.trim(),
    signature_path: path, signed_pdf_path: `${state.proposalId}/${crypto.randomUUID()}.pdf`, typed: f.typed,
    accepted_alternate_ids: [...new Set(f.alternateIds)], ip: clientIp(request.headers),
    user_agent: (request.headers.get('user-agent') ?? '').slice(0, 1000), snapshot_sha256: state.sha256, signed_at: new Date().toISOString(),
  }
  let pdf: Buffer
  try {
    pdf = await renderProposalPdf(state.snapshot, { sig, png })
  } catch (e) {
    console.error('signed copy render failed:', e instanceof Error ? e.message : e)
    return fail(png ? 400 : 500, png ? 'Couldn’t read your signature. Clear it, draw it again and sign.' : 'Couldn’t sign the proposal. Try again.')
  }
  if (!(await store(sig.signed_pdf_path, pdf, 'application/pdf'))) return fail(500, 'Couldn’t sign the proposal. Try again.')

  const { error } = await admin.rpc('sign_proposal', {
    p_token: token, p_signer_name: sig.signer_name, p_signer_title: sig.signer_title, p_signer_company: sig.signer_company,
    p_alternate_ids: sig.accepted_alternate_ids, p_typed: f.typed, p_signature_path: path as string,
    p_ip: sig.ip, p_user_agent: sig.user_agent,
    p_signed_at: sig.signed_at, p_snapshot_sha256: sig.snapshot_sha256, p_signed_pdf_path: sig.signed_pdf_path,
  })
  if (error) {
    const known = SIGN_REFUSALS[error.message]
    if (!known) console.error('sign_proposal failed:', error.code, error.message)   // never log the token
    return fail(known ? 409 : 500, known ?? 'Couldn’t sign the proposal. Try again.')
  }
  return reply(200)
}
