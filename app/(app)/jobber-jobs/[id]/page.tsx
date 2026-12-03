'use client'

import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { use } from 'react'
import { LoadError } from '@/components/load-error'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { PHOENIX } from '@/lib/az-clock'
import { customerLabel, siteAddress } from '@/lib/customers'
import { fetchJobberJobPage, formatHours, groupTimeByTech, JOBBER_JOB_GONE, jobberJobPageKey } from '@/lib/jobber-jobs'
import { formatCents } from '@/lib/money'
import { createClient } from '@/lib/supabase/client'

const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-US') : '—')
const fmtDateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-US', { timeZone: PHOENIX, dateStyle: 'short', timeStyle: 'short' }) : '—'

export default function JobberJobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const load = useQuery({
    queryKey: jobberJobPageKey(id),
    queryFn: () => fetchJobberJobPage(createClient(), id),
    retry: (count, error) => error.message !== JOBBER_JOB_GONE && count < 3,
  })

  if (!load.data) {
    if (load.error?.message === JOBBER_JOB_GONE) {
      return <p className="text-sm text-muted-foreground">{JOBBER_JOB_GONE}.</p>
    }
    return load.isError
      ? <LoadError what="the Jobber job" onRetry={() => load.refetch()} />
      : <p className="text-sm text-muted-foreground">Loading…</p>
  }

  const { job, customer, site, lineItems, visits, timeEntries, expenses, notes } = load.data
  const hasAnyDetails = lineItems.length > 0 || visits.length > 0 || timeEntries.length > 0 || expenses.length > 0

  const lineItemsKnownTotal = lineItems.some((li) => li.total_cents !== null)
  const lineItemsTotal = lineItems.reduce((sum, li) => sum + (li.total_cents ?? 0), 0)

  const timeGroups = groupTimeByTech(timeEntries)
  const totalMinutes = timeGroups.reduce((sum, g) => sum + g.minutes, 0)

  const expensesKnownTotal = expenses.some((ex) => ex.total_cents !== null)
  const expensesTotal = expenses.reduce((sum, ex) => sum + (ex.total_cents ?? 0), 0)

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2 border-b pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-lg font-semibold">#{job.job_number}</span>
          <h1 className="min-w-0 text-xl font-semibold break-words">{job.title || 'Untitled Jobber job'}</h1>
          {job.status && <Badge variant="outline" className="capitalize">{job.status.replaceAll('_', ' ')}</Badge>}
          {job.jobber_url && (
            <a
              href={job.jobber_url}
              target="_blank"
              rel="noreferrer"
              className={buttonVariants({ variant: 'outline', size: 'sm', className: 'ml-auto' })}
            >
              Open in Jobber
            </a>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <span>
            Customer:{' '}
            <Link className="underline break-words" href={`/customers/${customer.id}`}>
              {customerLabel(customer)}
            </Link>
          </span>
          <span>
            Site:{' '}
            {site ? (
              <Link className="underline break-words" href={`/sites/${site.id}`}>
                {siteAddress(site) || 'No address'}
              </Link>
            ) : (
              <span className="text-muted-foreground">No site</span>
            )}
          </span>
          <span className="tabular-nums font-medium">Total: {formatCents(job.total_cents)}</span>
        </div>
        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <div className="flex gap-1.5">
            <dt className="text-muted-foreground">Start:</dt>
            <dd className="tabular-nums">{fmtDate(job.start_at)}</dd>
          </div>
          <div className="flex gap-1.5">
            <dt className="text-muted-foreground">End:</dt>
            <dd className="tabular-nums">{fmtDate(job.end_at)}</dd>
          </div>
          <div className="flex gap-1.5">
            <dt className="text-muted-foreground">Completed:</dt>
            <dd className="tabular-nums">{fmtDate(job.completed_at)}</dd>
          </div>
        </dl>
        {job.details_partial.length > 0 && (
          <p role="status" className="text-sm text-amber-700 dark:text-amber-400">
            Partial: Jobber has more {job.details_partial.join(', ')} than were imported, so the totals below are low. Open it in Jobber for the full list.
          </p>
        )}
      </header>

      {!hasAnyDetails && (
        <p className="rounded-md border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
          No details imported yet — run Import all Jobber jobs in{' '}
          <Link href="/settings?tab=jobber" className="underline">Settings → Jobber</Link>.
        </p>
      )}

      <section className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold">Line items</h2>
          {lineItemsKnownTotal && <span className="text-sm font-semibold tabular-nums">Total: {formatCents(lineItemsTotal)}</span>}
        </div>
        {lineItems.length === 0 ? (
          <p className="text-sm text-muted-foreground">No line items.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm sm:[&_td]:px-2 sm:[&_th]:px-2">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-1.5">Item</th>
                  <th className="text-right">Qty</th>
                  <th className="text-right">Unit price</th>
                  <th className="text-right">Total</th>
                  <th className="text-right">Tax</th>
                </tr>
              </thead>
              <tbody>
                {lineItems.map((li) => (
                  <tr key={li.id} className="border-b align-top">
                    <td className="py-1.5 break-words">
                      <div className="font-medium">{li.name || '—'}</div>
                      {li.description && <div className="whitespace-pre-wrap text-xs text-muted-foreground">{li.description}</div>}
                    </td>
                    <td className="py-1.5 text-right tabular-nums">{li.quantity}</td>
                    <td className="py-1.5 text-right tabular-nums">{li.unit_price_cents === null ? '—' : formatCents(li.unit_price_cents)}</td>
                    <td className="py-1.5 text-right tabular-nums font-medium">{li.total_cents === null ? '—' : formatCents(li.total_cents)}</td>
                    <td className="py-1.5 text-right">{li.taxable ? 'Yes' : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">Visits</h2>
        {visits.length === 0 ? (
          <p className="text-sm text-muted-foreground">No visits.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm sm:[&_td]:px-2 sm:[&_th]:px-2">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-1.5">Visit</th>
                  <th>Status</th>
                  <th>Start</th>
                  <th>End</th>
                  <th>Completed</th>
                  <th>Assignees</th>
                </tr>
              </thead>
              <tbody>
                {visits.map((v) => (
                  <tr key={v.id} className="border-b align-top">
                    <td className="py-1.5 font-medium break-words">{v.title || '—'}</td>
                    <td className="py-1.5 capitalize">{v.status ? v.status.replaceAll('_', ' ') : '—'}</td>
                    <td className="py-1.5 tabular-nums whitespace-nowrap">{fmtDateTime(v.start_at)}</td>
                    <td className="py-1.5 tabular-nums whitespace-nowrap">{fmtDateTime(v.end_at)}</td>
                    <td className="py-1.5 tabular-nums whitespace-nowrap">{fmtDateTime(v.completed_at)}</td>
                    <td className="py-1.5 break-words">{v.assigned_names.length ? v.assigned_names.join(', ') : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold">Time</h2>
          {timeEntries.length > 0 && (
            <span className="text-sm font-semibold tabular-nums">Grand total: {formatHours(totalMinutes)}</span>
          )}
        </div>
        {timeGroups.length === 0 ? (
          <p className="text-sm text-muted-foreground">No time entries.</p>
        ) : (
          <div className="flex flex-col gap-3">
            {timeGroups.map((g) => (
              <div key={g.name} className="rounded-md border p-3">
                <div className="mb-2 flex items-baseline justify-between gap-2 border-b pb-1.5">
                  <h3 className="font-medium">{g.name}</h3>
                  <span className="text-sm font-semibold tabular-nums">{formatHours(g.minutes)}</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm sm:[&_td]:px-2 sm:[&_th]:px-2">
                    <thead>
                      <tr className="border-b text-left text-muted-foreground">
                        <th className="py-1">Start</th>
                        <th>End</th>
                        <th className="text-right">Hours</th>
                        <th>Note</th>
                      </tr>
                    </thead>
                    <tbody>
                      {g.entries.map((te) => (
                        <tr key={te.id} className="border-b last:border-b-0 align-top">
                          <td className="py-1 tabular-nums whitespace-nowrap">{fmtDateTime(te.start_at)}</td>
                          <td className="py-1 tabular-nums whitespace-nowrap">{fmtDateTime(te.end_at)}</td>
                          <td className="py-1 text-right tabular-nums whitespace-nowrap">
                            {te.duration_minutes === null ? 'Running' : formatHours(te.duration_minutes)}
                          </td>
                          <td className="py-1 break-words whitespace-pre-wrap">{te.note || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold">Expenses</h2>
          {expensesKnownTotal && <span className="text-sm font-semibold tabular-nums">Total: {formatCents(expensesTotal)}</span>}
        </div>
        {expenses.length === 0 ? (
          <p className="text-sm text-muted-foreground">No expenses.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm sm:[&_td]:px-2 sm:[&_th]:px-2">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-1.5">Expense</th>
                  <th>Date</th>
                  <th>Entered by</th>
                  <th className="text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {expenses.map((ex) => (
                  <tr key={ex.id} className="border-b align-top">
                    <td className="py-1.5 break-words">
                      <div className="font-medium">{ex.title || '—'}</div>
                      {ex.description && <div className="whitespace-pre-wrap text-xs text-muted-foreground">{ex.description}</div>}
                    </td>
                    <td className="py-1.5 tabular-nums whitespace-nowrap">{fmtDate(ex.expense_date)}</td>
                    <td className="py-1.5 break-words">{ex.entered_by || '—'}</td>
                    <td className="py-1.5 text-right tabular-nums font-medium">{ex.total_cents === null ? '—' : formatCents(ex.total_cents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">Notes</h2>
        {notes.length === 0 ? (
          <p className="text-sm text-muted-foreground">No notes.</p>
        ) : (
          <ul className="flex flex-col divide-y rounded-md border">
            {notes.map((n) => (
              <li key={n.id} className="flex flex-col gap-1 px-3 py-2 text-sm">
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant="secondary" className="capitalize">{n.kind}</Badge>
                  {n.author_name && <span>{n.author_name}</span>}
                  <span className="ml-auto tabular-nums">{fmtDateTime(n.created_at)}</span>
                </div>
                <p className="whitespace-pre-wrap break-words">{n.body}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
