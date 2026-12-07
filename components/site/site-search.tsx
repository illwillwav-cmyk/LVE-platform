'use client'

// Crew-safe: "Search this site", on the tech's Site tab (jobId set) and the office site page. Imports lib/site-search
// and UI only.
import { useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import Link from 'next/link'
import { useId, useState } from 'react'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { CARD_FRAME, CARD_ROWS } from '@/components/ui/studio-page'
import { createClient } from '@/lib/supabase/client'
import { escapeSnippet, hitHref, searchSite, siteSearchKey, type SiteHit } from '@/lib/site-search'

const KIND: Record<string, string> = { note: 'Note', jobber_note: 'Jobber note', device: 'Device', file: 'File' }

export function SiteSearch({ propertyId, customerId, jobId }: { propertyId: string; customerId: string | null; jobId?: string }) {
  const uid = useId()
  const [typed, setTyped] = useState('')
  const [q, setQ] = useState('')
  const phone = !!jobId
  const hits = useQuery({
    queryKey: siteSearchKey(propertyId, q), enabled: q.length >= 2,
    queryFn: () => searchSite(createClient(), propertyId, customerId, q),
  })
  const row = (h: SiteHit) => {
    const href = hitHref(h, { propertyId, jobId })
    const body = (
      <>
        <span className="block font-medium break-words">{h.title}</span>
        {h.snippet ? <span className="block break-words text-ink-muted" dangerouslySetInnerHTML={{ __html: escapeSnippet(h.snippet) }} /> : null}
        <span className="block text-sm text-ink-muted">{KIND[h.kind] ?? h.kind}</span>
      </>
    )
    const cls = phone ? 'block min-h-11 rounded-lg px-2 py-2 hover:bg-muted' : 'block py-2.5 pr-4 pl-[18px] hover:bg-sunken max-sm:text-base'
    if (!href) return <div className={cls}>{body}</div>
    return h.kind === 'file'
      ? <a href={href} target="_blank" rel="noreferrer" className={cls}>{body}</a>
      : <Link href={href} className={cls}>{body}</Link>
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <form role="search" className="flex min-w-0 gap-2" onSubmit={(e) => { e.preventDefault(); setQ(typed.trim()) }}>
        <label htmlFor={`${uid}q`} className="sr-only">Search this site</label>
        <Input id={`${uid}q`} type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search this site: notes, devices, files"
          className={`min-w-0 flex-1 ${phone ? 'h-11 md:text-base' : 'bg-surface pointer-coarse:h-11 max-sm:h-11 max-sm:text-base'}`} enterKeyHint="search" />
        <Button type="submit" variant="outline" className={phone ? 'h-11 px-3 text-base' : ''} aria-label="Search this site">
          <Search className="size-4" aria-hidden />
          <span className="max-[400px]:sr-only">Search</span>
        </Button>
      </form>
      {/* Office: the results sit in a card of hairline rows that shows only while there is a search. */}
      {q.length >= 1 ? (
        <div className={phone ? 'contents' : `${CARD_FRAME} text-sm [&>p]:px-4 [&>p]:py-3 max-sm:[&>p]:text-base`}>
          {q.length === 1 ? <p className="text-ink-muted">Type at least 2 letters.</p> : null}
          {q.length >= 2 ? (
            hits.isError ? <LoadError phone={phone} what="the search" onRetry={() => hits.refetch()} />
              : !hits.data ? <p className="text-ink-muted">Searching…</p>
              : hits.data.length === 0 ? <p className="text-ink-muted">Nothing at this site matches “{q}”.</p>
              : <ul aria-label="Search results" className={phone ? 'flex flex-col divide-y' : CARD_ROWS}>{hits.data.map((h) => <li key={`${h.kind}:${h.id}`}>{row(h)}</li>)}</ul>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

