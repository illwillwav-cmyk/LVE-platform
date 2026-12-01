import type { Database } from '@/lib/database.types'
import { jobLabel } from '@/lib/job-common'

export type FlowStep = 'walk' | 'estimate' | 'job' | 'invoice'
export type FlowStepState = 'done' | 'current' | 'upcoming' | 'skipped'
export type FlowAction = 'convert' | 'send' | 'accept' | 'approve' | 'revise'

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
}

export interface FlowState {
  steps: FlowStepItem[]
  next: FlowNext | null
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
  if (est.parent_estimate_id) {
    next = { label: 'Open project', href: `/estimates/${est.parent_estimate_id}` }
  } else if (est.status === 'accepted' && job) {
    next = { label: `Open job ${jobLabel(job.job_number, job.phase_no)}`, href: `/jobs/${job.id}` }
  } else if (est.status === 'draft') {
    next = { label: 'Send proposal', action: 'send' }
  } else if (est.status === 'sent' || est.status === 'viewed') {
    next = isCo ? { label: 'Approve change order', action: 'approve' } : { label: 'Accept and create job', action: 'accept' }
  } else if (est.status === 'declined' || est.status === 'expired') {
    next = { label: 'Revise', action: 'revise' }
  }

  return { steps, next }
}

export function jobFlow(
  job: { id?: string; status: Database['public']['Enums']['job_status']; estimate_id: string | null; job_number: number; phase_no?: number | null },
  walk: { id: string } | null,
  est: { estimate_number: number | null; jobber_quote_url: string | null } | null,
  openProblems: number,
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
  if (job.status === 'active' && openProblems > 0) {
    next = {
      label: `See problems (${openProblems})`,
      href: job.id ? `/jobs/${job.id}?tab=roadblocks` : '/roadblocks?kind=problem',
    }
  } else if (job.status === 'active' && job.id) {
    next = { label: 'Close out job', href: `/jobs/${job.id}?tab=closeout` }
  } else if (complete) {
    next = {
      label: 'Invoice in Jobber',
      href: invoiceUrl ?? JOBBER_FALLBACK_URL,
    }
  }

  return {
    steps: [walkStep, estStep, jobStep, invoiceStep],
    next,
  }
}
