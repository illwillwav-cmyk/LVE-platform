// E-signing proposals: the pure parts shared by the customer's signing form, the signing route, the signed PDF and the
// office. Office and public only (on the lib/tech.test.ts money wall): a signature carries the customer's chosen alternates.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import type { ProposalSnapshot } from '@/lib/proposal'

export type SignatureRow = Database['public']['Tables']['proposal_signatures']['Row']
export const MAX_SIGNATURE_BYTES = 500 * 1024
export const MAX_TEXT = 200
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface SignFields { name: string; title: string; company: string; alternateIds: string[]; typed: boolean; agreed: boolean }

// The form's own checks, run in the browser and again by the route (sign_proposal checks them a third time).
export function signFieldsProblem(f: SignFields): string | null {
  if (!f.name.trim()) return 'Enter your full name.'
  if (f.name.trim().length > MAX_TEXT) return `Your name can be at most ${MAX_TEXT} characters.`
  if (f.title.trim().length > MAX_TEXT) return `The title can be at most ${MAX_TEXT} characters.`
  if (f.company.trim().length > MAX_TEXT) return `The company can be at most ${MAX_TEXT} characters.`
  if (f.alternateIds.length > 100 || f.alternateIds.some((id) => !UUID.test(id))) return 'One of the options is not on this proposal.'
  if (!f.agreed) return 'Tick the box to agree to this proposal and its terms.'
  return null
}

export function readSignFields(form: FormData): SignFields {
  const text = (k: string) => String(form.get(k) ?? '')
  return {
    name: text('name'), title: text('title'), company: text('company'),
    alternateIds: form.getAll('alternate').map(String), typed: text('typed') === 'yes', agreed: text('agree') === 'yes',
  }
}

// The 8-byte PNG signature: a file that only claims image/png is refused.
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
export const isPng = (b: Uint8Array) => b.length > PNG.length && PNG.every((x, i) => b[i] === x)

// The visitor's address as the host saw it. Netlify sets x-nf-client-connection-ip itself; elsewhere the first
// x-forwarded-for hop is the client. Read from the request on the server, never from the form.
export function clientIp(h: Headers): string {
  const ip = h.get('x-nf-client-connection-ip') || h.get('x-forwarded-for')?.split(',')[0] || h.get('x-real-ip') || ''
  return ip.trim().slice(0, 100)
}

// sign_proposal's refusals, in the customer's words.
export const SIGN_REFUSALS: Record<string, string> = {
  'proposal not found': 'This proposal link is not valid.',
  'proposal was revised': 'This proposal has been replaced by a newer version, so it can’t be signed. Please use the latest link you were sent.',
  'proposal is not open': 'This proposal is no longer open for signing. Please contact us.',
  'a project proposal is not signed online': 'This proposal can’t be signed online. Please contact us to accept it.',
  'proposal is already signed': 'This proposal has already been signed.',
  'name is required': 'Enter your full name.',
  'too long': `Names, titles and companies can be at most ${MAX_TEXT} characters.`,
  'not an alternate of this proposal': 'One of the options is not on this proposal. Reload the page and try again.',
  'signature is required': 'Draw your signature, or tick Use my typed name as signature.',
}

// What a proposal is worth with the ticked alternates, as the proposal prices them (alternates are listed without
// prices when the proposal hides them; then the total stays the base total).
export function totalWithAlternates(s: ProposalSnapshot, ids: string[]): number {
  return s.totalCents + s.alternates.filter((a) => ids.includes(a.id)).reduce((t, a) => t + (a.priceCents ?? 0), 0)
}

export const arizonaTime = (iso: string) =>
  `${new Date(iso).toLocaleString('en-US', { timeZone: 'America/Phoenix', dateStyle: 'medium', timeStyle: 'short' })} Arizona time`

export const signedLine = (sig: Pick<SignatureRow, 'signer_name' | 'signed_at'>) =>
  `Signed by ${sig.signer_name} on ${new Date(sig.signed_at).toLocaleDateString('en-US', { timeZone: 'America/Phoenix', dateStyle: 'medium' })}`

// The last page of the signed PDF: who signed what, when and from where, and the fingerprint of what they saw.
export function signatureRecordRows(sig: SignatureRow, s: ProposalSnapshot): [string, string][] {
  const alts = s.alternates.filter((a) => sig.accepted_alternate_ids.includes(a.id)).map((a) => a.name)
  return [
    ['Signer', sig.signer_name],
    ['Title', sig.signer_title || '—'],
    ['Company', sig.signer_company || '—'],
    ['Signature', sig.typed ? 'Typed name' : 'Drawn'],
    ['Alternates chosen', alts.length ? alts.join(', ') : 'None'],
    ['Signed', arizonaTime(sig.signed_at)],
    ['IP address', sig.ip || 'Not recorded'],
    ['Device', sig.user_agent || 'Not recorded'],
    ['Proposal', `${sig.proposal_number} (number and version)`],
    ['SHA-256 of the proposal as sent', sig.snapshot_sha256],
  ]
}

export const signedFileName = (number: string) => `Signed proposal ${number.replace(/[^\w .-]/g, '')}.pdf`

// The office's read of a version's signature (RLS: office only), or null when its proposal is not signed.
export const signatureKey = (versionId: string) => ['proposal-signature', versionId] as const
export async function fetchProposalSignature(db: SupabaseClient<Database>, versionId: string): Promise<SignatureRow | null> {
  const { data, error } = await db.from('proposal_signatures').select('*, proposal:proposals!inner(version_id)')
    .eq('proposal.version_id', versionId).maybeSingle()
  if (error) throw error
  if (!data) return null
  const { proposal, ...sig } = data
  void proposal   // only filtered on
  return sig
}
