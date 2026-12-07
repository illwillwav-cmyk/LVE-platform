import { ArrowRight, FileText } from 'lucide-react'
import Link from 'next/link'
import { ContractLine } from '@/components/job/change-orders-tab'
import { CARD_BODY, StudioCard, TOUCH } from '@/components/ui/studio-page'
import type { JobData } from '@/lib/jobs'
import { formatCents } from '@/lib/money'

const dollars = (c: number) => formatCents(c).replace(/\.00$/, '')

// A read-only summary of the frozen bid: the estimate is edited in Estimating, never here.
export function EstimateSummary({ data, bidHours, acceptedAt }: { data: JobData; bidHours: number | null; acceptedAt: string | null }) {
  const { job, baseline } = data
  const original = baseline.filter((b) => b.change_order_id === null)
  const sections = new Set(original.map((b) => b.section_id)).size
  const tile = `flex items-center gap-3 rounded-lg border border-line px-3 py-2.5 hover:bg-sunken/50 focus-visible:outline-2 focus-visible:outline-ring ${TOUCH}`
  return (
    <StudioCard title="Estimate">
      <div className={`${CARD_BODY} flex flex-col gap-3 text-sm max-sm:text-base`}>
        {job.estimate ? (
          <>
            <Link className={tile} href={`/estimates/${job.estimate.id}?version=${job.baseline_version_id}`}>
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-navy-50 text-navy"><FileText aria-hidden className="size-4" /></span>
              <span className="min-w-0 flex-1">
                <b className="block text-ink">
                  E-{job.estimate.estimate_number} v{job.baselineVersionNo}
                  {acceptedAt && ` · signed ${new Date(acceptedAt).toLocaleDateString('en-US', { timeZone: 'America/Phoenix', month: 'short', day: 'numeric' })}`}
                </b>
                <small className="text-xs text-ink-muted max-sm:text-base">
                  {[`${sections} section${sections === 1 ? '' : 's'}`,
                    bidHours ? `${Math.round(bidHours)} labor h` : null,
                    dollars(original.reduce((a, b) => a + b.sell_cents, 0))].filter(Boolean).join(' · ')}
                </small>
              </span>
              <ArrowRight aria-hidden className="size-4 text-ink-muted" />
            </Link>
            {original.length > 0 && (
              <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 [&_dd]:text-right [&_dd]:font-medium [&_dd]:tabular-nums [&_dt]:text-ink-muted">
                {original.map((b) => (
                  <div key={b.id} className="contents"><dt className="truncate">{b.section_name}</dt><dd>{dollars(b.sell_cents)}</dd></div>
                ))}
              </dl>
            )}
          </>
        ) : job.phase_no && job.project ? (
          <Link className={tile} href={`/estimates/${job.project_estimate_id}`}>Phase {job.phase_no} of project {job.project.title}<ArrowRight aria-hidden className="ml-auto size-4" /></Link>
        ) : (
          <p className="text-ink-muted">No estimate. This job was made without one.</p>
        )}
        <ContractLine jobId={job.id} baseline={baseline} hasEstimate={!!job.estimate_id} />
        <p className="text-xs text-ink-muted max-sm:text-base">Summary only. The estimate is edited in Estimating.</p>
      </div>
    </StudioCard>
  )
}
