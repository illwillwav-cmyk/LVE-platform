'use client'

import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { statusText } from '@/components/guide/status-banner'
import { LoadError } from '@/components/load-error'
import { meQuery } from '@/components/tech/check-in-card'
import { fetchMyDrafts } from '@/lib/guides'
import { createClient } from '@/lib/supabase/client'

const when = (at: number) => new Date(at).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

export default function MyDraftsPage() {
  const { data: me } = useQuery(meQuery)
  const load = useQuery({ queryKey: ['guides', 'mine', me], queryFn: () => fetchMyDrafts(createClient(), me!), enabled: !!me })
  return (
    <div className="flex flex-col gap-3 text-base">
      <h1 className="text-xl font-semibold">My drafts</h1>
      {load.isError ? <LoadError phone what="your drafts" onRetry={() => load.refetch()} />
        : !load.data ? <p className="text-muted-foreground">Loading…</p>
        : load.data.length === 0 ? <p className="text-muted-foreground">Nothing in progress. Start a guide, or suggest an edit on one.</p>
        : (
          <ul className="flex flex-col">
            {load.data.map((r) => (
              <li key={r.id} className="border-b">
                <Link href={`/guides/edit/${r.id}`} className="flex min-h-11 flex-col py-3 hover:bg-muted">
                  <span className="text-lg font-semibold break-words">{r.title || 'Untitled guide'}</span>
                  <span className="break-words text-muted-foreground">{statusText(r)}</span>
                  {/* shortcut: a version has no updated_at; its last move (or its start) stands in for its last change. */}
                  <span className="text-muted-foreground">{when([r.created_at, r.submitted_at, r.decided_at].filter((t) => t !== null).map((t) => new Date(t).getTime()).reduce((a, b) => Math.max(a, b)))}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      <Link href="/guides/new" className="flex min-h-11 items-center self-start underline">New guide</Link>
    </div>
  )
}
