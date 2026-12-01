'use client'

import { useQuery } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { jobberHistoryQuery, type CustomerRow, type SiteRow } from '@/lib/customers'
import { formatCents } from '@/lib/money'

type Email = { address: string; label?: string; primary?: boolean }
type Phone = { number: string; label?: string; primary?: boolean; sms_allowed?: boolean }
type Field = { label: string; value: string }

export function OpenInJobber({ url }: { url: string }) {
  if (!url) return null
  return (
    <a className="inline-flex items-center gap-1 text-sm underline" href={url} target="_blank" rel="noreferrer">
      Edit in Jobber <ExternalLink className="size-3.5" aria-hidden />
    </a>
  )
}

function CustomFields({ fields }: { fields: Field[] }) {
  if (!fields.length) return null
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
      {fields.map((f, i) => (
        <div key={i} className="contents"><dt className="text-muted-foreground">{f.label}</dt><dd className="break-words">{f.value}</dd></div>
      ))}
    </dl>
  )
}

// Everything Jobber knows about the customer beyond name and the primary contact.
export function CustomerJobberDetails({ c }: { c: CustomerRow }) {
  const emails = c.emails as Email[], phones = c.phones as Phone[]
  const billing = [c.billing_street1, c.billing_street2, c.billing_city, c.billing_province, c.billing_postal_code].filter(Boolean).join(', ')
  const contact = [c.first_name, c.last_name].filter(Boolean).join(' ')
  return (
    <div className="flex flex-col gap-2 text-sm">
      {contact && contact !== c.name && <p>Contact: {contact}</p>}
      {(emails.length > 0 || phones.length > 0) && (
        <ul className="flex flex-col gap-1">
          {emails.map((e) => (
            <li key={e.address} className="break-all">
              <a className="underline" href={`mailto:${e.address}`}>{e.address}</a>
              {e.label && <span className="text-muted-foreground"> · {e.label}</span>}
              {e.primary && emails.length > 1 && <span className="text-muted-foreground"> · primary</span>}
            </li>
          ))}
          {phones.map((p) => (
            <li key={p.number}>
              <a className="underline" href={`tel:${p.number}`}>{p.number}</a>
              {p.label && <span className="text-muted-foreground"> · {p.label}</span>}
              {p.primary && phones.length > 1 && <span className="text-muted-foreground"> · primary</span>}
            </li>
          ))}
        </ul>
      )}
      {billing && <p className="break-words"><span className="text-muted-foreground">Billing address:</span> {billing}</p>}
      {c.lead_source && <p><span className="text-muted-foreground">Lead source:</span> {c.lead_source}</p>}
      {c.tags.length > 0 && <div className="flex flex-wrap gap-1">{c.tags.map((t) => <Badge key={t} variant="secondary">{t}</Badge>)}</div>}
      <CustomFields fields={c.custom_fields as Field[]} />
      <OpenInJobber url={c.jobber_url} />
    </div>
  )
}

export function SiteJobberDetails({ site }: { site: SiteRow }) {
  const fields = site.custom_fields as Field[]
  if (!site.name && !site.is_billing && !fields.length && !site.jobber_url) return null
  return (
    <div className="flex flex-col gap-2 text-sm">
      {site.is_billing && <p className="text-muted-foreground">This is also the billing address.</p>}
      <CustomFields fields={fields} />
      <OpenInJobber url={site.jobber_url} />
    </div>
  )
}

const KIND: Record<string, string> = { request: 'Request', quote: 'Quote', job: 'Job', visit: 'Visit', invoice: 'Invoice' }

// Read only and live: what Jobber holds for this customer or site, newest first. Office only (it shows totals).
export function JobberHistory({ by }: { by: { customerId: string } | { propertyId: string } }) {
  const load = useQuery(jobberHistoryQuery(by))
  if (!load.data) return load.isError ? <p className="text-sm text-muted-foreground">{load.error.message}</p> : <p className="text-sm text-muted-foreground">Loading…</p>
  if (load.data.length === 0) return <p className="text-sm text-muted-foreground">No Jobber history yet.</p>
  return (
    <table className="w-full text-sm max-sm:block sm:[&_td]:px-1.5 sm:[&_th]:px-1.5">
      <thead className="max-sm:hidden">
        <tr className="border-b text-left text-muted-foreground">
          <th className="py-1">Type</th><th>Number</th><th>Title</th><th>Status</th><th className="text-right">Total</th><th className="text-right">Date</th>
        </tr>
      </thead>
      <tbody className="max-sm:flex max-sm:flex-col max-sm:gap-2">
        {load.data.map((h) => (
          <tr key={h.id} className="border-b max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-3 max-sm:gap-y-1 max-sm:rounded-md max-sm:border max-sm:p-3">
            <td className="py-1">{KIND[h.kind] ?? h.kind}</td>
            <td className="font-mono">
              {h.url ? <a className="underline max-sm:inline-block max-sm:py-2" href={h.url} target="_blank" rel="noreferrer">{h.number ? `#${h.number}` : 'Open'}</a> : h.number && `#${h.number}`}
            </td>
            <td className="break-words max-sm:col-span-2 max-sm:font-medium">{h.title}</td>
            <td className="capitalize">{h.status.replaceAll('_', ' ').toLowerCase()}</td>
            <td className="text-right tabular-nums">{h.totalCents === null ? '' : formatCents(h.totalCents)}</td>
            <td className="text-right tabular-nums max-sm:text-muted-foreground">{h.date ? new Date(h.date).toLocaleDateString('en-US') : ''}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
