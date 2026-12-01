'use client'

import { useQuery } from '@tanstack/react-query'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { use, useEffect, useMemo, useState } from 'react'
import { LoadError } from '@/components/load-error'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { phoenixDay } from '@/lib/special-costs'
import {
  filterSites, groupByCustomer, pinned, SITE_CHIPS, siteAddressLine, siteSummariesQuery, siteTitle, sortSites,
  type SiteChip, type SiteSort, type SiteSummary,
} from '@/lib/site-list'
import { createClient } from '@/lib/supabase/client'

// Leaflet is fetched only when the Map tab opens, and never rendered on the server.
const SitesMap = dynamic(() => import('@/components/site/sites-map'), {
  ssr: false,
  loading: () => <p className="text-sm text-muted-foreground">Loading the map…</p>,
})

const jobNum = (matched: string) => {
  const m = /^job #(\d+)$/.exec(matched)
  return m ? Number(m[1]) : null
}
type Match = { property_id: string; matched: string; snippet: string; address: string; customer_name: string; is_archived: boolean }

// A search match opens the Jobber job page for a Jobber job #N on that same site (LVE and Jobber numbers overlap), Notes for a note match, History for an LVE job #N, else the site's first tab.
const rowHref = (id: string, m: Match | undefined, jobberBySiteNum: Map<string, string>) => {
  if (!m) return `/sites/${id}`
  const n = jobNum(m.matched)
  const jobberId = n === null ? undefined : jobberBySiteNum.get(`${id}:${n}`)
  if (jobberId) return `/jobber-jobs/${jobberId}`
  return `/sites/${id}${m.matched === 'note' ? '?tab=notes' : m.matched.startsWith('job #') ? '?tab=history' : ''}`
}

const columns: [SiteSort, string][] = [
  ['site', 'Site'], ['customer', 'Customer'], ['address', 'Address'], ['open_jobs', 'Open jobs'], ['last_job_on', 'Last job'], ['device_count', 'Devices'],
]
const grid = 'sm:grid sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.5fr)_5rem_6.5rem_4.5rem] sm:gap-3'
const chipClass = 'min-h-11 shrink-0 rounded-full md:min-h-8'

export default function SitesPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const router = useRouter()
  const pathname = usePathname()
  const [view, setView] = useState(use(searchParams).view === 'map' ? 'map' : 'list')
  const openView = (v: 'list' | 'map') => {
    setView(v)
    router.replace(v === 'map' ? `${pathname}?view=map` : pathname, { scroll: false })
  }
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 300)
    return () => clearTimeout(t)
  }, [text])
  const [chips, setChips] = useState<SiteChip[]>([])
  const [sort, setSort] = useState<{ by: SiteSort; desc: boolean }>({ by: 'site', desc: false })
  const [grouped, setGrouped] = useState(false)
  const [today] = useState(() => phoenixDay(new Date()))

  const load = useQuery(siteSummariesQuery)
  // Job numbers and notes are matched by the database (search_sites), as before; names and addresses here.
  const search = useQuery({
    queryKey: ['search-sites', q],
    enabled: q.length >= 2,
    queryFn: async () => {
      const db = createClient()
      const { data, error } = await db.rpc('search_sites', { q })
      if (error) throw error
      const nums = [...new Set(data.map((r) => jobNum(r.matched)).filter((n): n is number => n !== null))]
      const jobberBySiteNum = new Map<string, string>()
      if (nums.length > 0) {
        const jj = await db.from('jobber_jobs').select('id, job_number, property_id').in('job_number', nums)
        if (!jj.error) jj.data.forEach((row) => jobberBySiteNum.set(`${row.property_id}:${row.job_number}`, row.id))
      }
      return { matches: new Map<string, Match>(data.map((r) => [r.property_id, r])), jobberBySiteNum }
    },
  })
  const matches = q.length >= 2 ? search.data?.matches : undefined
  const jobberBySiteNum = search.data?.jobberBySiteNum ?? new Map<string, string>()

  const shown = useMemo(() => sortSites(
    filterSites(load.data ?? [], { text: q, chips, today, found: new Set(matches?.keys()) }), sort.by, sort.desc,
  ), [load.data, q, chips, today, matches, sort])
  // Archived sites aren't listed, but a job number or note can still find them.
  const listed = new Set((load.data ?? []).map((s) => s.id))
  const archivedMatches = [...(matches?.values() ?? [])].filter((m) => !listed.has(m.property_id))
  const mapSites = useMemo(() => pinned(shown), [shown])

  const toggleChip = (c: SiteChip) => setChips((cs) => (cs.includes(c) ? cs.filter((x) => x !== c) : [...cs, c]))
  const sortBy = (by: SiteSort) => setSort((s) => ({ by, desc: s.by === by ? !s.desc : by === 'open_jobs' || by === 'device_count' || by === 'last_job_on' }))

  const row = (s: SiteSummary) => {
    const m = matches?.get(s.id)
    return (
      <li key={s.id}>
        <Link href={rowHref(s.id, m, jobberBySiteNum)}
          className={`flex flex-col gap-0.5 px-3 py-3 hover:bg-muted sm:py-2 ${grid}`}>
          <span className="font-medium break-words">{siteTitle(s)}</span>
          <span className="text-sm break-words text-muted-foreground sm:text-foreground">{s.customer_name}</span>
          <span className="text-sm break-words">{siteAddressLine(s)}</span>
          <span className="text-sm tabular-nums sm:text-right"><span className="sm:hidden">Open jobs: </span>{s.open_jobs}</span>
          <span className="text-sm tabular-nums"><span className="sm:hidden">Last job: </span>{s.last_job_on ?? '—'}</span>
          <span className="text-sm tabular-nums sm:text-right"><span className="sm:hidden">Devices: </span>{s.device_count}</span>
          {m && (
            <span className="text-sm break-words sm:col-span-6">
              <span className="font-medium">{m.matched}</span>{m.snippet ? `: ${m.snippet}` : ''}
            </span>
          )}
        </Link>
      </li>
    )
  }
  const list = (rows: SiteSummary[]) => <ul className="flex flex-col divide-y">{rows.map(row)}</ul>
  const noPin = shown.length - mapSites.length

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">Sites</h1>
        <div role="tablist" aria-label="Sites view" className="ml-auto flex gap-1 rounded-md border p-0.5">
          {(['list', 'map'] as const).map((v) => (
            <Button key={v} role="tab" aria-selected={view === v} size="sm" variant={view === v ? 'default' : 'ghost'}
              className="min-h-11 md:min-h-8" onClick={() => openView(v)}>
              {v === 'list' ? 'List' : 'Map'}
            </Button>
          ))}
        </div>
      </div>
      <Input type="search" aria-label="Search sites" placeholder="Job number, address, customer, or a note…"
        className="h-11 w-full text-base sm:w-96 md:h-9 md:text-sm" value={text} onChange={(e) => setText(e.target.value)} />
      {/* The chips scroll sideways inside their own bar on a phone, never the page. */}
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Quick filters">
        {(Object.keys(SITE_CHIPS) as SiteChip[]).map((c) => (
          <Button key={c} size="sm" variant={chips.includes(c) ? 'default' : 'outline'} aria-pressed={chips.includes(c)}
            className={chipClass} onClick={() => toggleChip(c)}>
            {SITE_CHIPS[c].label}
          </Button>
        ))}
        {view === 'list' && (
          <Button size="sm" variant={grouped ? 'default' : 'outline'} aria-pressed={grouped} className={chipClass} onClick={() => setGrouped((g) => !g)}>
            Group by customer
          </Button>
        )}
      </div>
      {load.isError && <LoadError what="the sites" onRetry={() => load.refetch()} />}
      {search.isError && <LoadError what="the job and note matches" onRetry={() => search.refetch()} />}
      {!load.data && !load.isError && <p className="text-sm text-muted-foreground">Loading…</p>}

      {load.data && view === 'map' && (
        <>
          <p className="text-sm text-muted-foreground">
            {mapSites.length} site{mapSites.length === 1 ? '' : 's'} on the map.
            {noPin > 0 && ` ${noPin} site${noPin === 1 ? ' has' : 's have'} no pin yet (no check-in).`}
          </p>
          <SitesMap sites={mapSites} />
        </>
      )}

      {load.data && view === 'list' && (
        <>
          <p className="text-sm text-muted-foreground">{shown.length} of {load.data.length} sites</p>
          {shown.length === 0 ? <p className="text-sm text-muted-foreground">No site matches.</p> : (
            <div className="rounded-md border">
              <div className={`hidden border-b px-3 py-1.5 text-sm text-muted-foreground ${grid}`}>
                {columns.map(([by, label]) => (
                  <button key={by} type="button" onClick={() => sortBy(by)}
                    className={`text-left hover:text-foreground ${by === 'open_jobs' || by === 'device_count' ? 'sm:text-right' : ''}`}
                    aria-label={`Sort by ${label}`} aria-pressed={sort.by === by}>
                    {label}{sort.by === by ? (sort.desc ? ' ↓' : ' ↑') : ''}
                  </button>
                ))}
              </div>
              {/* On a phone the sort is a picker, since the header row is hidden. */}
              <label className="flex items-center gap-2 border-b px-3 py-2 text-sm sm:hidden">
                Sort
                <select className="h-11 flex-1 rounded-md border bg-background px-2 text-base" value={`${sort.by}:${sort.desc ? 'desc' : 'asc'}`}
                  onChange={(e) => { const [by, d] = e.target.value.split(':'); setSort({ by: by as SiteSort, desc: d === 'desc' }) }}>
                  {columns.flatMap(([by, label]) => [
                    <option key={`${by}:asc`} value={`${by}:asc`}>{label}, low to high</option>,
                    <option key={`${by}:desc`} value={`${by}:desc`}>{label}, high to low</option>,
                  ])}
                </select>
              </label>
              {grouped ? groupByCustomer(shown).map((g) => (
                <details key={g.customerId} open className="border-b last:border-b-0">
                  <summary className="flex min-h-11 cursor-pointer items-center gap-2 bg-muted/40 px-3 font-medium md:min-h-9">
                    {g.name} <Badge variant="secondary">{g.sites.length}</Badge>
                  </summary>
                  {list(g.sites)}
                </details>
              )) : list(shown)}
            </div>
          )}
          {archivedMatches.length > 0 && (
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-medium">Archived sites</h2>
              <ul className="flex flex-col divide-y rounded-md border">
                {archivedMatches.map((m) => (
                  <li key={m.property_id}>
                    <Link href={rowHref(m.property_id, m, jobberBySiteNum)} className="flex flex-col gap-0.5 px-3 py-2 hover:bg-muted">
                      <span className="flex flex-wrap items-center gap-2 font-medium break-words">
                        {m.address || 'No address'} <Badge variant="secondary">Archived</Badge>
                      </span>
                      <span className="text-sm text-muted-foreground break-words">{m.customer_name}</span>
                      <span className="text-sm break-words"><span className="font-medium">{m.matched}</span>{m.snippet ? `: ${m.snippet}` : ''}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  )
}
