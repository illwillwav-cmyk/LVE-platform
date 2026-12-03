'use client'

import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense } from 'react'
import { FolderGroups } from '@/components/guide/folder-groups'
import { GuideList } from '@/components/guide/guide-list'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { meQuery } from '@/components/tech/check-in-card'
import { Input } from '@/components/ui/input'
import { fetchGuideCards, fetchOpenQueueCount, fetchSubmissions, filterGuides, GUIDE_CATEGORIES, guideCardsKey, openQueueCountKey, parseGuideFilter, searchGuides, submissionsKey, type GuideCard }
  from '@/lib/guides'
import { createClient } from '@/lib/supabase/client'

const chip = 'inline-flex min-h-11 items-center rounded-full border px-3 hover:bg-muted aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground'

// Not searching: the guides in folders. A search shows its hits flat, each with its folder.
function Folders({ cards, me }: { cards: GuideCard[]; me: string | null }) {
  if (cards.length === 0) return <GuideList cards={cards} />
  return (
    <FolderGroups items={cards} storageKey={me && `lve.guide.folders.${me}`} label="Folders">
      {(items) => <GuideList cards={items} />}
    </FolderGroups>
  )
}

function Library() {
  const router = useRouter()
  const params = useSearchParams()
  const { q, category, tag } = parseGuideFilter(params)
  // The library's address with one part of the filter changed and the rest kept.
  const href = (key: 'q' | 'category' | 'tag', value: string | null) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    return next.size ? `/guides?${next}` : '/guides'
  }
  const cards = useQuery({ queryKey: guideCardsKey, queryFn: () => fetchGuideCards(createClient()) })
  const hits = useQuery({ queryKey: ['guides', 'search', q], queryFn: () => searchGuides(createClient(), q), enabled: !!q })
  // The leads' count of guides waiting for approval. Anyone else reads only their own submissions, so is never asked.
  const { data: me } = useQuery(meQuery)
  const { data: role } = useQuery({ queryKey: ['me', 'role', me], enabled: !!me, staleTime: Infinity, queryFn: async () => {
    const { data, error } = await createClient().from('profiles').select('role').eq('id', me!).maybeSingle()
    if (error) throw error
    return data?.role ?? null
  } })
  const lead = role === 'office' || role === 'supervisor'
  const waiting = useQuery({ queryKey: submissionsKey, queryFn: () => fetchSubmissions(createClient()), enabled: lead, refetchInterval: 15_000 })
  const fromField = useQuery({ queryKey: openQueueCountKey, queryFn: () => fetchOpenQueueCount(createClient()), enabled: lead, refetchInterval: 15_000 })

  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-xl font-semibold">Field guide</h1>
      <div className="flex flex-wrap gap-2">
        <Link href="/guides/new" className="flex h-11 items-center rounded-lg bg-primary px-4 font-medium text-primary-foreground">New guide</Link>
        <Link href="/guides/mine" className="flex h-11 items-center rounded-lg border px-4 font-medium hover:bg-muted">My drafts</Link>
        {lead && (
          <Link href="/guides/review" className="flex h-11 items-center rounded-lg border px-4 font-medium hover:bg-muted">
            Waiting for approval{waiting.data ? ` (${waiting.data.length})` : ''}
          </Link>
        )}
        {lead && (
          <Link href="/guides/field" className="flex h-11 items-center rounded-lg border px-4 font-medium hover:bg-muted">
            From the field{fromField.data !== undefined ? ` (${fromField.data})` : ''}
          </Link>
        )}
      </div>
      <form role="search" className="flex gap-2" onSubmit={(e) => {
        e.preventDefault()
        router.push(href('q', String(new FormData(e.currentTarget).get('q') ?? '').trim() || null))
      }}>
        <Input key={q} name="q" type="search" defaultValue={q} aria-label="Search the field guide" placeholder="Search guides" className="h-11 text-base md:text-base" />
        <Button type="submit" className="h-11 px-4 text-base">Search</Button>
      </form>
      <div role="group" aria-label="Categories" className="flex flex-wrap gap-2">
        <Link href={href('category', null)} aria-current={category === null ? 'page' : undefined} className={chip}>All</Link>
        {GUIDE_CATEGORIES.map((c) => (
          <Link key={c.id} href={href('category', c.id)} aria-current={category === c.id ? 'page' : undefined} className={chip}>{c.label}</Link>
        ))}
      </div>
      {tag && (
        <p className="flex flex-wrap items-center gap-2">
          Tag #{tag}
          <Link href={href('tag', null)} className="inline-flex min-h-11 items-center underline">Show every tag</Link>
        </p>
      )}
      {cards.isError || hits.isError
        ? <LoadError phone what={cards.isError ? 'the guides' : 'the search'} onRetry={() => (cards.isError ? cards.refetch() : hits.refetch())} />
        : !cards.data || (q && !hits.data) ? <p className="text-muted-foreground">Loading…</p>
        : q ? <GuideList cards={filterGuides(cards.data, { category, tag, ids: hits.data! })} showFolder />
        : <Folders cards={filterGuides(cards.data, { category, tag, ids: null })} me={me ?? null} />}
    </div>
  )
}

export default function GuidesPage() {
  // The filter is in the query string, which a prerendered page only has in the browser.
  return <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}><Library /></Suspense>
}
