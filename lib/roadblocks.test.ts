import { beforeEach, expect, it } from 'vitest'
import { fakeDb, photo1, photo2 } from './field-log-fake'
import type { RequestWithJob } from './material-requests'
import { filterRoadblocks, roadblockTone, materialReason, parseRoadblockFilter, reportRoadblock, ROADBLOCK_REFUSED, unifiedRows, validateRoadblock,
  type RoadblockWithJob } from './roadblocks'

let f: ReturnType<typeof fakeDb>
beforeEach(() => { f = fakeDb() })

const input = { id: 'r1', jobId: 'j', taskId: 't1', reason: ' No power at the head end ', materialRequestId: null, photos: [] as File[] }

it('a reason is required', async () => {
  expect(validateRoadblock({ reason: '  ', taskId: null, materialRequestId: null })).toBe('Say what is wrong.')
  expect(await reportRoadblock(f.db, 'u', { ...input, reason: ' ' })).toEqual({ ok: false, message: 'Say what is wrong.' })
  expect(f.ops).toEqual([])
})

it('material needed must name the task it blocks', () => {
  expect(validateRoadblock({ reason: 'Waiting for material: tape', taskId: null, materialRequestId: 'm1' })).toBe('Pick the task this material blocks.')
  expect(validateRoadblock({ reason: 'Waiting for material: tape', taskId: 't1', materialRequestId: 'm1' })).toBeNull()
  expect(validateRoadblock({ reason: 'Ceiling tiles missing', taskId: null, materialRequestId: null })).toBeNull()
})

it('sends the reason, the task and the request to report_roadblock', async () => {
  expect(await reportRoadblock(f.db, 'u', { ...input, taskId: null })).toEqual({ ok: true, failedPhotos: [] })
  expect(f.rpcArgs).toEqual([{ p_id: 'r1', p_job_id: 'j', p_reason: 'No power at the head end', p_task_id: undefined, p_material_request_id: undefined }])
})

it('a retry with the same id reports one roadblock', async () => {
  await reportRoadblock(f.db, 'u', input)
  expect(await reportRoadblock(f.db, 'u', input)).toEqual({ ok: true, failedPhotos: [] })   // rpc → 23505; select by id → the row
  expect(f.rows.roadblocks).toHaveLength(1)
})

it('a refusal says the job or task is no longer yours', async () => {
  f.insertError.roadblocks = { code: '42501', message: 'new row violates row-level security policy' }
  expect(await reportRoadblock(f.db, 'u', { ...input, photos: [photo1] })).toEqual({ ok: false, message: ROADBLOCK_REFUSED })
  expect(f.ops).toEqual(['rpc report_roadblock'])
})

it('no answer from the server says to check the connection', async () => {
  f.insertError.roadblocks = { message: 'TypeError: Failed to fetch' }
  const r = await reportRoadblock(f.db, 'u', input)
  expect(r.ok).toBe(false)
  expect(!r.ok && r.message).toMatch(/Check your connection/)
})

it('photos go up after the roadblock, and a failed photo is handed back', async () => {
  f.uploadFails.push(false, true)
  expect(await reportRoadblock(f.db, 'u', { ...input, photos: [photo1, photo2] })).toEqual({ ok: true, failedPhotos: [photo2] })
  expect(f.ops).toEqual(['rpc report_roadblock', 'upload', 'insert job_files', 'upload'])
  expect(f.rows.job_files[0]).toMatchObject({ kind: 'photo', roadblock_id: 'r1' })
  expect(f.uploads[0]).toMatch(/^j\/reports\/u\/r1\//)
})

it('words the material roadblock from the request', () =>
  expect(materialReason({ quantity: 12, unit: 'ea', description: 'RJ45 jacks' })).toBe('Waiting for material: 12 ea RJ45 jacks'))

// the leads' list: problems and requests in one
const J1 = { id: 'j1', job_number: 1001, phase_no: null, title: 'One' }
const J2 = { id: 'j2', job_number: 1002, phase_no: null, title: 'Two' }
const rb = (id: string, x: Partial<RoadblockWithJob>): RoadblockWithJob => ({
  id, created_at: '2026-11-10T00:00:00Z', job_id: J1.id, task_id: null, kind: 'problem', material_request_id: null, author_id: 'u', author_name: 'Dev Tech',
  reason: `reason ${id}`, task_status_before: null, status: 'open', resolution_note: '', resolved_at: null, resolved_by_name: '', category: null, guide_id: null,
  job: J1, task: null, photos: [], ...x })
const req = (id: string, x: Partial<RequestWithJob>): RequestWithJob => ({
  id, created_at: '2026-11-10T00:00:00Z', job_id: J1.id, author_id: 'u', author_name: 'Dev Tech', description: `thing ${id}`, unit: 'ea', quantity: 2,
  needed_by: null, note: '', job_material_id: null, status: 'requested', status_note: '', status_changed_at: null, status_changed_by_name: '',
  job: J1, ...x } as RequestWithJob)

it('a request that blocks a task is one row that names the task', () => {
  const rows = unifiedRows(
    [rb('r1', { kind: 'material', material_request_id: 'm1', reason: 'Waiting for material: 2 ea tape', task: { id: 't1', title: 'Pull cable' } })],
    [req('m1', { description: 'tape' })])
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ kind: 'material', id: 'm1', jobId: 'j1', jobNumber: 1001, what: '2 ea tape', who: 'Dev Tech',
    open: true, taskTitle: 'Pull cable', status: 'requested' })
  expect(rows[0].roadblock?.id).toBe('r1')
  expect(rows[0].request?.id).toBe('m1')
})

it('open first, then newest; a delivered or declined request and a resolved problem are not open', () => {
  const rows = unifiedRows(
    [rb('old', { created_at: '2026-11-01T00:00:00Z' }), rb('done', { created_at: '2026-11-09T00:00:00Z', status: 'resolved' }),
      rb('new', { created_at: '2026-11-05T00:00:00Z', task: { id: 't', title: 'Head end' } })],
    [req('ordered', { created_at: '2026-11-03T00:00:00Z', status: 'ordered' }), req('delivered', { created_at: '2026-11-08T00:00:00Z', status: 'delivered' }),
      req('declined', { created_at: '2026-11-07T00:00:00Z', status: 'declined' })])
  expect(rows.map((r) => [r.id, r.open])).toEqual([['new', true], ['ordered', true], ['old', true], ['done', false], ['delivered', false], ['declined', false]])
  expect(rows[0]).toMatchObject({ kind: 'problem', what: 'reason new', taskTitle: 'Head end', status: 'open', request: null })
})

it('filters by kind, open and job; unknown values are ignored', () => {
  expect(parseRoadblockFilter(new URLSearchParams(''))).toEqual({ kind: 'all', status: 'open', jobId: null })
  expect(parseRoadblockFilter(new URLSearchParams('kind=nonsense&status=closed'))).toEqual({ kind: 'all', status: 'open', jobId: null })
  expect(parseRoadblockFilter(new URLSearchParams('kind=material&status=all&job=j2'))).toEqual({ kind: 'material', status: 'all', jobId: 'j2' })
  const rows = unifiedRows([rb('p1', {}), rb('p2', { status: 'resolved' }), rb('p3', { job_id: 'j2', job: J2 })],
    [req('m1', {}), req('m2', { status: 'delivered' })])
  const ids = (f: Parameters<typeof filterRoadblocks>[1]) => filterRoadblocks(rows, f).map((r) => r.id).sort()
  expect(ids({ kind: 'all', status: 'open', jobId: null })).toEqual(['m1', 'p1', 'p3'])
  expect(ids({ kind: 'problem', status: 'all', jobId: null })).toEqual(['p1', 'p2', 'p3'])
  expect(ids({ kind: 'material', status: 'all', jobId: 'j1' })).toEqual(['m1', 'm2'])
  expect(ids({ kind: 'all', status: 'open', jobId: 'j2' })).toEqual(['p3'])
})

it('roadblockTone: open problem block, resolved done, declined request todo', () => {
  const r = (kind: 'problem' | 'material', status: string) => ({ kind, status, open: status === 'open' })
  expect(roadblockTone(r('problem', 'open'))).toBe('block')
  expect(roadblockTone(r('problem', 'resolved'))).toBe('done')
  expect(['requested', 'ordered', 'delivered', 'declined'].map((s) => roadblockTone(r('material', s)))).toEqual(['todo', 'scheduled', 'done', 'todo'])
})
