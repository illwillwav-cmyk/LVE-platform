'use client'
// Office: open service calls. Agreements and Monitoring tabs come with the second part of service.

import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { use } from 'react'
import { LoadError } from '@/components/load-error'
import { NewServiceCallButton } from '@/components/service/service-call-dialog'
import { Badge } from '@/components/ui/badge'
import { phoenixDay } from '@/lib/az-clock'
import { formatDayShort } from '@/lib/home'
import { jobLabel } from '@/lib/job-common'
import { formatShortTime } from '@/lib/schedule'
import { BILLING_LABELS, fetchServiceCalls, serviceCallsKey, type ServiceBilling } from '@/lib/service-calls'
import { createClient } from '@/lib/supabase/client'

export default function ServicePage({ searchParams }: { searchParams: Promise<{ new?: string; customer?: string; site?: string }> }) {
  const q = use(searchParams)
  const load = useQuery({ queryKey: serviceCallsKey, queryFn: () => fetchServiceCalls(createClient()), refetchInterval: 60_000 })

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">Service calls</h1>
        {/* ?new=call opens the dialog, filled from a site page or a completed job's flow bar */}
        <NewServiceCallButton area="office" defaultOpen={q.new === 'call'} customerId={q.customer ?? null} propertyId={q.site ?? null} />
      </div>
      {load.isError && <LoadError what="the service calls" onRetry={() => load.refetch()} />}
      {load.data && (load.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">No open service calls.</p>
      ) : (
        <ul className="flex flex-col divide-y rounded-lg border text-sm">
          {load.data.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
              <Link className="min-h-11 content-center font-mono underline sm:min-h-0" href={`/jobs/${c.id}`}>{jobLabel(c.job_number, null)}</Link>
              <span className="min-w-0 flex-1 basis-48 break-words font-medium">{c.title}</span>
              <span className="min-w-0 basis-full break-words text-muted-foreground sm:basis-auto">{[c.customer_name, c.site_address].filter(Boolean).join(' · ')}</span>
              <span className="text-muted-foreground">
                {c.nextVisit ? `${formatDayShort(phoenixDay(new Date(c.nextVisit)))} ${formatShortTime(c.nextVisit)}` : 'Not scheduled'}
              </span>
              {c.service_billing && <Badge variant="outline">{BILLING_LABELS[c.service_billing as ServiceBilling]}</Badge>}
            </li>
          ))}
        </ul>
      ))}
    </div>
  )
}
