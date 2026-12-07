'use client'

import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { SiteLogins } from '@/components/vault/site-logins'
import { fetchOfficeSite, officeDetailKey, type OfficeDetailJob } from '@/lib/office-detail'
import { noteLabel } from '@/lib/sites'
import { createClient } from '@/lib/supabase/client'
import { Block, Loaded } from './block'

const NOTES_SHOWN = 5

export function OfficeSite({ job }: { job: OfficeDetailJob }) {
  const q = useQuery({ queryKey: officeDetailKey(job.id, 'site'), queryFn: () => fetchOfficeSite(createClient(), job) })
  return (
    <Block title="Customer and site" href={job.property_id ? `/sites/${job.property_id}` : `/jobs/${job.id}`} linkText="Site in office">
      <Loaded q={q} what="the customer and site">{({ customer, notes }) => (
        <>
          {customer ? (
            <div className="flex flex-col">
              <Link href={`/customers/${customer.id}`} className="flex min-h-11 items-center break-words underline">
                {customer.company_name || customer.name}{customer.company_name && customer.name ? ` (${customer.name})` : ''}
              </Link>
              {customer.phone && <a href={`tel:${customer.phone}`} className="flex min-h-11 items-center underline">{customer.phone}</a>}
              {customer.email && <a href={`mailto:${customer.email}`} className="flex min-h-11 items-center break-all underline">{customer.email}</a>}
            </div>
          ) : <p className="text-ink-muted">No customer linked.</p>}
          <h4 className="font-medium">Site notes</h4>
          {notes.length === 0 ? <p className="text-ink-muted">None.</p> : (
            <ul className="flex flex-col gap-2">
              {notes.slice(0, NOTES_SHOWN).map((n) => (
                <li key={`${n.source}-${n.note.id}`} className="flex flex-col">
                  <span className="text-sm text-ink-muted">{n.source === 'jobber' ? noteLabel(n.note) : n.note.author_name}</span>
                  <span className="break-words whitespace-pre-wrap">{n.note.body}</span>
                </li>
              ))}
              {notes.length > NOTES_SHOWN && <li className="text-ink-muted">{notes.length - NOTES_SHOWN} more on the site page.</li>}
            </ul>
          )}
        </>
      )}</Loaded>
      {/* The vault keeps its own rules: the list and each reveal need the unlock (Face ID / fingerprint) and are logged. */}
      {job.property_id && <SiteLogins propertyId={job.property_id} />}
    </Block>
  )
}
