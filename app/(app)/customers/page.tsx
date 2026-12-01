'use client'

import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { AddCustomerDialog } from '@/components/customer/local-forms'
import { LoadError } from '@/components/load-error'
import { useShowMore } from '@/components/show-more'
import { Input } from '@/components/ui/input'
import { customersListQuery, isLocal, placeCounts, siteAddress } from '@/lib/customers'
import { matchesAll } from '@/lib/search'

export default function CustomersPage() {
  const router = useRouter()
  const load = useQuery(customersListQuery)
  const counts = load.data && placeCounts(load.data.estimates, load.data.jobs).byCustomer
  const [q, setQ] = useState('')
  const [archived, setArchived] = useState(false)
  const rows = load.data?.customers.filter((c) => (archived || !c.is_archived) && matchesAll([
    c.name, c.company_name, c.email, c.phone, ...[c.emails, c.phones].flatMap((list) => (list as unknown[]).flatMap((e) => e && typeof e === 'object' ? Object.values(e).filter((x) => x != null).map(String) : [String(e)])), ...c.properties.map(siteAddress),
  ], q))
  const { shown, more } = useShowMore(rows ?? [], `${q}\0${archived}`)

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">Customers</h1>
        <div className="ml-auto"><AddCustomerDialog onCreated={(id) => router.push(`/customers/${id}`)} /></div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Input type="search" aria-label="Search customers" placeholder="Search…" className="h-9 w-full sm:w-64" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
          Show archived
        </label>
      </div>
      {load.isError && <LoadError what="the customers" onRetry={() => load.refetch()} />}
      {rows && (rows.length === 0 ? (load.data!.customers.length ? <p className="text-sm text-muted-foreground">No customer matches.</p> : 
        <p className="text-sm text-muted-foreground">No customers yet. They come from Jobber (press Sync in Settings), or add one here.</p>
      ) : (
        // A table from tablet width up; on a phone each row is drawn as a card, by CSS alone, like the estimates pipeline.
        <table className="w-full text-sm max-sm:block sm:[&_td]:px-1.5 sm:[&_th]:px-1.5">
          <thead className="max-sm:hidden">
            <tr className="border-b text-left text-muted-foreground">
              <th className="py-1">Name</th><th>Company</th><th className="text-right">Sites</th>
              <th className="text-right">Open estimates</th><th className="text-right">Active jobs</th>
            </tr>
          </thead>
          <tbody className="max-sm:flex max-sm:flex-col max-sm:gap-2">
            {shown.map((c) => {
              const n = counts!.get(c.id) ?? { openEstimates: 0, activeJobs: 0 }
              return (
                <tr key={c.id} className="border-b max-sm:grid max-sm:grid-cols-3 max-sm:gap-x-3 max-sm:gap-y-1 max-sm:rounded-md max-sm:border max-sm:p-3">
                  <td className="py-1 break-words max-sm:col-span-3"><Link className="underline max-sm:inline-block max-sm:py-2" href={`/customers/${c.id}`}>{c.name || c.company_name || 'Unnamed customer'}</Link>
                    {isLocal(c) && <span className="text-muted-foreground"> · Added here</span>}</td>
                  <td className="break-words max-sm:col-span-3 max-sm:text-muted-foreground max-sm:empty:hidden">{c.company_name}</td>
                  <td className="text-right tabular-nums max-sm:text-left max-sm:after:content-['_sites']">{c.properties.filter((p) => !p.is_archived).length}</td>
                  <td className="text-right tabular-nums max-sm:text-left max-sm:after:content-['_open_estimates']">{n.openEstimates}</td>
                  <td className="text-right tabular-nums max-sm:text-left max-sm:after:content-['_active_jobs']">{n.activeJobs}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      ))}
      {more}
    </div>
  )
}
