'use client'

import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { AddCustomerDialog } from '@/components/customer/local-forms'
import { LoadError } from '@/components/load-error'
import { useShowMore } from '@/components/show-more'
import { Input } from '@/components/ui/input'
import { CELL_SUB, CHIP_FILTER, EmptyState, PageHead, StudioCard, StudioPage, TBL, TBL_CELL, TBL_HEAD } from '@/components/ui/studio-page'
import { customersListQuery, isLocal, placeCounts, siteAddress } from '@/lib/customers'
import { matchesAll } from '@/lib/search'

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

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
    <StudioPage>
      <PageHead eyebrow="People and places" title="Customers" actions={<AddCustomerDialog onCreated={(id) => router.push(`/customers/${id}`)} />} />
      <div className="flex flex-wrap items-center gap-2">
        <Input type="search" aria-label="Search customers" placeholder="Search…" className="h-9 w-full bg-surface sm:w-64 pointer-coarse:h-11" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="button" aria-pressed={archived} onClick={() => setArchived(!archived)} className={CHIP_FILTER}>Show archived</button>
      </div>
      {load.isError && <LoadError what="the customers" onRetry={() => load.refetch()} />}
      {rows && (
        <StudioCard title="Customers" count={rows.length}>
          {rows.length === 0 ? (
            <EmptyState>{load.data!.customers.length ? 'No customer matches.' : 'No customers yet. They come from Jobber (press Sync in Settings), or add one here.'}</EmptyState>
          ) : (
            <div className="overflow-x-auto">
              <table className={TBL}>
                <thead className="max-sm:hidden">
                  <tr>
                    <th className={TBL_HEAD}>Customer</th><th className={`${TBL_HEAD} text-right`}>Sites</th>
                    <th className={`${TBL_HEAD} text-right`}>Open estimates</th><th className={`${TBL_HEAD} text-right`}>Active jobs</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((c) => {
                    const n = counts!.get(c.id) ?? { openEstimates: 0, activeJobs: 0 }
                    const sites = c.properties.filter((p) => !p.is_archived).length
                    const sub = [c.company_name, isLocal(c) && 'Added here'].filter(Boolean).join(' · ')
                    return (
                      <tr key={c.id}>
                        <td className={`${TBL_CELL} break-words`}>
                          <Link className="font-semibold text-ink hover:underline max-sm:inline-block max-sm:py-2" href={`/customers/${c.id}`}>{c.name || c.company_name || 'Unnamed customer'}</Link>
                          {sub && <span className={CELL_SUB}>{sub}</span>}
                          {/* On a phone the count columns fold into this line. */}
                          <span className={`${CELL_SUB} sm:hidden`}>
                            {plural(sites, 'site', 'sites')} · {plural(n.openEstimates, 'open estimate', 'open estimates')} · {plural(n.activeJobs, 'active job', 'active jobs')}
                          </span>
                        </td>
                        <td className={`${TBL_CELL} text-right tabular-nums max-sm:hidden`}>{sites}</td>
                        <td className={`${TBL_CELL} text-right tabular-nums max-sm:hidden`}>{n.openEstimates}</td>
                        <td className={`${TBL_CELL} text-right tabular-nums max-sm:hidden`}>{n.activeJobs}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          {more && <div className="border-t border-line2 p-2">{more}</div>}
        </StudioCard>
      )}
    </StudioPage>
  )
}
