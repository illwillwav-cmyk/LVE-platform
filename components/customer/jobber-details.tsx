'use client'

import { useQuery } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { EmptyState, TBL, TBL_CELL, TBL_HEAD } from '@/components/ui/studio-page'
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
    <dl className="grid grid-cols-[auto_1fr] gap-x-3.5 gap-y-1.5 text-sm max-sm:text-base">
      {fields.map((f, i) => (
        <div key={i} className="contents"><dt className="text-ink-muted">{f.label}</dt><dd className="break-words">{f.value}</dd></div>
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
    <div className="flex flex-col gap-2 text-sm max-sm:text-base">
      {contact && contact !== c.name && <p>Contact: {contact}</p>}
      {(emails.length > 0 || phones.length > 0) && (
        <ul className="flex flex-col gap-1">
          {emails.map((e) => (
            <li key={e.address} className="break-all">
              <a className="underline" href={`mailto:${e.address}`}>{e.address}</a>
              {e.label && <span className="text-ink-muted"> · {e.label}</span>}
              {e.primary && emails.length > 1 && <span className="text-ink-muted"> · primary</span>}
            </li>
          ))}
          {phones.map((p) => (
            <li key={p.number}>
              <a className="underline" href={`tel:${p.number}`}>{p.number}</a>
              {p.label && <span className="text-ink-muted"> · {p.label}</span>}
              {p.primary && phones.length > 1 && <span className="text-ink-muted"> · primary</span>}
            </li>
          ))}
        </ul>
      )}
      {billing && <p className="break-words"><span className="text-ink-muted">Billing address:</span> {billing}</p>}
      {c.lead_source && <p><span className="text-ink-muted">Lead source:</span> {c.lead_source}</p>}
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
    <div className="flex flex-col gap-2 text-sm max-sm:text-base">
      {site.is_billing && <p className="text-ink-muted">This is also the billing address.</p>}
      <CustomFields fields={fields} />
      <OpenInJobber url={site.jobber_url} />
    </div>
  )
}

const KIND: Record<string, string> = { request: 'Request', quote: 'Quote', job: 'Job', visit: 'Visit', invoice: 'Invoice' }

// Read only and live: what Jobber holds for this customer or site, newest first. Office only (it shows totals).
export function JobberHistory({ by }: { by: { customerId: string } | { propertyId: string } }) {
  const load = useQuery(jobberHistoryQuery(by))
  if (!load.data) return <EmptyState>{load.isError ? load.error.message : 'Loading…'}</EmptyState>
  if (load.data.length === 0) return <EmptyState>No Jobber history yet.</EmptyState>
  return (
    <div className="overflow-x-auto">
      <table className={TBL}>
        <thead>
          <tr>
            <th className={TBL_HEAD}>Number · Title</th><th className={TBL_HEAD}>Type</th><th className={TBL_HEAD}>Status</th>
            <th className={`${TBL_HEAD} text-right`}>Total</th><th className={`${TBL_HEAD} text-right`}>Date</th>
          </tr>
        </thead>
        <tbody>
          {load.data.map((h) => (
            <tr key={h.id}>
              <td className={`${TBL_CELL} min-w-48 break-words`}>
                <span className="font-mono text-xs font-semibold max-sm:text-base">
                  {h.url ? <a className="underline max-sm:inline-block max-sm:py-2" href={h.url} target="_blank" rel="noreferrer">{h.number ? `#${h.number}` : 'Open'}</a> : h.number && `#${h.number}`}
                </span>
                <span className="block font-medium text-ink">{h.title}</span>
              </td>
              <td className={TBL_CELL}>{KIND[h.kind] ?? h.kind}</td>
              <td className={`${TBL_CELL} whitespace-nowrap capitalize`}>{h.status.replaceAll('_', ' ').toLowerCase()}</td>
              <td className={`${TBL_CELL} text-right whitespace-nowrap tabular-nums`}>{h.totalCents === null ? '' : formatCents(h.totalCents)}</td>
              <td className={`${TBL_CELL} text-right whitespace-nowrap text-ink-muted tabular-nums`}>{h.date ? new Date(h.date).toLocaleDateString('en-US') : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
