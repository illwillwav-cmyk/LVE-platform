import { createClient } from '@supabase/supabase-js'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import { ProposalView } from '@/components/estimate/proposal-view'
import type { Database } from '@/lib/database.types'
import { signedLine } from '@/lib/e-signing'
import { signingState } from '@/lib/e-signing-server'
import type { ProposalSnapshot } from '@/lib/proposal'
import { MarkViewed } from './mark-viewed'
import { SignForm } from './sign-form'

// The token in the URL is the only key: keep it out of search engines and other sites' Referer headers.
export const metadata: Metadata = { title: 'Proposal', robots: { index: false, follow: false }, referrer: 'no-referrer' }

// Public, no login. Reads only the stored snapshot through get_proposal_by_token; this GET never records a view.
export default async function ProposalPage({ params }: PageProps<'/p/[token]'>) {
  await connection() // rendered per request, so the response is no-store
  const { token } = await params
  // A publishable-key client with no session: the page reads as anon whoever opens it.
  const db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await db.rpc('get_proposal_by_token', { p_token: token })
  if (error) throw error
  if (!data) notFound()
  const { snapshot, superseded } = data as unknown as { snapshot: ProposalSnapshot; superseded: boolean }
  const signing = await signingState(token)
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-2 bg-white p-0 pb-[env(safe-area-inset-bottom)] text-neutral-900 sm:gap-4 sm:p-4">
      {superseded && (
        <p role="status" className="mx-3 mt-3 rounded-md border sm:mx-0 sm:mt-0 border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          This proposal has been replaced by a newer version. Please use the latest link you were sent.
        </p>
      )}
      <a className="self-end px-3 py-3 text-sm underline sm:px-0 sm:py-0" href={`/p/${token}/pdf`}>Download PDF</a>
      <ProposalView snapshot={snapshot} />
      {/* a project proposal is accepted by talking to the office; a revised one already says so at the top */}
      {signing && signing.closed !== 'project' && signing.closed !== 'revised' && (
        <section aria-label="Agreement" className="mx-3 mb-6 flex flex-col gap-3 border-t pt-4 sm:mx-8">
          <h2 className="text-lg font-semibold">Agreement</h2>
          {signing.signature ? (
            <>
              <p role="status" className="text-base">{signedLine(signing.signature)}</p>
              <a className="flex h-11 items-center self-start rounded-md border px-4 text-base underline" href={`/p/${token}/signed`}>Download signed copy</a>
            </>
          ) : signing.closed === 'not_open' ? (
            <p className="text-base">This proposal is no longer open for signing. Please contact us.</p>
          ) : (
            <>
              {/* spec: the terms in full right where the customer agrees to them */}
              {snapshot.terms.trim() && <p className="text-base break-words whitespace-pre-wrap">{snapshot.terms}</p>}
              <p className="text-base">By signing you accept this proposal as shown above{snapshot.terms.trim() ? ' and these terms' : ''}.</p>
              <SignForm token={token} snapshot={snapshot} />
            </>
          )}
        </section>
      )}
      <MarkViewed token={token} />
    </main>
  )
}
