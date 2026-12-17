'use client'

import { DeleteRecordButton } from '@/components/trash/delete-record-button'
import { useQuery } from '@tanstack/react-query'
import { cn } from 'cn'
import Link from 'next/link'
import { use } from 'react'
import { LoadError } from '@/components/load-error'
import { CustomerJobberDetails, JobberHistory } from '@/components/customer/jobber-details'
import { AddSiteDialog, EditCustomerDialog } from '@/components/customer/local-forms'
import { SpecialCosts } from '@/components/customer/special-costs'
import { RfiCodeField } from '@/components/rfi/rfi-code-dialog'
import { ROW_EDGE, StatusChip } from '@/components/ui/status-chip'
import { CARD_BODY, CARD_ROW, CARD_ROWS, CELL_SUB, EmptyState, PageHead, StudioCard, StudioPage } from '@/components/ui/studio-page'
import { CUSTOMER_GONE, customerKey, fetchCustomer, isLocal, placeCounts, siteAddress } from '@/lib/customers'
import { createClient } from '@/lib/supabase/client'

export default function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const load = useQuery({
    queryKey: customerKey(id), queryFn: () => fetchCustomer(createClient(), id),
    retry: (count, error) => error.message !== CUSTOMER_GONE && count < 3,
  })

  if (!load.data) {
    const gone = load.error?.message === CUSTOMER_GONE
    return (
      <StudioPage>
        <PageHead eyebrow="Customer" title={gone ? 'Customer not found' : 'Customer'} />
        {gone ? <p className="text-sm text-ink-muted max-sm:text-base">{CUSTOMER_GONE}.</p>
          : load.isError ? <LoadError what="the customer" onRetry={() => load.refetch()} /> : <p className="text-sm text-ink-muted max-sm:text-base">Loading…</p>}
      </StudioPage>
    )
  }
  const { customer: c, estimates, jobs } = load.data
  const counts = placeCounts(estimates, jobs).bySite
  const q = `?customer=${c.id}`
  const linkRow = 'flex min-h-11 items-center px-4 font-medium text-ink hover:bg-sunken max-sm:text-base'

  return (
    <StudioPage>
      <PageHead
        eyebrow={<>
          Customer
          <StatusChip tone="navy" className="normal-case tracking-normal">{isLocal(c) ? 'Added here' : 'From Jobber'}</StatusChip>
          {c.is_lead && <StatusChip tone="navy" className="normal-case tracking-normal">Lead</StatusChip>}
          {c.is_archived && <StatusChip tone="todo" className="normal-case tracking-normal">Archived</StatusChip>}
        </>}
        title={c.name || c.company_name || 'Unnamed customer'}
        meta={<>
          {c.company_name && c.name && c.company_name !== c.name && <span className="break-words">{c.company_name}</span>}
          {/* A customer from Jobber lists every contact (in Contacts); one added here has only the two. */}
          {(c.emails as unknown[]).length + (c.phones as unknown[]).length === 0 && <>
            {c.email && <a className="break-all underline" href={`mailto:${c.email}`}>{c.email}</a>}
            {c.phone && <a className="underline" href={`tel:${c.phone}`}>{c.phone}</a>}
          </>}
        </>}
        actions={<>
          {isLocal(c) && <EditCustomerDialog customer={c} />}
          <DeleteRecordButton kind="customer" id={c.id} name={c.name || c.company_name || 'this customer'} inJobber={!isLocal(c)} />
        </>}
      />

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-4 lg:col-span-2">
          <StudioCard title="Sites" count={c.properties.length} actions={<AddSiteDialog customerId={c.id} onCreated={() => {}} />}>
            {c.properties.length === 0 ? <EmptyState>No sites yet.</EmptyState> : (
              <ul className={CARD_ROWS}>
                {c.properties.map((p) => {
                  const n = counts.get(p.id) ?? { openEstimates: 0, activeJobs: 0 }
                  const sub = [p.name, isLocal(p) && 'Added here', p.is_archived && 'Archived'].filter(Boolean).join(' · ')
                  return (
                    <li key={p.id} className={cn(CARD_ROW, 'flex-wrap', p.is_archived && ROW_EDGE.todo)}>
                      <div className="min-w-0 flex-1 basis-48">
                        <Link className="font-semibold break-words text-ink hover:underline max-sm:inline-block max-sm:py-2 max-sm:text-base" href={`/sites/${p.id}`}>{siteAddress(p) || 'No address'}</Link>
                        {sub && <span className={CELL_SUB}>{sub}</span>}
                      </div>
                      <span className="font-mono text-xs whitespace-nowrap text-ink-muted tabular-nums max-sm:text-base">{n.openEstimates} open est. · {n.activeJobs} active</span>
                    </li>
                  )
                })}
              </ul>
            )}
          </StudioCard>
          {!isLocal(c) && (
            <StudioCard title="Jobber history">
              <JobberHistory by={{ customerId: c.id }} />
            </StudioCard>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <StudioCard title="Contacts">
            <div className={cn(CARD_BODY, 'flex flex-col gap-3')}>
              <CustomerJobberDetails c={c} />
              <RfiCodeField customer={c} />
            </div>
          </StudioCard>
          <SpecialCosts by={{ customerId: c.id }} />
          <StudioCard title="Work for this customer">
            <div className={cn(CARD_ROWS, 'text-sm')}>
              <Link className={linkRow} href={`/estimates${q}`}>Estimates for this customer</Link>
              <Link className={linkRow} href={`/jobs${q}`}>Jobs for this customer</Link>
              <Link className={linkRow} href={`/tasks${q}`}>Tasks for this customer</Link>
            </div>
          </StudioCard>
        </div>
      </div>
    </StudioPage>
  )
}
