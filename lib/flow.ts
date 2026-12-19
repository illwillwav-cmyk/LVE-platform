import type { Database } from '@/lib/database.types'
import { jobLabel } from '@/lib/job-common'

export type FlowStep = 'walk' | 'estimate' | 'job' | 'invoice'
export type FlowStepState = 'done' | 'current' | 'upcoming' | 'skipped'
export type FlowAction = 'convert' | 'send' | 'follow_up' | 'accept' | 'approve' | 'revise' | 'complete' | 'invoiced'

export interface FlowStepItem {
  step: FlowStep
  state: FlowStepState
  href: string | null
  label: string
}

export interface FlowNext {
  label: string
  href?: string
  action?: FlowAction
  reason?: string   // why this is next, under the button ("3 items not ordered")
}

export interface FlowState {
  steps: FlowStepItem[]   // empty: a service call, which shows only its next step
  next: FlowNext | null
  also?: FlowNext   // a second, outlined button beside next
}

const JOBBER_FALLBACK_URL = 'https://secure.getjobber.com/quotes'

export function walkFlow(
  walk: { converted_estimate_id: string | null; customer_id: string | null; estimateNumber?: number | null },
  canConvert: boolean,
): FlowState {
  if (walk.converted_estimate_id) {
    const estHref = `/estimates/${walk.converted_estimate_id}`
    const estLabel = walk.estimateNumber != null ? `Open estimate E-${walk.estimateNumber}` : 'Open estimate'
    return {
      steps: [
        { step: 'walk', state: 'done', href: null, label: 'Walk' },
        { step: 'estimate', state: 'current', href: estHref, label: walk.estimateNumber != null ? `E-${walk.estimateNumber}` : 'Estimate' },
        { step: 'job', state: 'upcoming', href: null, label: 'Job' },
        { step: 'invoice', state: 'upcoming', href: null, label: 'In Jobber' },
      ],
      next: { label: estLabel, href: estHref },
    }
  }

  return {
    steps: [
      { step: 'walk', state: 'current', href: null, label: 'Walk' },
      { step: 'estimate', state: 'upcoming', href: null, label: 'Estimate' },
      { step: 'job', state: 'upcoming', href: null, label: 'Job' },
      { step: 'invoice', state: 'upcoming', href: null, label: 'In Jobber' },
    ],
    next: canConvert ? { label: 'Convert to estimate', action: 'convert' } : null,
  }
}

export function estimateFlow(
  est: {
    id: string
    status: Database['public']['Enums']['estimate_status']
    is_template: boolean
    parent_estimate_id: string | null
    estimate_number: number | null
    jobber_quote_url: string | null
    change_order_job_id?: string | null
    change_order_no?: number | null
  },
  walk: { id: string } | null,
  job: { id: string; job_number: number; phase_no: number | null } | null,   // a change order's: its own job
  signedBy: string | null = null,   // who signed the current version's proposal on its link
): FlowState | null {
  if (est.is_template) return null

  const walkStep: FlowStepItem = walk
    ? { step: 'walk', state: 'done', href: `/walks/${walk.id}`, label: 'Walk' }
    : { step: 'walk', state: 'skipped', href: null, label: 'No walk' }

  const estLabel = est.estimate_number != null ? `E-${est.estimate_number}` : 'Estimate'
  // a change order's job exists before it is approved; its estimate step is done once approved
  const isCo = !!est.change_order_job_id
  const hasJob = job !== null && (!isCo || est.status === 'accepted')
  const jobStep: FlowStepItem = job && (hasJob || isCo)
    ? { step: 'job', state: hasJob ? 'current' : 'upcoming', href: `/jobs/${job.id}`, label: jobLabel(job.job_number, job.phase_no) }
    : { step: 'job', state: 'upcoming', href: null, label: 'Job' }

  const invoiceStep: FlowStepItem = {
    step: 'invoice',
    state: 'upcoming',
    href: est.jobber_quote_url || null,
    label: 'In Jobber',
  }

  const steps: FlowStepItem[] = [
    walkStep,
    { step: 'estimate', state: hasJob ? 'done' : 'current', href: null, label: estLabel },
    jobStep,
    invoiceStep,
  ]

  let next: FlowNext | null = null
  let also: FlowNext | undefined
  const acceptNext: FlowNext = isCo ? { label: 'Approve change order', action: 'approve' } : { label: 'Accept and create job', action: 'accept' }
  if (est.parent_estimate_id) {
    next = { label: 'Open project', href: `/estimates/${est.parent_estimate_id}`, reason: 'This phase is sent and accepted from its project.' }
  } else if (est.status === 'accepted' && job) {
    next = { label: `Open job ${jobLabel(job.job_number, job.phase_no)}`, href: `/jobs/${job.id}`, reason: 'Accepted. The work goes on in the job.' }
  } else if (est.status === 'draft') {
    next = { label: 'Send proposal', action: 'send', reason: 'The customer hasn’t been sent this yet.' }
  } else if ((est.status === 'sent' || est.status === 'viewed') && signedBy) {
    next = { ...acceptNext, reason: `Signed by ${signedBy}. ${isCo ? 'Approve it to add it to the job.' : 'Accept it to create the job.'}` }
  } else if (est.status === 'sent' || est.status === 'viewed') {
    // Not signed yet: chase it. A yes by phone or email is still accepted by hand, so Accept stays beside it.
    next = {
      label: 'Follow up with customer', action: 'follow_up',
      reason: est.status === 'viewed' ? 'The customer opened the proposal but hasn’t signed it.' : 'Sent. The customer hasn’t opened it yet.',
    }
    also = acceptNext
  } else if (est.status === 'declined' || est.status === 'expired') {
    next = { label: 'Revise', action: 'revise', reason: est.status === 'declined' ? 'The customer declined it.' : 'The proposal expired.' }
  }

  return { steps, next, ...(also ? { also } : {}) }
}

export function jobFlow(
  job: { id?: string; status: Database['public']['Enums']['job_status']; estimate_id: string | null; job_number: number; phase_no?: number | null
         customer_id?: string; property_id?: string | null; setup_hidden?: string[] },
  walk: { id: string } | null,
  est: { estimate_number: number | null; jobber_quote_url: string | null } | null,
  openProblems: number,
  // Is a visit on the schedule (not cancelled), has anyone checked in, is anyone on the job (a visit's crew or a task's
  // assignee), and how many material lines aren't covered (job_flow_counts)? null while unknown: no step is guessed.
  plan: { hasVisit: boolean; hasCrew: boolean; hasCheckin?: boolean; unordered?: number } | null = null,
): FlowState {
  const walkStep: FlowStepItem = walk
    ? { step: 'walk', state: 'done', href: `/walks/${walk.id}`, label: 'Walk' }
    : { step: 'walk', state: 'skipped', href: null, label: 'No walk' }

  // A job made from a site has no estimate (and so no walk behind one): both steps are skipped.
  const estStep: FlowStepItem = job.estimate_id === null
    ? { step: 'estimate', state: 'skipped', href: null, label: 'No estimate' }
    : {
      step: 'estimate',
      state: 'done',
      href: `/estimates/${job.estimate_id}`,
      label: est?.estimate_number != null ? `E-${est.estimate_number}` : 'Estimate',
    }

  const complete = job.status === 'complete'
  const jobStep: FlowStepItem = {
    step: 'job',
    state: complete ? 'done' : 'current',
    href: null,
    label: jobLabel(job.job_number, job.phase_no ?? null),
  }

  const invoiceUrl = est?.jobber_quote_url || null
  const invoiceStep: FlowStepItem = {
    step: 'invoice',
    state: complete ? 'current' : 'upcoming',
    href: invoiceUrl,
    label: 'In Jobber',
  }

  let next: FlowNext | null = null
  const active = job.status === 'active'
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`
  // First visit only nags before work starts (a visit or a check-in); Material until it is all ordered. Neither once
  // the office marked it Not needed, or hid the whole setup list ('all', also every job from before setup lists).
  const setupStep = (key: 'material' | 'visit') =>
    !!plan && (key === 'material' || (!plan.hasVisit && !plan.hasCheckin)) && !(job.setup_hidden ?? []).some((k) => k === key || k === 'all')
  if (active && openProblems > 0) {
    next = {
      label: `See problems (${openProblems})`,
      href: job.id ? `/jobs/${job.id}?tab=roadblocks` : '/roadblocks?kind=problem',
      reason: `${n(openProblems, 'open problem is', 'open problems are')} holding up the crew.`,
    }
  } else if (active && job.id && !plan) {
    next = null   // still loading, or the read failed: never Close out by default
  } else if (active && job.id && plan && setupStep('material') && (plan.unordered ?? 0) > 0) {
    next = { label: 'Order material', href: `/jobs/${job.id}?tab=materials`, reason: `${n(plan.unordered!, 'item', 'items')} not ordered.` }
  } else if (active && job.id && plan && setupStep('visit') && !plan.hasVisit) {
    // Just accepted: the next step is scheduling, not closing out.
    next = { label: 'Schedule first visit', href: `/jobs/${job.id}?tab=plan&visit=new`, reason: 'Nothing is on the schedule yet.' }
  } else if (active && job.id && plan && !plan.hasCrew) {
    next = { label: 'Assign crew', href: `/jobs/${job.id}?tab=tasks`, reason: 'No one is on this job yet.' }
  } else if (active && job.id) {
    next = { label: 'Close out job', href: `/jobs/${job.id}?tab=closeout`, reason: 'In progress. Close it out when the work is done.' }
  } else if (complete) {
    next = {
      label: 'Invoice in Jobber',
      href: invoiceUrl ?? JOBBER_FALLBACK_URL,
      reason: 'Closed out. Ready to invoice.',
    }
  }

  // A finished install is not a dead end: the customer's next call starts here, its warranty suggested from this job.
  const also: FlowNext | undefined = complete && job.customer_id
    ? { label: 'New service call', href: `/service?${new URLSearchParams({ new: 'call', customer: job.customer_id, ...(job.property_id ? { site: job.property_id } : {}) })}` }
    : undefined

  return {
    steps: [walkStep, estStep, jobStep, invoiceStep],
    next,
    ...(also ? { also } : {}),
  }
}

// A service call has no walk, estimate or Jobber quote: only its next step. Schedule → Complete → To invoice.
export function serviceFlow(
  job: { id: string; status: Database['public']['Enums']['job_status']; service_billing: string | null },
  hasVisit: boolean | null,   // null while unknown: no step is guessed
): FlowState {
  let next: FlowNext | null = null
  if (job.status === 'active' && hasVisit === false) {
    next = { label: 'Schedule visit', href: `/jobs/${job.id}?tab=plan&visit=new`, reason: 'This call has no visit on the schedule yet.' }
  } else if (job.status === 'active' && hasVisit) {
    next = { label: 'Complete call', action: 'complete', reason: 'A visit is on the schedule. Complete the call when the work is done.' }
  } else if (job.status === 'complete' && job.service_billing === 'to_invoice') {
    next = { label: 'Mark invoiced', action: 'invoiced', reason: 'Done and billable. Mark it invoiced once it is billed.' }
  }
  return { steps: [], next }
}
