import { createClient } from '@supabase/supabase-js'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import { ProposalView } from '@/components/estimate/proposal-view'
import type { Database } from '@/lib/database.types'
import type { ProposalSnapshot } from '@/lib/proposal'
import { MarkViewed } from './mark-viewed'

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
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-2 bg-white p-0 pb-[env(safe-area-inset-bottom)] text-neutral-900 sm:gap-4 sm:p-4">
      {superseded && (
        <p role="status" className="mx-3 mt-3 rounded-md border sm:mx-0 sm:mt-0 border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          This proposal has been replaced by a newer version. Please use the latest link you were sent.
        </p>
      )}
      <a className="self-end px-3 py-3 text-sm underline sm:px-0 sm:py-0" href={`/p/${token}/pdf`}>Download PDF</a>
      <ProposalView snapshot={snapshot} />
      <MarkViewed token={token} />
    </main>
  )
}
