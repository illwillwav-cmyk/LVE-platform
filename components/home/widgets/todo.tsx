'use client'
// Office home widget: Waiting on you (was To do, "Needs you today"). Problems have their own card when it is on the
// dashboard; without it they stay here, so a saved layout never loses them.
import { useMutation, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useState } from 'react'
import { toast } from 'sonner'
import { cn } from 'cn'
import { PlaceholderRows } from '@/components/home/widgets/placeholder-rows'
import { useOfficeHome } from '@/components/home/widgets/use-office-home'
import { LoadError } from '@/components/load-error'
import { useNow } from '@/components/tech/check-in-card'
import { Button, buttonVariants } from '@/components/ui/button'
import { CARD_BAR, CARD_BODY, CARD_FRAME, CARD_HEAD, CARD_PILL } from '@/components/ui/studio-page'
import { agoLabel, HOME_CAP, officeHomeKey, officeHomeRows, type HomeRow, type HomeRowKind } from '@/lib/home'
import { requestsKey, setRequestStatus } from '@/lib/material-requests'
import { markStaleAfterSave } from '@/lib/offline-cache'
import { jobKey } from '@/lib/jobs'
import { roadblocksKey } from '@/lib/roadblocks'
import { setServiceBilling } from '@/lib/service-calls'
import { createClient } from '@/lib/supabase/client'

const KIND_LABELS: Record<HomeRowKind, string> = {
  signed: 'Signed, ready to accept',
  request: 'New request',
  problem: 'Problem',
  material: 'Material',
  review: 'Review',
  checkout: 'Forgot to check out',
  setup: 'Set up job',
  service_call: 'Call to schedule',
  bid_due: 'Bid due',
  follow_up: 'Follow up',
  catalog: 'Catalog',
  over_budget: 'Over budget',
  to_invoice: 'To invoice',
}

export function TodoWidget({ withoutProblems = false }: { withoutProblems?: boolean }) {
  const queryClient = useQueryClient()
  const [showAll, setShowAll] = useState(false)
  const [hiddenIds, setHiddenIds] = useState<string[]>([])
  const now = useNow()   // ticks every 30 s, so rows age and turn overdue without a reload

  const needsQuery = useOfficeHome((d) => d)

  const markOrdered = useMutation({
    mutationFn: (id: string) => setRequestStatus(createClient(), id, 'ordered', ''),
    onMutate: (id) => {
      setHiddenIds((prev) => (prev.includes(id) ? prev : [...prev, id]))
      // After the Undo window the fresh read decides; a request set back to Requested elsewhere shows again.
      setTimeout(() => setHiddenIds((prev) => prev.filter((x) => x !== id)), 10_000)
    },
    onSuccess: (_data, id) => {
      queryClient.invalidateQueries({ queryKey: officeHomeKey })
      queryClient.invalidateQueries({ queryKey: requestsKey })
      queryClient.invalidateQueries({ queryKey: roadblocksKey })
      toast('Marked ordered', {
        duration: 8000,
        action: {
          label: 'Undo',
          onClick: () => {
            setRequestStatus(createClient(), id, 'requested', '')
              .then(() => {
                void markStaleAfterSave(queryClient)   // an Undo is no useMutation: mark the other screens stale too
                setHiddenIds((prev) => prev.filter((x) => x !== id))
                queryClient.invalidateQueries({ queryKey: officeHomeKey })
                queryClient.invalidateQueries({ queryKey: requestsKey })
                queryClient.invalidateQueries({ queryKey: roadblocksKey })
              })
              .catch(() => {
                toast.error('Couldn’t undo — open From the field to change it')
              })
          },
        },
      })
    },
    onError: (_err, id) => {
      setHiddenIds((prev) => prev.filter((x) => x !== id))
      toast.error('Couldn’t mark ordered')
    },
  })

  // Same 8-second Undo as Mark ordered: the call goes back to To invoice and its row comes back.
  const markInvoiced = useMutation({
    mutationFn: (id: string) => setServiceBilling(createClient(), id, 'invoiced'),
    onMutate: (id) => {
      setHiddenIds((prev) => (prev.includes(id) ? prev : [...prev, id]))
      setTimeout(() => setHiddenIds((prev) => prev.filter((x) => x !== id)), 10_000)
    },
    onSuccess: (_data, id) => {
      queryClient.invalidateQueries({ queryKey: officeHomeKey })
      queryClient.invalidateQueries({ queryKey: jobKey(id) })
      toast('Marked invoiced', {
        duration: 8000,
        action: {
          label: 'Undo',
          onClick: () => {
            setServiceBilling(createClient(), id, 'to_invoice')
              .then(() => {
                void markStaleAfterSave(queryClient)   // an Undo is no useMutation: mark the other screens stale too
                setHiddenIds((prev) => prev.filter((x) => x !== id))
                queryClient.invalidateQueries({ queryKey: officeHomeKey })
                queryClient.invalidateQueries({ queryKey: jobKey(id) })
              })
              .catch(() => toast.error('Couldn’t undo — set Billing on the job'))
          },
        },
      })
    },
    onError: (_err, id) => {
      setHiddenIds((prev) => prev.filter((x) => x !== id))
      toast.error('Couldn’t mark invoiced')
    },
  })

  const allRows: HomeRow[] = needsQuery.data
    ? officeHomeRows(needsQuery.data, now).filter((r) => !((r.kind === 'material' || r.kind === 'to_invoice') && hiddenIds.includes(r.id))
      && !(withoutProblems && r.kind === 'problem'))
    : []
  const visibleRows = showAll ? allRows : allRows.slice(0, HOME_CAP)

  return (
    <section aria-labelledby="needs-heading" className={cn(CARD_FRAME, 'h-full @container')}>
      <div className={CARD_BAR}>
        {/* e2e and screen readers know this list as "Needs you today" */}
        <h2 id="needs-heading" className={CARD_HEAD}>Waiting on you<span className="sr-only">, needs you today</span></h2>
        {needsQuery.data && <span className={CARD_PILL}>{allRows.length}</span>}
      </div>

      {needsQuery.isPending ? (
        <div className={CARD_BODY}><PlaceholderRows count={4} /></div>
      ) : needsQuery.isError ? (
        <div className={CARD_BODY}><LoadError what="what needs you today" onRetry={() => needsQuery.refetch()} /></div>
      ) : allRows.length === 0 ? (
        <p className={cn(CARD_BODY, 'text-sm text-ink-muted max-md:text-base')}>
          Nothing needs you right now. Crews are working, bids are out.
        </p>
      ) : (
        <div className="flex flex-col divide-y divide-line2">
          {visibleRows.map((row) => (
            <div
              key={`${row.kind}-${row.id}`}
              className={`flex flex-col gap-2 border-l-[3px] py-[11px] pr-4 pl-[15px] @3xs:flex-row @3xs:items-center @3xs:gap-3 ${row.urgent ? 'border-l-status-block' : 'border-l-status-todo'}`}
            >
              <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2.5 gap-y-1">
                <span
                  aria-hidden
                  className={`w-3 shrink-0 text-center font-bold ${row.urgent ? 'text-status-block-ink' : 'text-ink-muted'}`}
                >
                  {row.urgent ? '!' : '○'}
                </span>
                {row.urgent && <span className="sr-only">Urgent:</span>}
                <span className={`shrink-0 text-xs font-semibold max-md:text-base ${row.urgent ? 'text-status-block-ink' : 'text-ink-muted'}`}>
                  {KIND_LABELS[row.kind]}
                </span>
                <span className="min-w-0 text-[13.5px] font-semibold break-words text-ink max-md:text-base">{row.label}</span>
                <span className="min-w-0 flex-1 basis-32 text-xs text-ink-muted break-words max-md:text-base">{row.detail}</span>
                {row.at && row.kind !== 'bid_due' && (
                  <span className="shrink-0 text-xs text-ink-muted max-md:text-base">{agoLabel(row.at, now)}</span>
                )}
              </div>
              <div className="flex shrink-0 @3xs:ml-auto">
                {row.action === 'Mark ordered' ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="min-h-11! w-full @3xs:w-auto lg:pointer-fine:min-h-8!"
                    disabled={markOrdered.isPending}
                    onClick={() => markOrdered.mutate(row.id)}
                  >
                    Mark ordered
                  </Button>
                ) : row.action === 'Mark invoiced' ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="min-h-11! w-full @3xs:w-auto lg:pointer-fine:min-h-8!"
                    disabled={markInvoiced.isPending}
                    onClick={() => markInvoiced.mutate(row.id)}
                  >
                    Mark invoiced
                  </Button>
                ) : (
                  <Link
                    href={row.href}
                    className={buttonVariants({
                      size: 'sm',
                      variant: row.urgent || row.kind === 'signed' ? 'default' : 'outline',
                      className: 'min-h-11! w-full @3xs:w-auto lg:pointer-fine:min-h-8!',
                    })}
                  >
                    {row.action}
                  </Link>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {allRows.length > HOME_CAP && !showAll && (
        <Button variant="ghost" size="sm" className="m-2 self-end max-lg:min-h-11! pointer-coarse:min-h-11!" onClick={() => setShowAll(true)}>
          Show all ({allRows.length})
        </Button>
      )}
    </section>
  )
}
