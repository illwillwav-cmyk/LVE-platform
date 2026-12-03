'use client'

import { useQuery } from '@tanstack/react-query'
import { arizonaTime, fetchProposalSignature, signatureKey } from '@/lib/e-signing'
import type { EstimateData } from '@/lib/estimate-data'
import { createClient } from '@/lib/supabase/client'

// "Signed by customer" on the estimate when the shown version's proposal was signed on its link. Signing never
// accepts: the office presses Accept, which starts with the customer's alternates ticked.
export function SignedBanner({ data }: { data: EstimateData }) {
  const { version } = data
  const { data: sig } = useQuery({
    queryKey: signatureKey(version.id),
    queryFn: () => fetchProposalSignature(createClient(), version.id),
    enabled: !!version.locked_at,   // only a sent (so locked) version can have been signed
  })
  if (!sig) return null
  const alts = data.sections.filter((s) => sig.accepted_alternate_ids.includes(s.id)).map((s) => s.name)
  return (
    <section role="status" aria-label="Signed by customer" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-950">
      <b>Signed by customer</b>
      <span className="min-w-0 break-words">
        {[sig.signer_name, sig.signer_title, sig.signer_company].filter(Boolean).join(', ')} on {arizonaTime(sig.signed_at)}.
        {' '}Alternates chosen: {alts.length ? alts.join(', ') : 'none'}.
      </span>
      <a className="flex min-h-11 items-center underline md:min-h-0" href={`/estimates/${data.estimate.id}/signed?version=${version.id}`}>Download signed copy</a>
    </section>
  )
}
