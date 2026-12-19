// Server only. Reads for the customer's link (with the secret key, matched by the link's token exactly as
// get_proposal_by_token matches it) and for the office (with the caller's own session, so row-level security applies).
import { createHash } from 'node:crypto'
import { inflateSync } from 'node:zlib'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { isPng, type SignatureRow } from '@/lib/e-signing'
import type { ProposalSnapshot } from '@/lib/proposal'
import { createAdminClient } from '@/lib/supabase/admin'

type Db = SupabaseClient<Database>
export const SIGNATURES_BUCKET = 'proposal-signatures'

// A drawn signature must be a whole PNG of at most 4 million pixels (a pad is about 2700 × 540 on a phone) before
// anything stores or draws it: the PDF renderer inflates every pixel, so a few hundred KB could otherwise claim
// gigabytes. The pixel data is inflated here with a ceiling of exactly what the header says it holds.
// shortcut: checks the header and the pixel data's size, not each row's filter byte (the signing-time PDF render
// catches those); decode and re-encode with sharp if it ever becomes a direct dependency.
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }
export function pngProblem(b: Uint8Array): string | null {
  const bad = 'The signature must be a PNG image.'
  if (!isPng(b) || b.length < 33) return bad
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const type = (at: number) => String.fromCharCode(...b.subarray(at, at + 4))
  if (type(12) !== 'IHDR') return bad
  const [w, h, depth, color, interlace] = [v.getUint32(16), v.getUint32(20), b[24], b[25], b[28]]
  if (!w || !h || !CHANNELS[color] || ![1, 2, 4, 8, 16].includes(depth) || interlace !== 0) return bad
  if (w > 4000 || h > 1500 || w * h > 4_000_000) return 'The signature image is too large.'
  const idat: Uint8Array[] = []
  let at = 8, ended = false
  while (!ended && at + 12 <= b.length) {
    const len = v.getUint32(at)
    if (at + 12 + len > b.length) return bad
    if (type(at + 4) === 'IDAT') idat.push(b.subarray(at + 8, at + 8 + len))
    ended = type(at + 4) === 'IEND'
    at += 12 + len
  }
  const size = h * (1 + Math.ceil((w * CHANNELS[color] * depth) / 8))
  try {
    if (!ended || inflateSync(Buffer.concat(idat), { maxOutputLength: size }).length !== size) return bad
  } catch {
    return bad   // not deflate, or more pixel data than the header allows
  }
  return null
}

export type SigningState = {
  proposalId: string
  snapshot: ProposalSnapshot
  sha256: string   // of the snapshot's jsonb text, as sign_proposal takes it
  signature: Pick<SignatureRow, 'signer_name' | 'signed_at'> | null
  // why it can't be signed now; null = it can
  closed: null | 'signed' | 'revised' | 'not_open' | 'project'
}

// get_proposal_by_token shows nothing once the estimate is hidden (in the Trash, or under something that is);
// the secret key skips the row rules, so this is the check for it.
async function linkLive(db: Db, token: string) {
  const { data, error } = await db.rpc('get_proposal_by_token', { p_token: token })
  if (error) throw error
  return data != null
}

// The page's and the route's first look. sign_proposal checks all of it again under the estimate's row lock.
export async function signingState(token: string): Promise<SigningState | null> {
  const db = createAdminClient()
  const { data: p, error } = await db.from('proposals')
    .select('id, version_id, snapshot, text:snapshot::text, version:estimate_versions!inner(locked_at), signature:proposal_signatures(signer_name, signed_at)')
    .eq('token', token).not('sent_at', 'is', null).not('version.locked_at', 'is', null).maybeSingle()
  if (error) throw error
  if (!p || !(await linkLive(db, token))) return null
  const { data: est, error: e2 } = await db.from('estimates').select('status, is_project').eq('current_version_id', p.version_id).maybeSingle()
  if (e2) throw e2
  const closed = p.signature ? 'signed' : !est ? 'revised' : est.is_project ? 'project' : !['sent', 'viewed'].includes(est.status) ? 'not_open' : null
  return {
    proposalId: p.id, snapshot: p.snapshot as unknown as ProposalSnapshot, sha256: createHash('sha256').update(p.text as string, 'utf8').digest('hex'),
    signature: p.signature, closed,
  }
}

// The signed copy stored at signing, or null when there is no signed proposal to match.
export async function loadSignedPdf(db: Db, match: { token: string } | { versionId: string }):
  Promise<{ pdf: Blob; number: string; estimateId: string } | null> {
  const q = db.from('proposals')
    .select('token, version:estimate_versions!inner(locked_at, estimate_id), signature:proposal_signatures!inner(proposal_number, signed_pdf_path)')
    .not('sent_at', 'is', null).not('version.locked_at', 'is', null)
  const { data, error } = await ('token' in match ? q.eq('token', match.token) : q.eq('version_id', match.versionId)).maybeSingle()
  if (error) throw error
  if (!data?.signature || !data.token || !(await linkLive(db, data.token))) return null
  const file = await db.storage.from(SIGNATURES_BUCKET).download(data.signature.signed_pdf_path)
  if (file.error) throw file.error
  return { pdf: file.data, number: data.signature.proposal_number, estimateId: data.version.estimate_id }
}
