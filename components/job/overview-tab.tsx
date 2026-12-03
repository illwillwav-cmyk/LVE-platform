'use client'

import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useId, useState } from 'react'
import { CrewTextWarning } from '@/components/crew-text-warning'
import { ContractLine } from '@/components/job/change-orders-tab'
import { JobSetupCard } from '@/components/job/setup-card'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { jobLabel } from '@/lib/job-common'
import { siteAddress } from '@/lib/customers'
import { JOB_STATUSES, type JobData, type JobEdit, type JobStatus } from '@/lib/jobs'
import { BILLING_CHOICES, BILLING_LABELS } from '@/lib/service-calls'
import { createClient } from '@/lib/supabase/client'

type TextField = 'title' | 'customer_name' | 'site_address' | 'site_contact' | 'details' | 'scope_of_work'

const selectClass = 'h-8 w-full rounded-md border bg-background px-2 text-sm'

// `office` is loaded by the page: a query first created while this renders would update the page mid-render.
export function OverviewTab({ data, office, edit, onGoTab, plan, planRetry }: {
  data: JobData
  office: { id: string; full_name: string }[] | undefined // the office users a PM is picked from
  edit: (e: JobEdit) => void
  onGoTab: (q: Record<string, string>) => void
  plan: { hasVisit: boolean; hasCheckin: boolean; unordered: number } | null   // the flow bar's read; null while unknown
  planRetry?: () => void   // set when that read failed
}) {
  const { job } = data
  const locked = job.status === 'cancelled' // nothing on a cancelled job can be changed
  const [confirmCancel, setConfirmCancel] = useState(false)
  const uid = useId()
  const [typed, setTyped] = useState<Partial<Record<TextField, string>>>({})   // for the price warning while typing; left, the saved (optimistic) text speaks

  // Saved when the field is left (or on Enter in a one-line field); the key puts back the old text if the save fails.
  // `crew`: the crew reads it, so a price-like text warns under the box (the save still goes ahead).
  function field(name: TextField, label: string, hint?: string, placeholder?: string, crew = false) {
    const multiline = name === 'details' || name === 'scope_of_work'
    const Control = multiline ? Textarea : Input
    return (
      <div className="flex flex-col gap-1">
        <label htmlFor={uid + name} className="text-sm font-medium">{label}</label>
        <Control
          id={uid + name}
          key={job[name]}
          defaultValue={job[name]}
          readOnly={locked}
          placeholder={placeholder}
          aria-describedby={hint ? `${uid}${name}-hint` : undefined}
          onChange={crew ? (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setTyped((t) => ({ ...t, [name]: e.target.value })) : undefined}
          onKeyDown={multiline ? undefined : (e: React.KeyboardEvent<HTMLElement>) => e.key === 'Enter' && e.currentTarget.blur()}
          onBlur={(e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
            setTyped((t) => ({ ...t, [name]: undefined }))
            if (e.target.value !== job[name]) edit({ type: 'job.update', patch: { [name]: e.target.value } })
          }}
        />
        {hint && <p id={`${uid}${name}-hint`} className="text-xs text-muted-foreground">{hint}</p>}
        {crew && <CrewTextWarning text={typed[name] ?? job[name]} />}
      </div>
    )
  }

  function focusField(name: 'site_address' | 'site_contact' | 'scope_of_work') {
    const el = document.getElementById(uid + name)
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    el.focus()
  }

  return (
    <div className="flex max-w-xl flex-col gap-3">
      <JobSetupCard job={job} edit={edit} onFocusField={focusField} onGoTab={onGoTab} plan={plan} planRetry={planRetry} />
      <ContractLine jobId={job.id} baseline={data.baseline} hasEstimate={!!job.estimate_id} />
      {field('title', 'Title', 'Visible to the crew', undefined, true)}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${uid}status`} className="text-sm font-medium">Status</label>
          {job.status === 'cancelled' ? (
            <p id={`${uid}status`} className="flex h-8 items-center text-sm">Cancelled</p>
          ) : (
            <select
              id={`${uid}status`}
              className={selectClass}
              value={job.status}
              onChange={(e) => {
                const status = e.target.value as JobStatus
                if (status === 'cancelled') setConfirmCancel(true)
                else edit({ type: 'job.update', patch: { status } })
              }}
            >
              {/* An install job completes only through the Closeout tab; a service call completes here. A complete job can be reopened here. */}
              {JOB_STATUSES.filter((s) => job.status === 'complete' ? s.id !== 'cancelled' : s.id !== 'complete' || job.kind === 'service')
                .map((s) => <option key={s.id} value={s.id}>{s.id === 'active' && job.status === 'complete' ? 'Active (reopen)' : s.label}</option>)}
            </select>
          )}
          {job.status === 'active' && job.kind === 'install' && (
            <Link href={`/jobs/${job.id}?tab=closeout`} className="text-sm underline">Complete the job from the Closeout tab</Link>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${uid}pm`} className="text-sm font-medium">PM</label>
          <select
            id={`${uid}pm`}
            className={selectClass}
            value={job.pm_id ?? ''}
            disabled={locked}
            onChange={(e) => edit({ type: 'job.update', patch: { pm_id: e.target.value || null } })}
          >
            <option value="">No PM</option>
            {job.pm_id && !office?.some((p) => p.id === job.pm_id) && <option value={job.pm_id}>…</option>}
            {office?.map((p) => <option key={p.id} value={p.id}>{p.full_name || 'Unnamed user'}</option>)}
          </select>
        </div>
      </div>
      {job.kind === 'service' && (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${uid}billing`} className="text-sm font-medium">Billing</label>
          <select id={`${uid}billing`} className={selectClass} value={job.service_billing ?? 'to_invoice'} disabled={locked}
            onChange={(e) => edit({ type: 'job.update', patch: { service_billing: e.target.value } })}>
            {BILLING_CHOICES.map((b) => <option key={b} value={b}>{BILLING_LABELS[b]}</option>)}
            {job.service_billing === 'covered' && <option value="covered">{BILLING_LABELS.covered}</option>}
          </select>
          <p className="text-xs text-muted-foreground">Warranty and No charge never show in To invoice. The crew never sees this.</p>
        </div>
      )}
      {field('customer_name', 'Customer name')}
      <SitePicker customerId={job.customer_id} value={job.property_id} disabled={locked} id={`${uid}site`}
        onChange={(site) => edit({ type: 'job.update', patch: site ? { property_id: site.id, site_address: siteAddress(site) } : { property_id: null } })} />
      {field('site_address', 'Site address')}
      <p className="flex gap-4 text-sm">
        <Link className="underline" href={`/customers/${job.customer_id}`}>Customer page</Link>
        {job.property_id && <Link className="underline" href={`/sites/${job.property_id}`}>Site page</Link>}
      </p>
      {field('site_contact', 'Site contact')}
      {field('scope_of_work', 'Scope of work', 'Visible to the crew. Never put prices here.',
        job.estimate ? 'What the crew is there to do. Starts as the proposal’s scope of work.' : 'What the crew is there to do.', true)}
      {field('details', 'Details', 'Visible to the crew. Never put prices here.', undefined, true)}
      <p className="text-sm text-muted-foreground">
        {job.estimate ? (
          <>
            From estimate{' '}
            <Link className="underline" href={`/estimates/${job.estimate.id}?version=${job.baseline_version_id}`}>
              E-{job.estimate.estimate_number} v{job.baselineVersionNo}
            </Link>
          </>
        ) : 'No estimate'}
      </p>

      <Dialog open={confirmCancel} onOpenChange={setConfirmCancel}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel {jobLabel(job.job_number, job.phase_no)}?</DialogTitle>
          </DialogHeader>
          <p className="text-sm">This cannot be undone. Its techs stop seeing it now{job.estimate ? ', and the estimate can then be revised' : ''}.</p>
          {job.phase_no && (
            <p className="text-sm">The other phases of this project are not affected, and this phase can be accepted again as {jobLabel(job.job_number, job.phase_no)}.</p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmCancel(false)}>Keep the job</Button>
            <Button
              variant="destructive"
              onClick={() => {
                setConfirmCancel(false)
                edit({ type: 'job.update', patch: { status: 'cancelled' } })
              }}
            >
              Cancel the job
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// The job's site links it to every other job there: the crew on any of them reads the others' prints, notes and reports.
function SitePicker({ customerId, value, disabled, id, onChange }: {
  customerId: string; value: string | null; disabled: boolean; id: string
  onChange: (site: { id: string; street1: string; street2: string; city: string; province: string; postal_code: string } | null) => void
}) {
  const { data: sites } = useQuery({
    queryKey: ['customer-sites', customerId],
    queryFn: async () => {
      const { data, error } = await createClient().from('properties').select('id, street1, street2, city, province, postal_code, name, is_archived')
        .eq('customer_id', customerId).order('street1')
      if (error) throw error
      return data
    },
  })
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">Site</label>
      <select id={id} className={selectClass} value={value ?? ''} disabled={disabled || !sites}
        onChange={(e) => onChange(sites?.find((s) => s.id === e.target.value) ?? null)}>
        <option value="">No site</option>
        {sites?.filter((s) => !s.is_archived || s.id === value).map((s) => (
          <option key={s.id} value={s.id}>{[s.name, siteAddress(s)].filter(Boolean).join(' · ') || 'No address'}</option>
        ))}
      </select>
      <p className="text-xs text-muted-foreground">The crew on any job at this site also sees the other jobs&apos; prints, notes and daily reports.</p>
    </div>
  )
}
