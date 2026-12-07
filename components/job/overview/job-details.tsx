'use client'

import Link from 'next/link'
import { CARD_BODY, StudioCard, TOUCH } from '@/components/ui/studio-page'
import { siteAddress } from '@/lib/customers'
import { JOB_STATUSES, type JobData, type JobEdit, type JobStatus } from '@/lib/jobs'
import { BILLING_CHOICES, BILLING_LABELS } from '@/lib/service-calls'
import { HINT, JobField, LABEL, ROW, selectClass, SitePicker } from './job-fields'

const LINK = `inline-flex items-center underline ${TOUCH}`

// Today's Job and Site cards as one inline-edit card. Labels and ids are unchanged, so the setup card's jump-to-field works.
export function JobDetails({ data, office, uid, edit, onCancel }: {
  data: JobData; office: { id: string; full_name: string }[] | undefined; uid: string; edit: (e: JobEdit) => void; onCancel: () => void
}) {
  const { job } = data
  const locked = job.status === 'cancelled' // nothing on a cancelled job can be changed
  const f = { job, uid, locked, edit }
  return (
    <StudioCard title="Job details">
      <div className={`${CARD_BODY} flex flex-col gap-2.5`}>
        <JobField {...f} name="title" label="Title" hint="Visible to the crew" crew />
        <div className={ROW}>
          <label htmlFor={`${uid}status`} className={LABEL}>Status</label>
          <div className="flex min-w-0 flex-col gap-1">
            {job.status === 'cancelled' ? (
              <p id={`${uid}status`} className="flex h-9 items-center px-2 text-sm max-sm:text-base">Cancelled</p>
            ) : (
              <select
                id={`${uid}status`}
                className={selectClass}
                value={job.status}
                onChange={(e) => {
                  const status = e.target.value as JobStatus
                  if (status === 'cancelled') onCancel()
                  else edit({ type: 'job.update', patch: { status } })
                }}
              >
                {/* An install job completes only through the Closeout tab; a service call completes here. A complete job can be reopened here. */}
                {JOB_STATUSES.filter((s) => job.status === 'complete' ? s.id !== 'cancelled' : s.id !== 'complete' || job.kind === 'service')
                  .map((s) => <option key={s.id} value={s.id}>{s.id === 'active' && job.status === 'complete' ? 'Active (reopen)' : s.label}</option>)}
              </select>
            )}
            {job.status === 'active' && job.kind === 'install' && (
              <Link href={`/jobs/${job.id}?tab=closeout`} className={`${LINK} self-start text-sm max-sm:text-base`}>Complete the job from the Closeout tab</Link>
            )}
          </div>
        </div>
        <div className={ROW}>
          <label htmlFor={`${uid}pm`} className={LABEL}>PM</label>
          <select id={`${uid}pm`} className={selectClass} value={job.pm_id ?? ''} disabled={locked}
            onChange={(e) => edit({ type: 'job.update', patch: { pm_id: e.target.value || null } })}>
            <option value="">No PM</option>
            {job.pm_id && !office?.some((p) => p.id === job.pm_id) && <option value={job.pm_id}>…</option>}
            {office?.map((p) => <option key={p.id} value={p.id}>{p.full_name || 'Unnamed user'}</option>)}
          </select>
        </div>
        {job.kind === 'service' && (
          <div className={ROW}>
            <label htmlFor={`${uid}billing`} className={LABEL}>Billing</label>
            <div className="flex min-w-0 flex-col gap-1">
              <select id={`${uid}billing`} className={selectClass} value={job.service_billing ?? 'to_invoice'} disabled={locked}
                onChange={(e) => edit({ type: 'job.update', patch: { service_billing: e.target.value } })}>
                {BILLING_CHOICES.map((b) => <option key={b} value={b}>{BILLING_LABELS[b]}</option>)}
                {job.service_billing === 'covered' && <option value="covered">{BILLING_LABELS.covered}</option>}
              </select>
              <p className={HINT}>Warranty and No charge never show in To invoice. The crew never sees this.</p>
            </div>
          </div>
        )}
        <div className={ROW}>
          <span className={LABEL}>Daily logs</span>
          <label className={`flex min-w-0 items-center gap-2 text-sm max-sm:text-base ${TOUCH}`}>
            <input type="checkbox" className="size-5" checked={job.gc_daily_logs} disabled={locked}
              onChange={(e) => edit({ type: 'job.update', patch: { gc_daily_logs: e.target.checked } })} />
            GC requires daily logs
          </label>
        </div>
        <JobField {...f} name="customer_name" label="Customer name" />
        <SitePicker customerId={job.customer_id} value={job.property_id} disabled={locked} id={`${uid}site`}
          onChange={(site) => edit({ type: 'job.update', patch: site ? { property_id: site.id, site_address: siteAddress(site) } : { property_id: null } })} />
        <JobField {...f} name="site_address" label="Site address" />
        <JobField {...f} name="site_contact" label="Site contact" />
        <p className="flex flex-wrap items-center gap-x-4 border-t border-line2 pt-2 text-sm max-sm:text-base">
          <Link className={LINK} href={`/customers/${job.customer_id}`}>Customer page</Link>
          {job.property_id && <Link className={LINK} href={`/sites/${job.property_id}`}>Site page</Link>}
        </p>
      </div>
    </StudioCard>
  )
}
