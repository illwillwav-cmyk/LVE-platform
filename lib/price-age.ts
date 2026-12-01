// Office-only price-age rules and the "Request new pricing" vendor emails. Never import from /my or /field (lib/tech.test.ts).
import { formatCents } from '@/lib/money'
import { mailtoLink } from '@/lib/po-cost'

export const REQUEST_QUIET_DAYS = 14 // after asking a vendor, an item stops nagging for this long

const DAY = 86_400_000
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Phoenix', year: 'numeric', month: '2-digit', day: '2-digit' })
const shortFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Phoenix', month: 'short', day: 'numeric' })
const daysSince = (iso: string, today: Date) => Math.max(0, Math.floor((today.getTime() - new Date(iso).getTime()) / DAY))

export interface PriceAgeItem {
  id: string
  unit_cost_cents: number
  cost_updated_at: string
  price_check_days: number | null
}
export interface PriceAgeVendorPrice {
  item_id: string
  supplier_id: string
  unit_cost_cents: number
  vendor_part_number: string | null
  updated_at: string
  price_requested_at: string | null
}

export interface PriceAge {
  ageDays: number
  old: boolean // older than the item's (or the company's) check period
  source: 'vendor' | 'item'
  requestedAt: string | null // the latest pricing request to any of its vendors
  requestedRecently: boolean // asked within 14 days: show "Asked Nov 30", don't nag
}

// The newest vendor price dates the item; with no vendor prices, its own cost does.
export function priceAge(item: PriceAgeItem, vendorPrices: PriceAgeVendorPrice[], settingsDays: number, today: Date): PriceAge {
  const mine = vendorPrices.filter((p) => p.item_id === item.id)
  const later = (a: string | null, b: string | null) => (!b || (a && Date.parse(a) >= Date.parse(b)) ? a : b)
  const newest = mine.reduce<string | null>((a, p) => later(a, p.updated_at), null)
  const requestedAt = mine.reduce<string | null>((a, p) => later(a, p.price_requested_at), null)
  const ageDays = daysSince(newest ?? item.cost_updated_at, today)
  return {
    ageDays,
    old: ageDays > (item.price_check_days ?? settingsDays),
    source: newest ? 'vendor' : 'item',
    requestedAt,
    requestedRecently: requestedAt !== null && daysSince(requestedAt, today) < REQUEST_QUIET_DAYS,
  }
}

// Every item's price age, by item id (vendor prices grouped once, not searched per item).
export function priceAges(items: PriceAgeItem[], vendorPrices: PriceAgeVendorPrice[], settingsDays: number, today: Date) {
  const byItem = new Map<string, PriceAgeVendorPrice[]>()
  for (const p of vendorPrices) byItem.set(p.item_id, [...(byItem.get(p.item_id) ?? []), p])
  return new Map(items.map((i) => [i.id, priceAge(i, byItem.get(i.id) ?? [], settingsDays, today)]))
}

// Old and not asked about lately: counts in "Prices to check".
export const needsCheck = (a: PriceAge) => a.old && !a.requestedRecently

// "today", "12 days old", "4 months old", "2 years old"
export function ageLabel(days: number): string {
  if (days < 1) return 'today'
  const [n, unit] = days < 60 ? [days, 'day'] : days < 730 ? [Math.floor(days / 30.44), 'month'] : [Math.floor(days / 365.25), 'year']
  return `${n} ${unit}${n === 1 ? '' : 's'} old`
}

export const askedLabel = (iso: string) => `Asked ${shortFmt.format(new Date(iso))}`

export interface PricingRequestItem {
  id: string
  name: string
  description: string
  manufacturer: string
  part_number: string
}
export interface PricingRequestEmail {
  supplierId: string
  supplierName: string
  mailto: string
  itemIds: string[]
  part: number   // 1-based; a long list is split over several emails
  parts: number
}

// Mail apps and browsers drop or cut a mailto much past 2,000 characters, so each email's link stays under this.
export const MAILTO_LIMIT = 1800

// One email per vendor listing every vendor price it holds for the given items (the caller passes the items to check),
// split into several when the link would pass MAILTO_LIMIT. An item with no vendor price has no one to ask and is left out.
// A vendor with no email gets a mailto with no address.
export function pricingRequestEmails(
  items: PricingRequestItem[],
  vendorPrices: PriceAgeVendorPrice[],
  suppliers: { id: string; name: string; email: string | null }[],
  company: { company_name: string },
): PricingRequestEmail[] {
  const byId = new Map(items.map((i) => [i.id, i]))
  const company_name = company.company_name.trim()
  const flat = (x: string) => x.replace(/\s+/g, ' ').trim()
  return suppliers.flatMap((s) => {
    const rows = vendorPrices
      .filter((p) => p.supplier_id === s.id && byId.has(p.item_id))
      .map((p) => ({ p, item: byId.get(p.item_id)! }))
      .sort((a, b) => (a.item.manufacturer + a.item.part_number).localeCompare(b.item.manufacturer + b.item.part_number))
    if (!rows.length) return []
    const to = s.email?.trim() ?? ''
    const lines = rows.map(({ p, item }) => {
      const part = p.vendor_part_number && p.vendor_part_number !== item.part_number
        ? `${item.part_number} (${p.vendor_part_number})` : item.part_number
      const what = item.description.trim() || item.name
      return `${[item.manufacturer, part, what].map(flat).filter(Boolean).join(' · ')} · ${formatCents(Number(p.unit_cost_cents))} as of ${dayFmt.format(new Date(p.updated_at))}`
    })
    // \r\n, which mailto bodies need (encoded %0D%0A)
    const link = (chunk: string[], part: number, parts: number) => mailtoLink(to,
      `Pricing request from ${company_name}${parts > 1 ? ` (${part} of ${parts})` : ''}`,
      ['Hello,', '', 'Could you send current pricing for these items? Our last price and its date are shown.', '', ...chunk, '',
        'Thank you,', company_name].join('\r\n'))
    // Greedy: as many lines as fit (measured with a "(9 of 9)" subject); a single line over the limit still gets its own email.
    const chunks: number[][] = []
    for (let i = 0; i < lines.length; i++) {
      const cur = chunks.at(-1)
      if (cur && link([...cur, i].map((j) => lines[j]), 99, 99).length <= MAILTO_LIMIT) cur.push(i)
      else chunks.push([i])
    }
    return chunks.map((c, k) => ({
      supplierId: s.id,
      supplierName: s.name,
      mailto: link(c.map((j) => lines[j]), k + 1, chunks.length),
      itemIds: c.map((j) => rows[j].item.id),
      part: k + 1,
      parts: chunks.length,
    }))
  })
}
