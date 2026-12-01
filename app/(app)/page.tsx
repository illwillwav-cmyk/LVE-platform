'use client'

import { useNow } from '@/components/tech/check-in-card'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useState } from 'react'
import { toast } from 'sonner'
import { LoadError } from '@/components/load-error'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  agoLabel,
  fetchOfficeHome,
  HOME_CAP,
  officeHomeKey,
  officeHomeRows,
  onSiteNow,
  thisWeek,
  type HomeEstimateRow,
  type HomeOpenEntryRow,
  type HomeProfileRow,
  type HomeRow,
  type HomeRowKind,
} from '@/lib/home'
import { requestsKey, setRequestStatus } from '@/lib/material-requests'
import { formatCents } from '@/lib/money'
import { fetchAll } from '@/lib/paging'
import { roadblocksKey } from '@/lib/roadblocks'
import { createClient } from '@/lib/supabase/client'

const KIND_LABELS: Record<HomeRowKind, string> = {
  problem: 'Problem',
  material: 'Material',
  review: 'Review',
  checkout: 'Forgot to check out',
  setup: 'Set up job',
  bid_due: 'Bid due',
  follow_up: 'Follow up',
  catalog: 'Catalog',
  over_budget: 'Over budget',
}

function greeting(now: Date): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Phoenix',
      hour: 'numeric',
      hour12: false,
    }).format(now),
  )
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

function PlaceholderRows({ count = 3 }: { count?: number }) {
  return (
    <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading section">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="h-12 animate-pulse rounded-md bg-muted" />
      ))}
    </div>
  )
}

export default function OfficeHomePage() {
  const queryClient = useQueryClient()
  const [showAll, setShowAll] = useState(false)
  const [hiddenIds, setHiddenIds] = useState<string[]>([])
  const now = useNow()   // ticks every 30 s, so rows age and turn overdue without a reload

  const meQuery = useQuery({
    queryKey: ['home', 'office', 'me'],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const db = createClient()
      const uid = (await db.auth.getClaims()).data?.claims.sub
      if (!uid) return ''
      const { data } = await db.from('profiles').select('full_name').eq('id', uid).maybeSingle()
      return data?.full_name?.trim().split(/\s+/)[0] ?? ''
    },
  })

  const needsQuery = useQuery({
    queryKey: officeHomeKey,
    queryFn: () => fetchOfficeHome(createClient()),
    refetchInterval: 30_000,
  })

  const onSiteQuery = useQuery({
    queryKey: ['home', 'office', 'on-site'],
    refetchInterval: 30_000,
    queryFn: async () => {
      const db = createClient()
      const [openEntries, profiles] = await Promise.all([
        fetchAll((from, to) =>
          db
            .from('time_entries')
            .select('id, job_id, user_id, started_at, ended_at, job:jobs(id, job_number, phase_no, title, status)')
            .is('ended_at', null)
            .order('started_at')
            .order('id')
            .range(from, to),
        ),
        fetchAll((from, to) =>
          db.from('profiles').select('id, full_name, role').order('full_name').order('id').range(from, to),
        ),
      ])
      return onSiteNow(openEntries as HomeOpenEntryRow[], profiles as HomeProfileRow[], new Date())
    },
  })

  const weekQuery = useQuery({
    queryKey: ['home', 'office', 'this-week'],
    refetchInterval: 30_000,
    queryFn: async () => {
      const db = createClient()
      const estimates = await fetchAll((from, to) =>
        db
          .from('estimates')
          .select('id, estimate_number, title, status, is_template, parent_estimate_id, current_version_id, bid_due_date, value_cents, accepted_at, created_at')
          .eq('is_template', false)
          .is('parent_estimate_id', null)
          .order('id')
          .range(from, to),
      )
      return thisWeek(estimates as HomeEstimateRow[], new Date())
    },
  })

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

  const allRows: HomeRow[] = needsQuery.data
    ? officeHomeRows(needsQuery.data, now).filter((r) => !(r.kind === 'material' && hiddenIds.includes(r.id)))
    : []
  const visibleRows = showAll ? allRows : allRows.slice(0, HOME_CAP)
  const firstName = meQuery.data

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">
          {greeting(now)}
          {firstName ? `, ${firstName}` : ''}
        </h1>
        <Link href="/estimates?new=1" className={buttonVariants({ size: 'default' })}>
          New estimate
        </Link>
      </header>

      <section aria-labelledby="needs-heading" className="flex flex-col gap-2">
        <h2 id="needs-heading" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Needs you today
        </h2>

        {needsQuery.isPending ? (
          <PlaceholderRows count={4} />
        ) : needsQuery.isError ? (
          <LoadError what="what needs you today" onRetry={() => needsQuery.refetch()} />
        ) : allRows.length === 0 ? (
          <div className="rounded-lg border bg-muted/20 px-4 py-6 text-sm text-muted-foreground">
            Nothing needs you right now. Crews are working, bids are out.
          </div>
        ) : (
          <div className="flex flex-col gap-2 sm:gap-0 sm:divide-y sm:rounded-lg sm:border">
            {visibleRows.map((row) => (
              <div
                key={`${row.kind}-${row.id}`}
                className="flex flex-col gap-2 rounded-lg border bg-background p-3 sm:flex-row sm:items-center sm:gap-3 sm:rounded-none sm:border-0 sm:px-3.5 sm:py-2.5"
              >
                <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2.5 gap-y-1">
                  <span
                    aria-hidden
                    className={`w-3 shrink-0 text-center font-bold ${row.urgent ? 'text-destructive' : 'text-muted-foreground'}`}
                  >
                    {row.urgent ? '!' : '○'}
                  </span>
                  {row.urgent && <span className="sr-only">Urgent:</span>}
                  <span className={`shrink-0 text-xs font-semibold ${row.urgent ? 'text-destructive' : 'text-muted-foreground'}`}>
                    {KIND_LABELS[row.kind]}
                  </span>
                  <span className="min-w-0 font-medium break-words">{row.label}</span>
                  <span className="min-w-0 flex-1 text-sm text-muted-foreground break-words">{row.detail}</span>
                  {row.at && row.kind !== 'bid_due' && (
                    <span className="shrink-0 text-xs text-muted-foreground">{agoLabel(row.at, now)}</span>
                  )}
                </div>
                <div className="flex shrink-0 sm:ml-auto">
                  {row.action === 'Mark ordered' ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="min-h-11 w-full sm:min-h-8 sm:w-auto"
                      disabled={markOrdered.isPending}
                      onClick={() => markOrdered.mutate(row.id)}
                    >
                      Mark ordered
                    </Button>
                  ) : (
                    <Link
                      href={row.href}
                      className={buttonVariants({
                        size: 'sm',
                        variant: row.urgent ? 'default' : 'outline',
                        className: 'min-h-11 w-full sm:min-h-8 sm:w-auto',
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
          <Button variant="ghost" size="sm" className="self-end" onClick={() => setShowAll(true)}>
            Show all ({allRows.length})
          </Button>
        )}
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <section aria-labelledby="onsite-heading" className="flex flex-col gap-2 rounded-lg border p-4">
          <h2 id="onsite-heading" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            On site now
          </h2>
          {onSiteQuery.isPending ? (
            <PlaceholderRows count={2} />
          ) : onSiteQuery.isError ? (
            <LoadError what="who is on site" onRetry={() => onSiteQuery.refetch()} />
          ) : onSiteQuery.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">No one checked in right now.</p>
          ) : (
            <ul className="flex flex-col gap-1.5 text-sm">
              {onSiteQuery.data.map((person, i) => (
                <li key={`${person.name}-${i}`} className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium">{person.name}</span>
                  <span className="min-w-0 flex-1 text-muted-foreground break-words">{person.job}</span>
                  <span className="text-xs text-muted-foreground">since {person.since}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="week-heading" className="flex flex-col gap-2 rounded-lg border p-4">
          <h2 id="week-heading" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            This week
          </h2>
          {weekQuery.isPending ? (
            <PlaceholderRows count={1} />
          ) : weekQuery.isError ? (
            <LoadError what="this week’s totals" onRetry={() => weekQuery.refetch()} />
          ) : (
            <p className="text-sm tabular-nums">
              Open bids <strong>{formatCents(weekQuery.data.openBidsCents)}</strong>
              {' · '}
              Won this week <strong>{formatCents(weekQuery.data.wonThisWeekCents)}</strong>
            </p>
          )}
        </section>
      </div>
    </div>
  )
}
