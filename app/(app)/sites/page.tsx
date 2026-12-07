'use client'

import { useQuery } from '@tanstack/react-query'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { use, useEffect, useMemo, useState } from 'react'
import { LoadError } from '@/components/load-error'
import { Input } from '@/components/ui/input'
import { ROW_EDGE, StatusChip } from '@/components/ui/status-chip'
import {
  CARD_BODY, CARD_PILL, CARD_ROWS, CELL_SUB, CHIP_BAR, CHIP_FILTER, EmptyState, PageHead, SEG, SEG_TAB, StudioCard, StudioPage,
} from '@/components/ui/studio-page'
import { phoenixDay } from '@/lib/special-costs'
import {
  filterSites, groupByCustomer, pinned, SITE_CHIPS, siteAddressLine, siteSummariesQuery, siteTitle, sortSites,
  type SiteChip, type SiteSort, type SiteSummary,
} from '@/lib/site-list'
import { createClient } from '@/lib/supabase/client'

// Leaflet is fetched only when the Map tab opens, and never rendered on the server.
const SitesMap = dynamic(() => import('@/components/site/sites-map'), {
  ssr: false,
  loading: () => <p className="text-sm text-ink-muted">Loading the map…</p>,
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
// Site and Customer share the first column (a 2-line cell), as in the mockup's tables.
const grid = 'sm:grid sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1.5fr)_5rem_6.5rem_4.5rem] sm:gap-3 sm:items-center'
const sortClass = 'text-left hover:text-ink pointer-coarse:min-h-11'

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
          className={`flex flex-col gap-0.5 py-3 pr-4 pl-[18px] text-[13px] hover:bg-sunken max-sm:text-base sm:py-2.5 ${grid}`}>
          <span className="min-w-0">
            <span className="block font-semibold break-words text-ink">{siteTitle(s)}</span>
            <span className={`${CELL_SUB} break-words`}>{s.customer_name}</span>
          </span>
          <span className="break-words text-ink2">{siteAddressLine(s)}</span>
          <span className="tabular-nums sm:text-right"><span className="sm:hidden">Open jobs: </span>{s.open_jobs}</span>
          <span className="tabular-nums"><span className="sm:hidden">Last job: </span>{s.last_job_on ?? '—'}</span>
          <span className="tabular-nums sm:text-right"><span className="sm:hidden">Devices: </span>{s.device_count}</span>
          {m && (
            <span className={`${CELL_SUB} break-words sm:col-span-5`}>
              <span className="font-medium text-ink2">{m.matched}</span>{m.snippet ? `: ${m.snippet}` : ''}
            </span>
          )}
        </Link>
      </li>
    )
  }
  const list = (rows: SiteSummary[]) => <ul className={CARD_ROWS}>{rows.map(row)}</ul>
  const noPin = shown.length - mapSites.length
  const sortButton = (by: SiteSort, label: string, className = '') => (
    <button key={by} type="button" onClick={() => sortBy(by)} className={`${sortClass} ${className}`}
      aria-label={`Sort by ${label}`} aria-pressed={sort.by === by}>
      {label}{sort.by === by ? (sort.desc ? ' ↓' : ' ↑') : ''}
    </button>
  )

  return (
    <StudioPage>
      <PageHead eyebrow="People and places" title="Sites" actions={
        <div role="tablist" aria-label="Sites view" className={SEG}>
          {(['list', 'map'] as const).map((v) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} className={SEG_TAB} onClick={() => openView(v)}>
              {v === 'list' ? 'List' : 'Map'}
            </button>
          ))}
        </div>
      } />
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <Input type="search" aria-label="Search sites" placeholder="Job number, address, customer, or a note…"
          className="h-11 w-full bg-surface text-base sm:w-96 md:h-9 md:text-sm pointer-coarse:h-11" value={text} onChange={(e) => setText(e.target.value)} />
        {/* The chips scroll sideways inside their own bar on a phone, never the page. */}
        <div className={`${CHIP_BAR} -mx-1 px-1 pb-1`} role="group" aria-label="Quick filters">
          {(Object.keys(SITE_CHIPS) as SiteChip[]).map((c) => (
            <button key={c} type="button" aria-pressed={chips.includes(c)} className={CHIP_FILTER} onClick={() => toggleChip(c)}>
              {SITE_CHIPS[c].label}
            </button>
          ))}
          {view === 'list' && (
            <button type="button" aria-pressed={grouped} className={CHIP_FILTER} onClick={() => setGrouped((g) => !g)}>
              Group by customer
            </button>
          )}
        </div>
      </div>
      {load.isError && <LoadError what="the sites" onRetry={() => load.refetch()} />}
      {search.isError && <LoadError what="the job and note matches" onRetry={() => search.refetch()} />}
      {!load.data && !load.isError && <p className="text-sm text-ink-muted max-sm:text-base">Loading…</p>}

      {load.data && view === 'map' && (
        <StudioCard title="Map">
          <div className={`${CARD_BODY} flex flex-col gap-3`}>
            <p className="text-sm text-ink-muted max-sm:text-base">
              {mapSites.length} site{mapSites.length === 1 ? '' : 's'} on the map.
              {noPin > 0 && ` ${noPin} site${noPin === 1 ? ' has' : 's have'} no pin yet (no check-in).`}
            </p>
            <SitesMap sites={mapSites} />
          </div>
        </StudioCard>
      )}

      {load.data && view === 'list' && (
        <>
          <StudioCard title="Sites" count={`${shown.length} of ${load.data.length}`}>
            {shown.length === 0 ? <EmptyState>No site matches.</EmptyState> : (
              <>
                <div className={`hidden border-b border-line py-[9px] pr-4 pl-[18px] text-[11.5px] font-medium text-ink-muted ${grid}`}>
                  <span className="flex gap-2">{sortButton('site', 'Site')}<span aria-hidden>·</span>{sortButton('customer', 'Customer')}</span>
                  {sortButton('address', 'Address')}
                  {sortButton('open_jobs', 'Open jobs', 'sm:text-right')}
                  {sortButton('last_job_on', 'Last job')}
                  {sortButton('device_count', 'Devices', 'sm:text-right')}
                </div>
                {/* On a phone the sort is a picker, since the header row is hidden. */}
                <label className="flex items-center gap-2 border-b border-line2 px-4 py-2 text-base sm:hidden">
                  Sort
                  <select className="h-11 flex-1 rounded-lg border border-line bg-surface px-2 text-base" value={`${sort.by}:${sort.desc ? 'desc' : 'asc'}`}
                    onChange={(e) => { const [by, d] = e.target.value.split(':'); setSort({ by: by as SiteSort, desc: d === 'desc' }) }}>
                    {columns.flatMap(([by, label]) => [
                      <option key={`${by}:asc`} value={`${by}:asc`}>{label}, low to high</option>,
                      <option key={`${by}:desc`} value={`${by}:desc`}>{label}, high to low</option>,
                    ])}
                  </select>
                </label>
                {grouped ? groupByCustomer(shown).map((g) => (
                  <details key={g.customerId} open className="border-b border-line2 last:border-b-0">
                    <summary className="flex min-h-11 cursor-pointer items-center gap-2 bg-sunken px-4 text-[13px] font-semibold text-ink max-sm:text-base md:min-h-9">
                      {g.name} <span className={CARD_PILL}>{g.sites.length}</span>
                    </summary>
                    {list(g.sites)}
                  </details>
                )) : list(shown)}
              </>
            )}
          </StudioCard>
          {archivedMatches.length > 0 && (
            <StudioCard title="Archived sites" count={archivedMatches.length}>
              <ul className={CARD_ROWS}>
                {archivedMatches.map((m) => (
                  <li key={m.property_id} className={ROW_EDGE.todo}>
                    <Link href={rowHref(m.property_id, m, jobberBySiteNum)} className="flex flex-col gap-0.5 py-2.5 pr-4 pl-[18px] text-[13px] hover:bg-sunken max-sm:text-base">
                      <span className="flex flex-wrap items-center gap-2 font-semibold break-words text-ink">
                        {m.address || 'No address'} <StatusChip tone="todo">Archived</StatusChip>
                      </span>
                      <span className={`${CELL_SUB} break-words`}>{m.customer_name}</span>
                      <span className={`${CELL_SUB} break-words`}><span className="font-medium text-ink2">{m.matched}</span>{m.snippet ? `: ${m.snippet}` : ''}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </StudioCard>
          )}
        </>
      )}
    </StudioPage>
  )
}
