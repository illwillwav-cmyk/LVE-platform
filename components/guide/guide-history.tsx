'use client'

// Crew-safe: every published version of a guide, newest first, each with what changed and a link to read it.
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { LoadError } from '@/components/load-error'
import { fetchGuideHistory, guideHistoryKey } from '@/lib/guides'
import { createClient } from '@/lib/supabase/client'

const day = (at: string | null) => (at ? new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : '')

export function GuideHistory({ guideId, shownId }: { guideId: string; shownId: string }) {
  const load = useQuery({ queryKey: guideHistoryKey(guideId), queryFn: () => fetchGuideHistory(createClient(), guideId) })
  if (!load.data) return load.isError ? <LoadError phone what="the history" onRetry={() => load.refetch()} /> : <p className="text-muted-foreground">Loading…</p>
  return (
    <ol className="flex flex-col">
      {load.data.map(({ revision: r, changes }, i) => {
        const who = r.decided_by_name && r.decided_by_name !== r.author_name ? `${r.author_name}, approved by ${r.decided_by_name}` : r.author_name
        const line = [who, day(r.published_at), changes.join(', ')].filter(Boolean).join(' · ')
        return (
          <li key={r.id} className="border-b">
            {r.id === shownId ? <p className="flex min-h-11 items-center break-words font-medium">{line} (shown)</p>
              : <Link href={i === 0 ? `/guides/${guideId}` : `/guides/${guideId}?revision=${r.id}`} className="flex min-h-11 items-center break-words underline">{line}</Link>}
          </li>
        )
      })}
    </ol>
  )
}
