/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { example } from '@/lib/estimate-fixture'
import { buildJobPayload } from '@/lib/job-baseline'
import type { McpCtx } from './session'

const m = vi.hoisted(() => ({ data: null as any }))
vi.mock('@/lib/estimate-data', async (orig) => ({ ...(await orig<object>()), fetchEstimateData: vi.fn(async () => m.data) }))
const p = vi.hoisted(() => ({ project: null as any }))
vi.mock('@/lib/project', async (orig) => ({
  ...(await orig<object>()),
  fetchProject: vi.fn(async () => p.project),
  fetchProjectJobs: vi.fn(async () => [{ id: 'j1', job_number: 50, phase_no: 1 }, { id: 'j3', job_number: 50, phase_no: 3 }, { id: 'old', job_number: 50, phase_no: 2 }]),
}))

const { jobTools } = await import('./jobs')

type Call = [string, ...unknown[]]
/** Recording fake: awaiting any from() chain yields `from(table)`; rpc(fn, args) yields `rpc(fn)`. */
function fake(from: (table: string) => any, rpc: (fn: string) => any = () => ({ data: 'j1', error: null })) {
  const calls: Call[] = []
  const db = {
    from: vi.fn((t: string) => {
      calls.push(['from', t])
      const chain: any = new Proxy({}, {
        get: (_x, p: string) => p === 'then'
          ? (res: any) => res(from(t))
          : (...a: unknown[]) => { calls.push([p, t, ...a]); return chain },
      })
      return chain
    }),
    rpc: vi.fn(async (fn: string, args: unknown) => { calls.push(['rpc', fn, args]); return rpc(fn) }),
  }
  return { ctx: { db, userId: 'u1', origin: 'http://x' } as unknown as McpCtx, calls }
}
const rpcArgs = (calls: Call[], fn: string) => calls.find((c) => c[0] === 'rpc' && c[1] === fn)?.[2] as any

beforeEach(() => { m.data = example })

describe('estimate_accept_to_job', () => {
  const rows = (t: string) => ({
    data: t === 'estimates' ? { is_project: false } : t === 'jobs' ? { id: 'j1', job_number: 1042, phase_no: null, status: 'active' }
      : t === 'proposal_signatures' ? { accepted_alternate_ids: ['s2', 'gone'], proposal: { version_id: 'v1' } } : null,
    error: null,
  })
  it("sends the app's own job payload and returns the job number", async () => {
    const f = fake(rows)
    const out: any = await jobTools.estimate_accept_to_job.run(f.ctx, { estimate_id: 'e1' })
    const p = buildJobPayload(example, [])
    const args = rpcArgs(f.calls, 'accept_estimate_to_job')
    expect(args).toEqual({ p_estimate_id: 'e1', p_alternate_ids: [], p_value_cents: p.valueCents, p_baseline: p.baseline, p_materials: p.materials })
    expect(out).toMatchObject({ job_id: 'j1', job_number: 1042, crew_text_warnings: [] })
    expect(jobTools.estimate_accept_to_job.annotations).toEqual({ destructiveHint: true })
  })
  it('defaults to the alternates the customer signed for, and passes the job number and Jobber job when given', async () => {
    m.data = { ...example, version: { ...example.version, locked_at: '2026-12-01' } }
    const f = fake(rows)
    await jobTools.estimate_accept_to_job.run(f.ctx, { estimate_id: 'e1', job_number: 7, jobber_job_id: 'jb1' })
    const p = buildJobPayload(m.data, ['s2'])
    expect(rpcArgs(f.calls, 'accept_estimate_to_job')).toMatchObject({ p_alternate_ids: ['s2'], p_value_cents: p.valueCents, p_job_number: 7, p_jobber_job_id: 'jb1' })
    expect(p.valueCents).toBeGreaterThan(buildJobPayload(example, []).valueCents)
  })
  it('refuses an id that is not an alternate of the estimate', async () => {
    await expect(jobTools.estimate_accept_to_job.run(fake(rows).ctx, { estimate_id: 'e1', alternate_ids: ['s1'] }))
      .rejects.toThrow('s1 is not an alternate section of this estimate.')
  })
  it('refuses a change order', async () => {
    m.data = { ...example, estimate: { ...example.estimate, change_order_job_id: 'j9', change_order_no: 1 } }
    const f = fake(rows)
    await expect(jobTools.estimate_accept_to_job.run(f.ctx, { estimate_id: 'e1' })).rejects.toThrow('Use change_order_approve.')
    expect(f.calls.some((c) => c[0] === 'rpc')).toBe(false)
  })
  it("passes the database's refusal through", async () => {
    const f = fake(rows, () => ({ data: null, error: { message: 'estimate is already accepted' } }))
    await expect(jobTools.estimate_accept_to_job.run(f.ctx, { estimate_id: 'e1' })).rejects.toThrow('estimate is already accepted')
  })
  it('already accepted with no live job (legacy, or its job was cancelled): makes the job from the accepted alternates, as the Create job banner does', async () => {
    m.data = { ...example, estimate: { ...example.estimate, status: 'accepted', accepted_alternate_ids: ['s2'] } }
    let jobReads = 0
    const f = fake((t) => ({
      data: t === 'estimates' ? { is_project: false } : t === 'jobs' ? (jobReads++ ? { id: 'j7', job_number: 1043, phase_no: null, status: 'active' } : null) : null,
      error: null,
    }), () => ({ data: 'j7', error: null }))
    const out: any = await jobTools.estimate_accept_to_job.run(f.ctx, { estimate_id: 'e1', job_number: 1043, jobber_job_id: 'jb2' })
    const p = buildJobPayload(m.data, ['s2'])
    expect(rpcArgs(f.calls, 'create_job')).toEqual({ p_estimate_id: 'e1', p_baseline: p.baseline, p_materials: p.materials, p_job_number: 1043, p_jobber_job_id: 'jb2' })
    expect(rpcArgs(f.calls, 'accept_estimate_to_job')).toBeUndefined()
    expect(out).toMatchObject({ job_id: 'j7', job_number: 1043, alternate_ids: ['s2'] })
  })
  it('already accepted with a live job: says so and writes nothing', async () => {
    m.data = { ...example, estimate: { ...example.estimate, status: 'accepted' } }
    const f = fake(rows)
    await expect(jobTools.estimate_accept_to_job.run(f.ctx, { estimate_id: 'e1' })).rejects.toThrow('already accepted and has job J-1042.')
    expect(f.calls.some((c) => c[0] === 'rpc')).toBe(false)
  })
  it('already accepted: the alternates are the accepted ones, not new ones', async () => {
    m.data = { ...example, estimate: { ...example.estimate, status: 'accepted' } }
    const f = fake((t) => ({ data: t === 'jobs' ? null : { is_project: false }, error: null }))
    await expect(jobTools.estimate_accept_to_job.run(f.ctx, { estimate_id: 'e1', alternate_ids: ['s2'] })).rejects.toThrow('alternate_ids')
    expect(f.calls.some((c) => c[0] === 'rpc')).toBe(false)
  })
  it('accepts every open phase of a project in one call', async () => {
    const phase = (id: string, phase_no: number) => ({ ...example, estimate: { ...example.estimate, id, phase_no, parent_estimate_id: 'p1' } })
    const datas: Record<string, any> = { ph1: phase('ph1', 1), ph3: phase('ph3', 3) }
    const { fetchEstimateData } = await import('@/lib/estimate-data')
    vi.mocked(fetchEstimateData).mockImplementation(async (_db, id) => datas[id])
    p.project = { phases: [{ id: 'ph1', phase_no: 1, status: 'sent' }, { id: 'ph2', phase_no: 2, status: 'accepted' }, { id: 'ph3', phase_no: 3, status: 'draft' }] }
    const f = fake((t) => ({ data: t === 'estimates' ? { is_project: true } : null, error: null }), () => ({ data: ['j1', 'j3'], error: null }))
    const out: any = await jobTools.estimate_accept_to_job.run(f.ctx, { estimate_id: 'p1', phase_alternates: { ph3: ['s2'] }, job_number: 50 })
    const args = rpcArgs(f.calls, 'accept_project_to_jobs')
    expect(args.p_project_id).toBe('p1')
    expect(args.p_job_number).toBe(50)
    expect(args.p_phases.map((x: any) => [x.estimate_id, x.alternate_ids, x.value_cents])).toEqual([
      ['ph1', [], buildJobPayload(datas.ph1, []).valueCents],
      ['ph3', ['s2'], buildJobPayload(datas.ph3, ['s2']).valueCents],
    ])
    expect(out.jobs).toEqual([{ job_id: 'j1', job_number: 50, phase_no: 1 }, { job_id: 'j3', job_number: 50, phase_no: 3 }])
    await expect(jobTools.estimate_accept_to_job.run(f.ctx, { estimate_id: 'p1', phase_alternates: { ph2: [] } }))
      .rejects.toThrow('ph2 is not an open phase of this project.')
    vi.mocked(fetchEstimateData).mockImplementation(async () => m.data)
  })
})

describe('change_order_approve', () => {
  const co = { ...example, estimate: { ...example.estimate, change_order_job_id: 'j9', change_order_no: 2 } }
  const rows = () => ({ data: null, error: null })
  it('approves with the app payload, recorded as approved by the customer named', async () => {
    m.data = co
    const f = fake(rows, () => ({ data: 'j9', error: null }))
    const out: any = await jobTools.change_order_approve.run(f.ctx, { estimate_id: 'e1', alternate_ids: ['s2'], approved_by: 'Bob Customer', method: 'email', note: 'per Bob' })
    const p = buildJobPayload(co, ['s2'])
    expect(rpcArgs(f.calls, 'approve_change_order')).toEqual({
      p_estimate_id: 'e1', p_alternate_ids: ['s2'], p_value_cents: p.valueCents, p_baseline: p.baseline, p_materials: p.materials,
      p_approved_by: 'Bob Customer', p_method: 'email', p_note: 'per Bob',
    })
    expect(f.calls.some((c) => c[1] === 'profiles')).toBe(false)
    expect(out).toMatchObject({ approved: true, job_id: 'j9', change_order: 'CO-2' })
    expect(jobTools.change_order_approve.annotations).toEqual({ destructiveHint: true })
  })
  it('refuses an estimate that is not a change order, and an unknown method', async () => {
    await expect(jobTools.change_order_approve.run(fake(rows).ctx, { estimate_id: 'e1', approved_by: 'Bob', method: 'email' })).rejects.toThrow('Use estimate_accept_to_job.')
    m.data = co
    await expect(jobTools.change_order_approve.run(fake(rows).ctx, { estimate_id: 'e1', approved_by: 'Bob', method: 'fax' })).rejects.toThrow('method')
  })
  it('refuses a missing or blank approved_by', async () => {
    m.data = co
    for (const approved_by of [undefined, '   ']) {
      const f = fake(rows)
      await expect(jobTools.change_order_approve.run(f.ctx, { estimate_id: 'e1', approved_by, method: 'email' }))
        .rejects.toThrow("Give approved_by: who approved it on the customer's side.")
      expect(f.calls.some((c) => c[0] === 'rpc')).toBe(false)
    }
  })
})

describe('scope_to_tasks', () => {
  const mat = { id: 'm1', job_id: 'j1', description: 'Dome camera', unit: 'ea', quantity: 4, part_number: '', manufacturer: '', device_type: 'camera', sort_order: 1 }
  const rows = (t: string) => ({
    data: t === 'jobs' ? { id: 'j1', scope_of_work: '- Install 4 dome cameras at $500 each\n- Pull cable to the rack' }
      : t === 'job_materials' ? [mat] : t === 'tasks' ? { sort_order: 7 } : null,
    error: null,
  })
  it('proposes tasks without writing anything', async () => {
    const f = fake(rows)
    const out: any = await jobTools.scope_to_tasks.run(f.ctx, { job_id: 'j1' })
    expect(out.tasks.length).toBeGreaterThan(0)
    expect(out.tasks[0]).toHaveProperty('key')
    expect(f.calls.some((c) => ['insert', 'upsert'].includes(c[0]))).toBe(false)
    expect(jobTools.scope_to_tasks.annotations).toBeUndefined()
  })
  it('with apply, creates the chosen tasks, crew-safe, after the highest sort order', async () => {
    const f = fake(rows)
    const preview: any = await jobTools.scope_to_tasks.run(fake(rows).ctx, { job_id: 'j1' })
    const keys = preview.tasks.slice(0, 2).map((t: any) => t.key)
    const out: any = await jobTools.scope_to_tasks.run(f.ctx, { job_id: 'j1', apply: true, only_keys: keys, assignee_ids: ['t1'] })
    const insert = f.calls.find((c) => c[0] === 'insert' && c[1] === 'tasks')![2] as any[]
    expect(insert.map((r) => r.sort_order)).toEqual([8, 9])
    expect(insert.every((r) => !r.title.includes('$') && !r.description.includes('$'))).toBe(true)
    expect(out.created.map((c: any) => c.task_id)).toEqual(insert.map((r) => r.id))
    const assignees = f.calls.find((c) => c[0] === 'upsert' && c[1] === 'task_assignees')![2] as any[]
    expect(assignees.map((a) => a.user_id)).toEqual(['t1', 't1'])
  })
  it('refuses an unknown key', async () => {
    await expect(jobTools.scope_to_tasks.run(fake(rows).ctx, { job_id: 'j1', apply: true, only_keys: ['nope'] }))
      .rejects.toThrow('Unknown task key: nope')
  })
})
