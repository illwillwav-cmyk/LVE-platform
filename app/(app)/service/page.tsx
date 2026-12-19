'use client'
// Office: open service calls. Agreements and Monitoring tabs come with the second part of service.

import { useQuery } from '@tanstack/react-query'
import { cn } from 'cn'
import Link from 'next/link'
import { use } from 'react'
import { LoadError } from '@/components/load-error'
import { NewServiceCallButton } from '@/components/service/service-call-dialog'
import { MonoId, ROW_EDGE, StatusChip } from '@/components/ui/status-chip'
import { CARD_ROW, CARD_ROWS, CELL_SUB, EmptyState, PageHead, StudioCard, StudioPage } from '@/components/ui/studio-page'
import { phoenixDay } from '@/lib/az-clock'
import { formatDayShort } from '@/lib/home'
import { jobLabel } from '@/lib/job-common'
import { formatShortTime } from '@/lib/schedule'
import { BILLING_LABELS, fetchServiceCalls, serviceCallsKey, visitedLabel, type ServiceBilling } from '@/lib/service-calls'
import { createClient } from '@/lib/supabase/client'

export default function ServicePage({ searchParams }: { searchParams: Promise<{ new?: string; customer?: string; site?: string }> }) {
  const q = use(searchParams)
  const load = useQuery({ queryKey: serviceCallsKey, queryFn: () => fetchServiceCalls(createClient()), refetchInterval: 60_000 })

  return (
    <StudioPage>
      <PageHead eyebrow="Open calls" title="Service calls" actions={
        // ?new=call opens the dialog, filled from a site page or a completed job's flow bar
        <NewServiceCallButton area="office" defaultOpen={q.new === 'call'} customerId={q.customer ?? null} propertyId={q.site ?? null} className="h-8 text-sm max-sm:text-base" />
      } />
      {load.isError && <LoadError what="the service calls" onRetry={() => load.refetch()} />}
      {load.data && (
        <StudioCard title="Open service calls" count={load.data.length}>
          {load.data.length === 0 ? <EmptyState>No open service calls.</EmptyState> : (
            <ul className={cn(CARD_ROWS, 'text-sm max-sm:text-base')}>
              {load.data.map((c) => (
                <li key={c.id} className={cn(CARD_ROW, 'flex-wrap', ROW_EDGE[c.nextVisit ? 'scheduled' : c.lastVisit ? 'review' : 'todo'])}>
                  <Link className="flex items-center hover:opacity-80 max-lg:min-h-11 pointer-coarse:min-h-11" href={`/jobs/${c.id}`}><MonoId className="max-sm:text-base">{jobLabel(c.job_number, null)}</MonoId></Link>
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="font-semibold break-words text-ink">{c.title}</p>
                    <p className={`${CELL_SUB} break-words`}>{[c.customer_name, c.site_address].filter(Boolean).join(' · ')}</p>
                  </div>
                  {c.service_billing && <StatusChip tone="navy" className="max-sm:text-base">{BILLING_LABELS[c.service_billing as ServiceBilling]}</StatusChip>}
                  <span className="text-xs whitespace-nowrap text-ink-muted max-sm:text-base">
                    {c.nextVisit ? `${formatDayShort(phoenixDay(new Date(c.nextVisit)))} ${formatShortTime(c.nextVisit)}`
                      : c.lastVisit ? visitedLabel(c.lastVisit) : 'Not scheduled'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </StudioCard>
      )}
    </StudioPage>
  )
}
