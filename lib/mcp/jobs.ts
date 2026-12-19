// Office only: accepting, change orders and scope → tasks, built with LVE's own TypeScript (the database does not re-price).
import type { SupabaseClient } from '@supabase/supabase-js'
import { approveChangeOrder, CO_METHODS, coLabel, type CoMethod } from '@/lib/change-orders'
import type { Database } from '@/lib/database.types'
import { fetchProposalSignature } from '@/lib/e-signing'
import { fetchEstimateData, type EstimateData } from '@/lib/estimate-data'
import { jobLabel } from '@/lib/job-common'
import { buildJobPayload, buildProjectPayload, crewTextWarnings, projectCrewTextWarnings, samePayload } from '@/lib/job-baseline'
import { fetchEstimateJob } from '@/lib/jobs'
import { fetchProject, fetchProjectJobs, isOpen } from '@/lib/project'
import { createLinkedTasks, decipherScopeToTasks, fetchJobMaterialsForPicker, type ScopeGenerationMode } from '@/lib/task-scope'
import type { Tool } from './rpc'

type Db = SupabaseClient<Database>

const fail = (e: { message: string }) => { throw new Error(e.message) }

function strings(x: unknown, what: string): string[] | undefined {
  if (x === undefined) return undefined
  if (!Array.isArray(x) || x.some((v) => typeof v !== 'string')) throw new Error(`Give ${what} as a list of ids.`)
  return x
}

// Every id must be an alternate section of the estimate's current version.
function checkAlternates(d: EstimateData, ids: string[]) {
  const alts = new Set(d.sections.filter((s) => s.is_alternate).map((s) => s.id))
  for (const id of ids) if (!alts.has(id)) throw new Error(`${id} is not an alternate section of this estimate.`)
  return ids
}

// The proposal scope text per version (it becomes the job's scope of work). Advisory: a failed read gives {}.
async function scopes(db: Db, versionIds: string[]): Promise<Record<string, string>> {
  const { data, error } = await db.from('proposals').select('version_id, scope').in('version_id', versionIds)
  if (error || !Array.isArray(data)) return {}
  return Object.fromEntries(data.map((p) => [p.version_id, p.scope ?? '']))
}

const CHANGED = 'Someone changed this estimate while it was being accepted: the job was made from the earlier numbers. Cancel the job, revise the estimate and accept it again.'

// As the accept dialog: alternates as given, else the ones the customer ticked when signing this version's proposal.
async function acceptEstimate(db: Db, id: string, a: Record<string, unknown>, extra: object) {
  const d = await fetchEstimateData(db, id)
  if (d.estimate.change_order_job_id) throw new Error('This estimate is a change order. Use change_order_approve.')
  const versionId = d.estimate.current_version_id ?? ''
  const given = strings(a.alternate_ids, 'alternate_ids')
  if (d.estimate.status === 'accepted') return createMissingJob(db, d, given, extra)
  const alts = new Set(d.sections.filter((s) => s.is_alternate).map((s) => s.id))
  const chosen = given ? checkAlternates(d, given)
    : d.version.locked_at ? ((await fetchProposalSignature(db, versionId))?.accepted_alternate_ids ?? []).filter((x) => alts.has(x)) : []
  const p = buildJobPayload(d, chosen)
  const { data: jobId, error } = await db.rpc('accept_estimate_to_job', {
    p_estimate_id: id, p_alternate_ids: chosen, p_value_cents: p.valueCents, p_baseline: p.baseline, p_materials: p.materials, ...extra,
  })
  if (error) fail(error)
  const job = await fetchEstimateJob(db, id).catch(() => null)
  const fresh = await fetchEstimateData(db, id).catch(() => null)
  return {
    job_id: jobId, job_number: job?.job_number ?? null, alternate_ids: chosen,
    crew_text_warnings: crewTextWarnings(d, chosen, (await scopes(db, [versionId]))[versionId] ?? ''),
    ...(fresh && !samePayload(p, buildJobPayload(fresh, chosen)) && { warning: CHANGED }),
  }
}

// As the estimate's Create job banner: accepted before jobs existed, or its job was cancelled. The current version is locked,
// so the payload is the accepted alternates' and create_job (blocked in lve_call) only ever gets the app's own numbers.
async function createMissingJob(db: Db, d: EstimateData, given: string[] | undefined, extra: object) {
  const id = d.estimate.id
  const live = await fetchEstimateJob(db, id)
  if (live) throw new Error(`This estimate is already accepted and has job ${jobLabel(live.job_number, live.phase_no)}.`)
  const chosen = d.estimate.accepted_alternate_ids
  if (given && (given.length !== chosen.length || given.some((x) => !chosen.includes(x)))) {
    throw new Error('This estimate is already accepted; its job uses the alternates accepted then. Leave out alternate_ids.')
  }
  const p = buildJobPayload(d, chosen)
  const { data: jobId, error } = await db.rpc('create_job', { p_estimate_id: id, p_baseline: p.baseline, p_materials: p.materials, ...extra })
  if (error) fail(error)
  const job = await fetchEstimateJob(db, id).catch(() => null)
  const versionId = d.estimate.current_version_id ?? ''
  return {
    job_id: jobId, job_number: job?.job_number ?? null, alternate_ids: chosen,
    crew_text_warnings: crewTextWarnings(d, chosen, (await scopes(db, [versionId]))[versionId] ?? ''),
  }
}

// As Accept project: every open phase, in one transaction; each phase's alternates as given, else none.
async function acceptProject(db: Db, id: string, a: Record<string, unknown>, extra: object) {
  const pa = (a.phase_alternates ?? {}) as Record<string, unknown>
  if (typeof pa !== 'object' || Array.isArray(pa)) throw new Error('Give phase_alternates as { phaseId: [alternate ids] }.')
  const open = (await fetchProject(db, id)).phases.filter((p) => isOpen(p.status))
  for (const k of Object.keys(pa)) if (!open.some((p) => p.id === k)) throw new Error(`${k} is not an open phase of this project.`)
  if (!open.length) throw new Error('This project has no open phases to accept.')
  const phases = await Promise.all(open.map(async (p) => {
    const data = await fetchEstimateData(db, p.id)
    return { data, alternateIds: checkAlternates(data, strings(pa[p.id], `phase_alternates.${p.id}`) ?? []) }
  }))
  const payload = buildProjectPayload(phases)
  const { data: jobIds, error } = await db.rpc('accept_project_to_jobs', { p_project_id: id, p_phases: payload, ...extra })
  if (error) fail(error)
  const jobs = (await fetchProjectJobs(db, id).catch(() => [])).filter((j) => (jobIds ?? []).includes(j.id))
  const sc = await scopes(db, phases.map((p) => p.data.estimate.current_version_id ?? ''))
  const changed = []
  for (const { data: d, alternateIds } of phases) {
    const again = await fetchEstimateData(db, d.estimate.id).catch(() => null)
    if (again && !samePayload(buildJobPayload(d, alternateIds), buildJobPayload(again, alternateIds))) changed.push(d.estimate.phase_no)
  }
  return {
    job_ids: jobIds, jobs: jobs.map((j) => ({ job_id: j.id, job_number: j.job_number, phase_no: j.phase_no })),
    crew_text_warnings: projectCrewTextWarnings(phases.map((p) => ({ ...p, scope: sc[p.data.estimate.current_version_id ?? ''] ?? '' }))),
    ...(changed.length && { warning: `Phases ${changed.join(', ')} changed while being accepted: their jobs were made from the earlier numbers. Cancel those jobs, revise the phases and accept them again.` }),
  }
}

const str = { type: 'string' }
const ids = { type: 'array', items: str }

export const jobTools: Record<'estimate_accept_to_job' | 'change_order_approve' | 'scope_to_tasks', Tool> = {
  estimate_accept_to_job: {
    description: "Mark an estimate accepted and create its job, with the frozen budget and material list priced by LVE. alternate_ids defaults to the alternates the customer ticked when signing (none if unsigned). For a project (is_project), every open phase is accepted at once into its jobs; phase_alternates gives each phase's alternates (default none). job_number only when the user picks one (otherwise LVE's next number, or the project's); jobber_job_id links a Jobber job. Returns the job and crew_text_warnings: names the crew will see that look like prices. Not for change orders (use change_order_approve).",
    inputSchema: {
      type: 'object',
      properties: {
        estimate_id: str, alternate_ids: ids, job_number: { type: 'number' }, jobber_job_id: str,
        phase_alternates: { type: 'object', additionalProperties: ids, description: 'Projects: { phase estimate id: [alternate section ids] }.' },
      },
      required: ['estimate_id'],
    },
    annotations: { destructiveHint: true },
    async run(ctx, a) {
      if (typeof a.estimate_id !== 'string') throw new Error('Give estimate_id.')
      if (a.job_number !== undefined && !(Number.isInteger(a.job_number) && a.job_number > 0)) throw new Error('Give job_number as a whole number.')
      if (a.jobber_job_id !== undefined && typeof a.jobber_job_id !== 'string') throw new Error('Give jobber_job_id as text.')
      const extra = { ...(a.job_number !== undefined && { p_job_number: a.job_number }), ...(a.jobber_job_id && { p_jobber_job_id: a.jobber_job_id }) }
      const est = await ctx.db.from('estimates').select('is_project').eq('id', a.estimate_id).maybeSingle()
      if (est.error || !est.data) throw new Error('Estimate not found.')
      return est.data.is_project ? acceptProject(ctx.db, a.estimate_id, a, extra) : acceptEstimate(ctx.db, a.estimate_id, a, extra)
    },
  },
  change_order_approve: {
    description: `Approve a change order estimate: appends its budget and materials (priced by LVE) to its job. approved_by: who approved it on the customer's side (the person who said yes). method: ${CO_METHODS.map((m) => m.id).join(' | ')}. alternate_ids: the alternates approved (default none).`,
    inputSchema: {
      type: 'object',
      properties: {
        estimate_id: str, alternate_ids: ids, approved_by: { type: 'string', description: "Who approved it on the customer's side (the person who said yes)." },
        method: { type: 'string', enum: CO_METHODS.map((m) => m.id) }, note: str,
      },
      required: ['estimate_id', 'approved_by', 'method'],
    },
    annotations: { destructiveHint: true },
    async run(ctx, a) {
      if (typeof a.estimate_id !== 'string') throw new Error('Give estimate_id.')
      if (typeof a.approved_by !== 'string' || !a.approved_by.trim()) throw new Error("Give approved_by: who approved it on the customer's side.")
      const d = await fetchEstimateData(ctx.db, a.estimate_id)
      if (!d.estimate.change_order_job_id) throw new Error('This estimate is not a change order. Use estimate_accept_to_job.')
      if (!CO_METHODS.some((m) => m.id === a.method)) throw new Error(`Give method: ${CO_METHODS.map((m) => m.id).join(', ')}.`)
      const chosen = checkAlternates(d, strings(a.alternate_ids, 'alternate_ids') ?? [])
      await approveChangeOrder(ctx.db, {
        estimateId: a.estimate_id, alternateIds: chosen, payload: buildJobPayload(d, chosen),
        approvedBy: a.approved_by.trim(), method: a.method as CoMethod, note: typeof a.note === 'string' ? a.note : '',
      })
      return { approved: true, job_id: d.estimate.change_order_job_id, change_order: coLabel(d.estimate.change_order_no!), crew_text_warnings: crewTextWarnings(d, chosen) }
    },
  },
  scope_to_tasks: {
    description: "Turn a job's scope of work and materials into crew tasks (prices stripped), as the job's Scope to tasks dialog does. Without apply it only proposes them (nothing is written). apply: true CREATES the included tasks (or only those in only_keys) after the job's last task, assigned to assignee_ids, and returns their ids. mode: smart (default; scope bullets plus phase tasks for unmatched materials) | scope | phases.",
    inputSchema: {
      type: 'object',
      properties: {
        job_id: str, mode: { type: 'string', enum: ['smart', 'scope', 'phases'] }, apply: { type: 'boolean' }, assignee_ids: ids, only_keys: ids,
      },
      required: ['job_id'],
    },
    async run(ctx, a) {
      if (typeof a.job_id !== 'string') throw new Error('Give job_id.')
      const mode = (a.mode ?? 'smart') as ScopeGenerationMode
      if (!['smart', 'scope', 'phases'].includes(mode)) throw new Error('Give mode: smart, scope or phases.')
      const assignees = strings(a.assignee_ids, 'assignee_ids') ?? []
      const keys = strings(a.only_keys, 'only_keys')
      const job = await ctx.db.from('jobs').select('id, scope_of_work').eq('id', a.job_id).maybeSingle()
      if (job.error || !job.data) throw new Error('Job not found.')
      const tasks = decipherScopeToTasks(job.data.scope_of_work ?? '', await fetchJobMaterialsForPicker(ctx.db, a.job_id), mode)
      if (a.apply !== true) return { tasks, note: 'Nothing was created. Call again with apply: true (and only_keys to pick) to create them.' }
      for (const k of keys ?? []) if (!tasks.some((t) => t.key === k)) throw new Error(`Unknown task key: ${k}`)
      const chosen = tasks.filter((t) => (keys ? keys.includes(t.key) : t.included) && t.title.trim())
      if (!chosen.length) throw new Error('No tasks to create.')
      const last = await ctx.db.from('tasks').select('sort_order').eq('job_id', a.job_id).order('sort_order', { ascending: false }).limit(1).maybeSingle()
      if (last.error) fail(last.error)
      const created = await createLinkedTasks(ctx.db, chosen.map((t) => ({
        jobId: a.job_id, title: t.title, description: t.description, priority: t.priority, due_date: t.due_date,
        requires_photo: t.requires_photo, assigneeIds: assignees, materialIds: t.materialIds,
      })), last.data?.sort_order ?? 0)
      return { created: created.map((task_id, i) => ({ task_id, key: chosen[i].key, title: chosen[i].title })) }
    },
  },
}
