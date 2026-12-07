'use client'

import { useQuery } from '@tanstack/react-query'
import { cn } from 'cn'
import Link from 'next/link'
import { use } from 'react'
import { LoadError } from '@/components/load-error'
import { buttonVariants } from '@/components/ui/button'
import { MonoId, StatusChip } from '@/components/ui/status-chip'
import { CARD_ROW, CARD_ROWS, CELL_SUB, EmptyState, PageHead, StudioCard, StudioPage, TBL, TBL_CELL, TBL_HEAD } from '@/components/ui/studio-page'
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
    const gone = load.error?.message === JOBBER_JOB_GONE
    return (
      <StudioPage>
        <PageHead eyebrow="Jobber job" title={gone ? 'Jobber job not found' : 'Jobber job'} />
        {gone ? <p className="text-sm text-ink-muted max-sm:text-base">{JOBBER_JOB_GONE}.</p>
          : load.isError ? <LoadError what="the Jobber job" onRetry={() => load.refetch()} /> : <p className="text-sm text-ink-muted max-sm:text-base">Loading…</p>}
      </StudioPage>
    )
  }

  const { job, customer, site, lineItems, visits, timeEntries, expenses, notes } = load.data
  const hasAnyDetails = lineItems.length > 0 || visits.length > 0 || timeEntries.length > 0 || expenses.length > 0

  const lineItemsKnownTotal = lineItems.some((li) => li.total_cents !== null)
  const lineItemsTotal = lineItems.reduce((sum, li) => sum + (li.total_cents ?? 0), 0)

  const timeGroups = groupTimeByTech(timeEntries)
  const totalMinutes = timeGroups.reduce((sum, g) => sum + g.minutes, 0)

  const expensesKnownTotal = expenses.some((ex) => ex.total_cents !== null)
  const expensesTotal = expenses.reduce((sum, ex) => sum + (ex.total_cents ?? 0), 0)

  const th = TBL_HEAD, thR = `${TBL_HEAD} text-right`, td = `${TBL_CELL} align-top`, tdR = `${TBL_CELL} align-top text-right tabular-nums whitespace-nowrap`
  const total = (label: string, cents: number) => <span className="font-semibold text-ink tabular-nums max-sm:text-base">{label} {formatCents(cents)}</span>

  return (
    <StudioPage>
      <PageHead
        eyebrow={<>
          Jobber job
          <MonoId>#{job.job_number}</MonoId>
          <Link className="normal-case tracking-normal break-words text-ink2 underline" href={`/customers/${customer.id}`}>{customerLabel(customer)}</Link>
          {job.status && <StatusChip tone="navy" className="normal-case tracking-normal capitalize">{job.status.replaceAll('_', ' ')}</StatusChip>}
        </>}
        title={job.title || 'Untitled Jobber job'}
        actions={job.jobber_url && (
          <a href={job.jobber_url} target="_blank" rel="noreferrer" className={buttonVariants({ variant: 'outline', size: 'sm' })}>Open in Jobber</a>
        )}
        meta={<>
          <span>Site{' '}
            {site ? <Link className="font-semibold break-words text-ink underline" href={`/sites/${site.id}`}>{siteAddress(site) || 'No address'}</Link>
              : <b className="font-semibold text-ink">No site</b>}
          </span>
          <span>Total <b className="font-semibold text-ink tabular-nums">{formatCents(job.total_cents)}</b></span>
          <span>Start <b className="font-semibold text-ink tabular-nums">{fmtDate(job.start_at)}</b></span>
          <span>End <b className="font-semibold text-ink tabular-nums">{fmtDate(job.end_at)}</b></span>
          <span>Completed <b className="font-semibold text-ink tabular-nums">{fmtDate(job.completed_at)}</b></span>
        </>}
      />
      {job.details_partial.length > 0 && (
        <p role="status" className="text-sm text-amber-700 max-sm:text-base dark:text-amber-400">
          Partial: Jobber has more {job.details_partial.join(', ')} than were imported, so the totals below are low. Open it in Jobber for the full list.
        </p>
      )}

      {!hasAnyDetails && (
        <StudioCard title="Details">
          <EmptyState>
            No details imported yet — run Import all Jobber jobs in{' '}
            <Link href="/settings?tab=jobber" className="underline">Settings → Jobber</Link>.
          </EmptyState>
        </StudioCard>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <StudioCard title="Line items" count={lineItems.length} className="lg:col-span-2"
          actions={lineItemsKnownTotal && total('Total', lineItemsTotal)}>
          {lineItems.length === 0 ? <EmptyState>No line items.</EmptyState> : (
            <div className="overflow-x-auto">
              <table className={TBL}>
                <thead><tr><th className={th}>Item</th><th className={thR}>Qty</th><th className={thR}>Unit price</th><th className={thR}>Total</th><th className={thR}>Tax</th></tr></thead>
                <tbody>
                  {lineItems.map((li) => (
                    <tr key={li.id}>
                      <td className={`${td} min-w-48 break-words`}>
                        <span className="block font-medium text-ink">{li.name || '—'}</span>
                        {li.description && <span className={`${CELL_SUB} whitespace-pre-wrap`}>{li.description}</span>}
                      </td>
                      <td className={tdR}>{li.quantity}</td>
                      <td className={tdR}>{li.unit_price_cents === null ? '—' : formatCents(li.unit_price_cents)}</td>
                      <td className={`${tdR} font-medium`}>{li.total_cents === null ? '—' : formatCents(li.total_cents)}</td>
                      <td className={tdR}>{li.taxable ? 'Yes' : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </StudioCard>

        <StudioCard title="Visits" count={visits.length}>
          {visits.length === 0 ? <EmptyState>No visits.</EmptyState> : (
            <ul className={CARD_ROWS}>
              {visits.map((v) => (
                <li key={v.id} className={cn(CARD_ROW, 'flex-wrap')}>
                  <div className="min-w-0 flex-1 basis-40">
                    <p className="text-[13.5px] font-semibold break-words text-ink max-sm:text-base">{v.title || '—'}</p>
                    <p className={CELL_SUB}>
                      {fmtDateTime(v.start_at)} – {fmtDateTime(v.end_at)}
                      {v.completed_at && ` · done ${fmtDateTime(v.completed_at)}`}
                    </p>
                    <p className={`${CELL_SUB} break-words`}>{v.assigned_names.length ? v.assigned_names.join(', ') : 'No one assigned'}</p>
                  </div>
                  {v.status && <StatusChip tone="navy" className="capitalize">{v.status.replaceAll('_', ' ')}</StatusChip>}
                </li>
              ))}
            </ul>
          )}
        </StudioCard>
      </div>

      <StudioCard title="Time" count={timeEntries.length} actions={timeEntries.length > 0 && (
        <span className="font-semibold text-ink tabular-nums max-sm:text-base">Grand total {formatHours(totalMinutes)}</span>
      )}>
        {timeGroups.length === 0 ? <EmptyState>No time entries.</EmptyState> : (
          <div className="overflow-x-auto">
            <table className={TBL}>
              <thead><tr><th className={th}>Start</th><th className={th}>End</th><th className={thR}>Hours</th><th className={th}>Note</th></tr></thead>
              {timeGroups.map((g) => (
                <tbody key={g.name}>
                  {/* Each person is a sunken group row, as in the mockup's grouped tables. */}
                  <tr className="bg-sunken">
                    <th scope="colgroup" colSpan={2} className="px-2.5 py-2 text-left font-semibold text-ink">{g.name}</th>
                    <td className="px-2.5 py-2 text-right font-semibold tabular-nums">{formatHours(g.minutes)}</td>
                    <td />
                  </tr>
                  {g.entries.map((te) => (
                    <tr key={te.id}>
                      <td className={`${td} tabular-nums whitespace-nowrap`}>{fmtDateTime(te.start_at)}</td>
                      <td className={`${td} tabular-nums whitespace-nowrap`}>{fmtDateTime(te.end_at)}</td>
                      <td className={tdR}>{te.duration_minutes === null ? 'Running' : formatHours(te.duration_minutes)}</td>
                      <td className={`${td} min-w-40 break-words whitespace-pre-wrap`}>{te.note || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
        )}
      </StudioCard>

      <StudioCard title="Expenses" count={expenses.length} actions={expensesKnownTotal && total('Total', expensesTotal)}>
        {expenses.length === 0 ? <EmptyState>No expenses.</EmptyState> : (
          <div className="overflow-x-auto">
            <table className={TBL}>
              <thead><tr><th className={th}>Expense</th><th className={th}>Date</th><th className={th}>Entered by</th><th className={thR}>Total</th></tr></thead>
              <tbody>
                {expenses.map((ex) => (
                  <tr key={ex.id}>
                    <td className={`${td} min-w-48 break-words`}>
                      <span className="block font-medium text-ink">{ex.title || '—'}</span>
                      {ex.description && <span className={`${CELL_SUB} whitespace-pre-wrap`}>{ex.description}</span>}
                    </td>
                    <td className={`${td} tabular-nums whitespace-nowrap`}>{fmtDate(ex.expense_date)}</td>
                    <td className={`${td} break-words`}>{ex.entered_by || '—'}</td>
                    <td className={`${tdR} font-medium`}>{ex.total_cents === null ? '—' : formatCents(ex.total_cents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </StudioCard>

      <StudioCard title="Notes" count={notes.length}>
        {notes.length === 0 ? <EmptyState>No notes.</EmptyState> : (
          <ul className={CARD_ROWS}>
            {notes.map((n) => (
              <li key={n.id} className="flex flex-col gap-1 py-2.5 pr-4 pl-[18px] text-sm max-sm:text-base">
                <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted max-sm:text-base">
                  <StatusChip tone="photo" className="capitalize">{n.kind}</StatusChip>
                  {n.author_name && <span>{n.author_name}</span>}
                  <span className="ml-auto tabular-nums">{fmtDateTime(n.created_at)}</span>
                </div>
                <p className="break-words whitespace-pre-wrap">{n.body}</p>
              </li>
            ))}
          </ul>
        )}
      </StudioCard>
    </StudioPage>
  )
}
