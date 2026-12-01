'use client'

import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { use } from 'react'
import { LoadError } from '@/components/load-error'
import { CustomerJobberDetails, JobberHistory } from '@/components/customer/jobber-details'
import { AddSiteDialog, EditCustomerDialog } from '@/components/customer/local-forms'
import { SpecialCosts } from '@/components/customer/special-costs'
import { Badge } from '@/components/ui/badge'
import { CUSTOMER_GONE, customerKey, fetchCustomer, isLocal, placeCounts, siteAddress } from '@/lib/customers'
import { createClient } from '@/lib/supabase/client'

export default function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const load = useQuery({
    queryKey: customerKey(id), queryFn: () => fetchCustomer(createClient(), id),
    retry: (count, error) => error.message !== CUSTOMER_GONE && count < 3,
  })

  if (!load.data) {
    if (load.error?.message === CUSTOMER_GONE) return <p className="text-sm text-muted-foreground">{CUSTOMER_GONE}.</p>
    return load.isError ? <LoadError what="the customer" onRetry={() => load.refetch()} /> : <p className="text-sm text-muted-foreground">Loading…</p>
  }
  const { customer: c, estimates, jobs } = load.data
  const counts = placeCounts(estimates, jobs).bySite
  const q = `?customer=${c.id}`

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="min-w-0 text-xl font-semibold break-words">{c.name || c.company_name || 'Unnamed customer'}</h1>
          <Badge variant="outline">{isLocal(c) ? 'Added here' : 'From Jobber'}</Badge>
          {c.is_lead && <Badge variant="outline">Lead</Badge>}
          {c.is_archived && <Badge variant="secondary">Archived</Badge>}
          {isLocal(c) && <span className="ml-auto"><EditCustomerDialog customer={c} /></span>}
        </div>
        {c.company_name && c.name && c.company_name !== c.name && <p className="text-sm break-words">{c.company_name}</p>}
        {/* A customer from Jobber lists every contact; one added here has only the two. */}
        {(c.emails as unknown[]).length + (c.phones as unknown[]).length === 0 && (
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {c.email && <a className="break-all underline" href={`mailto:${c.email}`}>{c.email}</a>}
            {c.phone && <a className="underline" href={`tel:${c.phone}`}>{c.phone}</a>}
          </p>
        )}
        <CustomerJobberDetails c={c} />
      </header>

      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold">Sites</h2>
          <div className="ml-auto"><AddSiteDialog customerId={c.id} onCreated={() => {}} /></div>
        </div>
        {c.properties.length === 0 ? (
          <p className="text-sm text-muted-foreground">No sites yet.</p>
        ) : (
          <table className="w-full text-sm max-sm:block sm:[&_td]:px-1.5 sm:[&_th]:px-1.5">
            <thead className="max-sm:hidden">
              <tr className="border-b text-left text-muted-foreground">
                <th className="py-1">Address</th><th className="text-right">Open estimates</th><th className="text-right">Active jobs</th>
              </tr>
            </thead>
            <tbody className="max-sm:flex max-sm:flex-col max-sm:gap-2">
              {c.properties.map((p) => {
                const n = counts.get(p.id) ?? { openEstimates: 0, activeJobs: 0 }
                return (
                  <tr key={p.id} className="border-b max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-3 max-sm:gap-y-1 max-sm:rounded-md max-sm:border max-sm:p-3">
                    <td className="py-1 break-words max-sm:col-span-2">
                      <Link className="underline max-sm:inline-block max-sm:py-2" href={`/sites/${p.id}`}>{siteAddress(p) || 'No address'}</Link>
                      {p.name && <span className="text-muted-foreground"> · {p.name}</span>}
                      {isLocal(p) && <span className="text-muted-foreground"> · Added here</span>}
                      {p.is_archived && <span className="text-muted-foreground"> · Archived</span>}
                    </td>
                    <td className="text-right tabular-nums max-sm:text-left max-sm:after:content-['_open_estimates']">{n.openEstimates}</td>
                    <td className="text-right tabular-nums max-sm:text-left max-sm:after:content-['_active_jobs']">{n.activeJobs}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </section>

      <SpecialCosts by={{ customerId: c.id }} />

      {!isLocal(c) && (
        <section className="flex flex-col gap-2">
          <h2 className="font-semibold">Jobber history</h2>
          <JobberHistory by={{ customerId: c.id }} />
        </section>
      )}

      <div className="flex flex-col gap-1 text-sm">
        <Link className="underline max-sm:py-2" href={`/estimates${q}`}>Estimates for this customer</Link>
        <Link className="underline max-sm:py-2" href={`/jobs${q}`}>Jobs for this customer</Link>
        <Link className="underline max-sm:py-2" href={`/tasks${q}`}>Tasks for this customer</Link>
      </div>
    </div>
  )
}
