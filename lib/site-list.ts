// Office only: the Sites page list (site_summaries() RPC), its filters, sorting and grouping. Pure apart from the query.
import { createClient } from '@/lib/supabase/client'

// One row of site_summaries(), which returns them all as one JSON array (so its shape is written out here).
export type SiteSummary = {
  id: string; name: string; street1: string; city: string; province: string; postal_code: string
  customer_id: string; customer_name: string
  open_jobs: number; last_job_on: string | null; device_count: number; warranty_devices: number
  pin_lat: number | null; pin_lng: number | null; checkins: number
}

export const siteSummariesQuery = {
  queryKey: ['site-summaries'],
  queryFn: async () => {
    const { data, error } = await createClient().rpc('site_summaries')
    if (error) throw error
    return data as unknown as SiteSummary[]
  },
}

export const siteTitle = (s: Pick<SiteSummary, 'name' | 'street1'>) => s.name.trim() || s.street1.trim() || 'No address'
export const siteAddressLine = (s: Pick<SiteSummary, 'street1' | 'city' | 'province' | 'postal_code'>) =>
  [s.street1, s.city, [s.province, s.postal_code].filter(Boolean).join(' ')].map((x) => x.trim()).filter(Boolean).join(', ')

export const SITE_CHIPS = {
  open: { label: 'Has an open job', test: (s: SiteSummary) => s.open_jobs > 0 },
  devices: { label: 'Has devices', test: (s: SiteSummary) => s.device_count > 0 },
  warranty: { label: 'Has a device under warranty', test: (s: SiteSummary) => s.warranty_devices > 0 },
  quiet: { label: 'No job in 12 months', test: (s: SiteSummary, today: string) => !s.last_job_on || s.last_job_on < yearBefore(today) },
} as const
export type SiteChip = keyof typeof SITE_CHIPS

// today and the result are YYYY-MM-DD (Phoenix day, as last_job_on).
const yearBefore = (today: string) => `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`

// Every chip must hold; the text matches the name, address or customer, or the site is one the search_sites RPC found
// (job numbers and notes).
export function filterSites(rows: SiteSummary[], f: { text: string; chips: SiteChip[]; today: string; found?: Set<string> }): SiteSummary[] {
  const words = f.text.toLowerCase().split(/\s+/).filter(Boolean)
  return rows.filter((s) => {
    if (!f.chips.every((c) => SITE_CHIPS[c].test(s, f.today))) return false
    if (!words.length || f.found?.has(s.id)) return true
    const hay = [s.name, siteAddressLine(s), s.customer_name ?? ''].join(' ').toLowerCase()
    return words.every((w) => hay.includes(w))
  })
}

export type SiteSort = 'site' | 'customer' | 'address' | 'open_jobs' | 'last_job_on' | 'device_count'
const sortValue: Record<SiteSort, (s: SiteSummary) => string | number> = {
  site: (s) => siteTitle(s).toLowerCase(),
  customer: (s) => (s.customer_name ?? '').toLowerCase(),
  address: (s) => siteAddressLine(s).toLowerCase(),
  open_jobs: (s) => s.open_jobs,
  last_job_on: (s) => s.last_job_on ?? '',
  device_count: (s) => s.device_count,
}
// Ties fall back to the site's title, so the order is stable.
export function sortSites(rows: SiteSummary[], by: SiteSort, desc: boolean): SiteSummary[] {
  const v = sortValue[by]
  return [...rows].sort((a, b) => {
    const x = v(a), y = v(b)
    const c = x < y ? -1 : x > y ? 1 : 0
    return (desc ? -c : c) || siteTitle(a).localeCompare(siteTitle(b))
  })
}

// Customers A to Z, each with its sites in the order given.
export function groupByCustomer(rows: SiteSummary[]): { customerId: string; name: string; sites: SiteSummary[] }[] {
  const groups = new Map<string, { customerId: string; name: string; sites: SiteSummary[] }>()
  for (const s of rows) {
    const g = groups.get(s.customer_id) ?? { customerId: s.customer_id, name: s.customer_name || 'Unnamed customer', sites: [] }
    g.sites.push(s)
    groups.set(s.customer_id, g)
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export const pinned = (rows: SiteSummary[]) => rows.filter((s) => s.pin_lat !== null && s.pin_lng !== null)
