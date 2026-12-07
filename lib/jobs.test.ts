import { expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { applyJobEdit, baselineMoney, fetchFieldJob, fetchJob, JOB_STATUSES, jobStatusTone, saveJobEdit, type JobData, type JobEdit } from './jobs'
import { sumMoney } from './pricing'

const at = '2026-11-14T00:00:00Z'
const base = (section_id: string, o: Partial<JobData['baseline'][number]>): JobData['baseline'][number] => ({
  id: `b-${section_id}`, created_at: at, change_order_id: null, job_id: 'j1', section_id, section_name: section_id, sort_order: 1, is_alternate: false,
  material_cost_cents: 0, labour_cost_cents: 0, overhead_cents: 0, material_sell_cents: 0, labour_sell_cents: 0, sell_cents: 0,
  labour_hours: 0, labour_material_cost_cents: 0, labour_material_sell_cents: 0, ...o,
})
// The two baseline rows lib/job-baseline.test.ts builds from the worked example.
const s1 = base('s1', { material_cost_cents: 253855, labour_cost_cents: 139500, labour_hours: 31, overhead_cents: 39336,
  material_sell_cents: 363013, labour_sell_cents: 230175, sell_cents: 593188 })
const s2 = base('s2', { is_alternate: true, sort_order: 2, material_cost_cents: 78610, labour_cost_cents: 35100, labour_hours: 7.6,
  overhead_cents: 11371, material_sell_cents: 112412, labour_sell_cents: 57915, sell_cents: 170327 })
const row = s1

const d: JobData = {
  job: {
    id: 'j1', created_at: at, job_number: 1001, estimate_id: 'e1', baseline_version_id: 'v1', title: 'Test', status: 'active',
    customer_id: 'c1', property_id: null, customer_name: 'C', site_address: '', site_contact: '', details: '', scope_of_work: '', pm_id: null,
    project_estimate_id: null, phase_no: null, project_key: 'j1', setup_hidden: [], jobber_job_id: null, warranty_start: null, warranty_months: 12, completed_at: null, completed_by: null,
    kind: 'install', service_billing: null, device_id: null, warranty_of_job_id: null, gc_daily_logs: false,
    estimate: { id: 'e1', estimate_number: 1001 }, project: null, baselineVersionNo: 1,
  },
  baseline: [s1, s2],
  materials: [],
}
const e: JobEdit = { type: 'job.update', patch: { site_contact: 'Sam 555-0100' } }

// A hand-rolled fake db: from('jobs').update(patch).eq('id', id).select('id') resolves to what the test sets.
let calls: unknown[] = []
let result: { data: { id: string }[] | null; error: { message: string } | null } = { data: [{ id: 'j1' }], error: null }
const db = {
  from: (table: string) => ({
    update: (patch: unknown) => ({
      eq: (_col: string, id: string) => ({
        select: async () => { calls.push({ table, op: 'update', patch, id }); return result },
      }),
    }),
  }),
} as unknown as SupabaseClient<Database>

it('applies a job edit and is idempotent', () => { const once = applyJobEdit(d, e); expect(once.job.site_contact).toBe('Sam 555-0100'); expect(applyJobEdit(once, e)).toEqual(once) })
it('maps a baseline row to pricing Money with cost before overhead', () => expect(baselineMoney(row)).toMatchObject({
  costCents: 393355, sellCents: 593188, overheadCents: 39336, marginBp: 2706, labourHours: 31 }))
it('totals the baseline through the pricing module', () => expect(sumMoney([baselineMoney(s1), baselineMoney(s2)]).sellCents).toBe(763515))
it('saves the patch to that job only', async () => { calls = []; result = { data: [{ id: 'j1' }], error: null }; await saveJobEdit(db, 'j1', e)
  expect(calls).toEqual([{ table: 'jobs', op: 'update', patch: { site_contact: 'Sam 555-0100' }, id: 'j1' }]) })
it('says so when the job is gone', async () => { result = { data: [], error: null }
  await expect(saveJobEdit(db, 'j1', e)).rejects.toThrow('This job no longer exists') })
it('passes a database refusal through in its own words', async () => { result = { data: null, error: { message: 'a cancelled job cannot be reopened' } }
  await expect(saveJobEdit(db, 'j1', { type: 'job.update', patch: { status: 'active' } })).rejects.toThrow('a cancelled job cannot be reopened') })
it('edits the scope of work like any other job text', () =>
  expect(applyJobEdit(d, { type: 'job.update', patch: { scope_of_work: 'Install 16' } }).job.scope_of_work).toBe('Install 16'))

// A job made from a site has no estimate, no version and no baseline: both job pages still load it.
const { estimate: _e, project: _p, baselineVersionNo: _v, ...jobRow } = d.job // eslint-disable-line @typescript-eslint/no-unused-vars
const row0 = { ...jobRow, estimate_id: null, baseline_version_id: null }
const reads = (tables: Record<string, unknown>, rpcs: Record<string, unknown> = {}) => {
  const chain = (data: unknown) => {
    const c: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'order', 'range']) c[m] = () => c
    c.maybeSingle = async () => ({ data, error: null })
    c.then = (ok: (v: unknown) => unknown) => ok({ data, error: null })
    return c
  }
  return { from: (t: string) => chain(tables[t]), rpc: (name: string) => chain(rpcs[name] ?? null) } as unknown as SupabaseClient<Database>
}
it('loads an office job with no estimate', async () => {
  const got = await fetchJob(reads({ jobs: { ...row0, estimate: null, project: null, version: null }, job_baseline: [], job_materials: [] }), 'j1')
  expect(got.job).toMatchObject({ estimate_id: null, estimate: null, project: null, baselineVersionNo: null })
  expect(got.baseline).toEqual([])
})
it('loads a field job with no estimate: one empty job_budget row, no budget', async () => {
  const got = await fetchFieldJob(reads({ jobs: row0, job_materials: [] }, { job_budget: [{ job_id: 'j1', estimate_number: null, version_no: null, project_title: null,
    section_id: null, section_name: null, sort_order: null, is_alternate: null, labour_hours: null, material_cost_cents: null }],
  job_hours_used: [{ job_id: 'j1', section_id: null, hours: '1.5' }] }), 'j1')
  expect(got.job).toMatchObject({ estimate: null, project: null, baselineVersionNo: null })
  expect(got.budget).toEqual([])
  // hours only: a job with no estimate still shows the hours its crew used
  expect(got.hoursUsed).toEqual([{ section_id: null, hours: 1.5 }])
})

it('jobStatusTone maps every JOB_STATUSES id', () => {
  expect(JOB_STATUSES.map((s) => jobStatusTone(s.id))).toEqual(['prog', 'done', 'todo'])
})
