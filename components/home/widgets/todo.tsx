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
import { Input } from '@/components/ui/input'
import { CARD_BAR, CARD_BODY, CARD_FRAME, CARD_HEAD, CARD_PILL } from '@/components/ui/studio-page'
import { agoLabel, HOME_CAP, officeHomeKey, officeHomeRows, saveFollowUp, snoozeDay, type FollowUpPatch, type HomeRow, type HomeRowKind } from '@/lib/home'
import { requestsKey, setRequestStatus } from '@/lib/material-requests'
import { markStaleAfterSave } from '@/lib/offline-cache'
import { jobKey, saveJobEdit } from '@/lib/jobs'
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
  order_material: 'Order material',
  service_call: 'Call to schedule',
  visited: 'Visited, complete the call',
  bid_due: 'Bid due',
  follow_up: 'Follow up',
  catalog: 'Catalog',
  over_budget: 'Over budget',
  to_invoice: 'To invoice',
}

const ROW_BUTTON = 'min-h-11! w-full @3xs:w-auto lg:pointer-fine:min-h-8!'
const SNOOZE_DAYS = [3, 7, 14]
type FollowUpVars = { id: string; patch: FollowUpPatch; undo: FollowUpPatch; done: string }

export function TodoWidget({ withoutProblems = false }: { withoutProblems?: boolean }) {
  const queryClient = useQueryClient()
  const [showAll, setShowAll] = useState(false)
  // Rows a button just cleared, as `${kind}-${id}`, until the Undo window ends and a fresh read decides.
  const [hiddenIds, setHiddenIds] = useState<string[]>([])
  const hide = (key: string) => {
    setHiddenIds((prev) => (prev.includes(key) ? prev : [...prev, key]))
    setTimeout(() => setHiddenIds((prev) => prev.filter((x) => x !== key)), 10_000)
  }
  const unhide = (key: string) => setHiddenIds((prev) => prev.filter((x) => x !== key))
  // The Followed up / Lost form open under one Follow up row.
  const [form, setForm] = useState<{ id: string; mode: 'snooze' | 'lost'; days: number; text: string } | null>(null)
  const now = useNow()   // ticks every 30 s, so rows age and turn overdue without a reload

  const needsQuery = useOfficeHome((d) => d)

  const markOrdered = useMutation({
    mutationFn: (id: string) => setRequestStatus(createClient(), id, 'ordered', ''),
    // After the Undo window the fresh read decides; a request set back to Requested elsewhere shows again.
    onMutate: (id) => hide(`material-${id}`),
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
                unhide(`material-${id}`)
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
      unhide(`material-${id}`)
      toast.error('Couldn’t mark ordered')
    },
  })

  // Same 8-second Undo as Mark ordered: the call goes back to To invoice and its row comes back.
  const markInvoiced = useMutation({
    mutationFn: (id: string) => setServiceBilling(createClient(), id, 'invoiced'),
    onMutate: (id) => hide(`to_invoice-${id}`),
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
                unhide(`to_invoice-${id}`)
                queryClient.invalidateQueries({ queryKey: officeHomeKey })
                queryClient.invalidateQueries({ queryKey: jobKey(id) })
              })
              .catch(() => toast.error('Couldn’t undo — set Billing on the job'))
          },
        },
      })
    },
    onError: (_err, id) => {
      unhide(`to_invoice-${id}`)
      toast.error('Couldn’t mark invoiced')
    },
  })

  // Visited, complete the call: the call keeps the billing it already has (the row says it), so To invoice comes next.
  const completeCall = useMutation({
    mutationFn: (id: string) => saveJobEdit(createClient(), id, { type: 'job.update', patch: { status: 'complete' } }),
    onMutate: (id) => hide(`visited-${id}`),
    onSuccess: (_data, id) => {
      queryClient.invalidateQueries({ queryKey: officeHomeKey })
      queryClient.invalidateQueries({ queryKey: jobKey(id) })
      toast('Call complete', {
        duration: 8000,
        action: {
          label: 'Undo',
          onClick: () => {
            saveJobEdit(createClient(), id, { type: 'job.update', patch: { status: 'active' } })
              .then(() => {
                void markStaleAfterSave(queryClient)
                unhide(`visited-${id}`)
                queryClient.invalidateQueries({ queryKey: officeHomeKey })
                queryClient.invalidateQueries({ queryKey: jobKey(id) })
              })
              .catch(() => toast.error('Couldn’t undo — reopen the call on its job page'))
          },
        },
      })
    },
    onError: (err, id) => {
      unhide(`visited-${id}`)
      toast.error(err instanceof Error && err.message ? `Couldn’t complete the call: ${err.message}` : 'Couldn’t complete the call')
    },
  })

  // Followed up (snooze with a note) and Lost (Declined with a reason), each with Undo.
  const followUp = useMutation({
    mutationFn: (v: FollowUpVars) => saveFollowUp(createClient(), v.id, v.patch),
    onMutate: (v) => { hide(`follow_up-${v.id}`); setForm(null) },
    onSuccess: (_data, v) => {
      queryClient.invalidateQueries({ queryKey: officeHomeKey })
      toast(v.done, {
        duration: 8000,
        action: {
          label: 'Undo',
          onClick: () => {
            saveFollowUp(createClient(), v.id, v.undo)
              .then(() => {
                void markStaleAfterSave(queryClient)
                unhide(`follow_up-${v.id}`)
                queryClient.invalidateQueries({ queryKey: officeHomeKey })
              })
              .catch(() => toast.error('Couldn’t undo — open the estimate to change it'))
          },
        },
      })
    },
    onError: (_err, v) => {
      unhide(`follow_up-${v.id}`)
      toast.error('Couldn’t save that. Try again.')
    },
  })

  const saveForm = () => {
    if (!form) return
    const est = needsQuery.data?.estimates.find((e) => e.id === form.id)
    if (!est) return
    const text = form.text.trim()
    if (form.mode === 'snooze') {
      const until = snoozeDay(now, form.days)
      followUp.mutate({ id: est.id, patch: { follow_up_on: until, note: text },
        undo: { follow_up_on: est.follow_up_on ?? null, note: est.follow_up_note ?? '' },
        done: `Followed up. Back on the list in ${form.days} days` })
    } else {
      followUp.mutate({ id: est.id, patch: { status: 'declined', lost_reason: text },
        undo: { status: est.status, lost_reason: '' }, done: 'Marked lost' })
    }
  }

  const allRows: HomeRow[] = needsQuery.data
    ? officeHomeRows(needsQuery.data, now).filter((r) => !hiddenIds.includes(`${r.kind}-${r.id}`) && !(withoutProblems && r.kind === 'problem'))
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
            <div key={`${row.kind}-${row.id}`} className={`border-l-[3px] ${row.urgent ? 'border-l-status-block' : 'border-l-status-todo'}`}>
            <div className="flex flex-col gap-2 py-[11px] pr-4 pl-[15px] @3xs:flex-row @3xs:items-center @3xs:gap-3">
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
              <div className="flex shrink-0 flex-wrap gap-2 @3xs:ml-auto">
                {row.kind === 'follow_up' && (<>
                  <Button size="sm" variant="outline" className={ROW_BUTTON} aria-expanded={form?.id === row.id && form.mode === 'snooze'}
                    onClick={() => setForm(form?.id === row.id && form.mode === 'snooze' ? null : { id: row.id, mode: 'snooze', days: 3, text: '' })}>
                    Followed up
                  </Button>
                  {/* Lost on a project would decline only the heading and leave its phases open: decide those on the estimate. */}
                  {!needsQuery.data?.estimates.find((e) => e.id === row.id)?.is_project && (
                  <Button size="sm" variant="outline" className={ROW_BUTTON} aria-expanded={form?.id === row.id && form.mode === 'lost'}
                    onClick={() => setForm(form?.id === row.id && form.mode === 'lost' ? null : { id: row.id, mode: 'lost', days: 3, text: '' })}>
                    Lost
                  </Button>)}
                </>)}
                {row.action === 'Complete call' ? (
                  <Button size="sm" variant="outline" className={ROW_BUTTON} disabled={completeCall.isPending} onClick={() => completeCall.mutate(row.id)}>
                    Complete call
                  </Button>
                ) : row.action === 'Mark ordered' ? (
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
            {form?.id === row.id && row.kind === 'follow_up' && (
              <form className="flex flex-wrap items-center gap-2 pr-4 pb-3 pl-[15px]" onSubmit={(e) => { e.preventDefault(); saveForm() }}>
                {form.mode === 'snooze' && (
                  <div role="group" aria-label="Check again in" className="flex gap-1">
                    {SNOOZE_DAYS.map((d) => (
                      <Button key={d} type="button" size="sm" variant={form.days === d ? 'default' : 'outline'} aria-pressed={form.days === d}
                        className="min-h-11! lg:pointer-fine:min-h-8!" onClick={() => setForm({ ...form, days: d })}>
                        {d} days
                      </Button>
                    ))}
                  </div>
                )}
                <Input aria-label={form.mode === 'snooze' ? 'Note' : 'Why was it lost?'} maxLength={200} autoFocus
                  placeholder={form.mode === 'snooze' ? 'Called, check again Friday' : 'Went with a lower bid'}
                  className="h-9 min-w-0 flex-1 basis-48 max-lg:h-11 max-md:text-base pointer-coarse:h-11"
                  value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} />
                <Button type="submit" size="sm" className={ROW_BUTTON} disabled={followUp.isPending}>
                  {form.mode === 'snooze' ? 'Save' : 'Mark lost'}
                </Button>
                <Button type="button" size="sm" variant="ghost" className={ROW_BUTTON} onClick={() => setForm(null)}>Cancel</Button>
              </form>
            )}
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
