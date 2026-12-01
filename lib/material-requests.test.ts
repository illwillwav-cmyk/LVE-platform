import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeEach, expect, it } from 'vitest'
import type { Database } from './database.types'
import { fakeDb, photo1 } from './field-log-fake'
import { fetchMyAllRequests, fromMaterial, homeRequests, noteForStatus, REQUEST_REFUSED, retryRequestPhotos, setRequestStatus, submitRequest, validateRequest,
  type RequestStatus } from './material-requests'

let f: ReturnType<typeof fakeDb>
beforeEach(() => { f = fakeDb() })

const input = { id: 'q1', jobId: 'j', jobMaterialId: null, description: ' Blue tape ', unit: 'roll', quantity: 2, neededBy: null, note: '' }

// A hand-rolled fake for the office's one update: records the call and answers with `data`.
function statusDb(data: { id: string }[] = [{ id: 'q' }]) {
  const calls: unknown[] = []
  const db = {
    from: (table: string) => ({
      update: (patch: unknown) => ({
        eq: (_column: 'id', id: string) => ({
          select: async () => { calls.push({ table, op: 'update', patch, id }); return { data, error: null } },
        }),
      }),
    }),
  } as unknown as SupabaseClient<Database>
  return { db, calls }
}

it('fills a request from a material row', () => {
  expect(fromMaterial({ id: 'm1', description: 'Dome camera', manufacturer: 'Axis', part_number: 'P3265', unit: 'ea' }))
    .toEqual({ jobMaterialId: 'm1', description: 'Dome camera · Axis · P3265', unit: 'ea' })
  expect(fromMaterial({ id: 'm2', description: 'Cat6', manufacturer: '', part_number: '', unit: 'ft' }).description).toBe('Cat6')
})

it('validates the form', () => {
  const ok = { description: 'Blue tape', quantity: 2, neededBy: null }
  expect(validateRequest(ok, '2026-11-14')).toBeNull()
  expect(validateRequest({ ...ok, description: ' ' }, '2026-11-14')).toBe('Say what is needed.')
  expect(validateRequest({ ...ok, quantity: 0 }, '2026-11-14')).toMatch(/Quantity/)
  expect(validateRequest({ ...ok, quantity: NaN }, '2026-11-14')).toMatch(/Quantity/)
  expect(validateRequest({ ...ok, neededBy: '2026-11-13' }, '2026-11-14')).toMatch(/past/)
  expect(validateRequest({ ...ok, neededBy: '2026-11-14' }, '2026-11-14')).toBeNull()
})

// Review Focus 7, the client half: what a tech sends holds a description and a quantity, and nothing that could be a price or a status
it('sends exactly the request and nothing else', async () => {
  await submitRequest(f.db, 'u', { ...input, photos: [] })
  expect(Object.keys(f.rows.material_requests[0]).sort()).toEqual(['description', 'id', 'job_id', 'job_material_id', 'needed_by', 'note', 'quantity', 'unit'])
  expect(f.rows.material_requests[0]).toMatchObject({ description: 'Blue tape', quantity: 2 })
})

it('sends nothing when the form is not valid', async () => {
  expect(await submitRequest(f.db, 'u', { ...input, quantity: 0, photos: [] })).toEqual({ ok: false, message: 'Quantity must be more than 0.' })
  expect(f.ops).toEqual([])
})

it('saves the request, then its photo under the request id', async () => {
  expect(await submitRequest(f.db, 'u', { ...input, photos: [photo1] })).toEqual({ ok: true, failedPhotos: [] })
  expect(f.ops).toEqual(['insert material_requests', 'upload', 'insert job_files'])
  expect(f.rows.job_files[0]).toMatchObject({ kind: 'photo', material_request_id: input.id })
})

// Review Focus 4
it('a retry with the same id does not file a second request', async () => {
  await submitRequest(f.db, 'u', { ...input, photos: [] })
  expect(await submitRequest(f.db, 'u', { ...input, photos: [] })).toEqual({ ok: true, failedPhotos: [] })   // insert → 23505; select by id → the row
  expect(f.rows.material_requests).toHaveLength(1)
})

it('keeps the request and hands back the photo that failed', async () => {
  f.uploadFails.push(true)
  expect(await submitRequest(f.db, 'u', { ...input, photos: [photo1] })).toEqual({ ok: true, failedPhotos: [photo1] })
  expect(f.rows.material_requests).toHaveLength(1)
})

// After midnight a request needed "today" is needed yesterday: a photo retry must still upload, and send nothing else.
it('a photo retry uploads only the photos of the saved request, never checks or sends the request again', async () => {
  expect(await retryRequestPhotos(f.db, 'u', { ...input, neededBy: '2000-01-01', photos: [photo1] })).toEqual({ ok: true, failedPhotos: [] })
  expect(f.ops).toEqual(['upload', 'insert job_files'])
  expect(f.rows.job_files[0]).toMatchObject({ kind: 'photo', material_request_id: input.id })
})

it('a refused request says why in plain words and touches no photo', async () => {
  f.insertError.material_requests = { code: '42501', message: 'new row violates row-level security policy' }
  expect(await submitRequest(f.db, 'u', { ...input, photos: [photo1] })).toEqual({ ok: false, message: REQUEST_REFUSED })
  expect(f.ops).toEqual(['insert material_requests'])
})

it('reports any other failure in its own words', async () => {
  f.insertError.material_requests = { code: '23503', message: 'that material row is not on this job' }
  expect(await submitRequest(f.db, 'u', { ...input, photos: [] })).toEqual({ ok: false, message: 'that material row is not on this job' })
})

it('will not decline without a reason, and asks the database nothing', async () => {
  const { db, calls } = statusDb()
  await expect(setRequestStatus(db, 'q', 'declined', '  ')).rejects.toThrow(/Say why/)
  expect(calls).toEqual([])
})

it('sets the status and the note', async () => {
  const { db, calls } = statusDb()
  await setRequestStatus(db, 'q', 'declined', ' Use what is in the van ')
  expect(calls).toEqual([{ table: 'material_requests', op: 'update', patch: { status: 'declined', status_note: 'Use what is in the van' }, id: 'q' }])
})

it('says so when the request is gone', async () =>
  expect(setRequestStatus(statusDb([]).db, 'q', 'ordered', '')).rejects.toThrow('This request no longer exists'))

it('a new status keeps the saved note, takes what was typed instead, and drops only a decline reason', () => {
  expect(noteForStatus({ status: 'ordered', status_note: 'Graybar, Tuesday' }, null)).toBe('Graybar, Tuesday')
  expect(noteForStatus({ status: 'ordered', status_note: 'Graybar, Tuesday' }, 'On the truck')).toBe('On the truck')
  expect(noteForStatus({ status: 'ordered', status_note: 'Graybar, Tuesday' }, '')).toBe('')
  expect(noteForStatus({ status: 'declined', status_note: 'Use what is in the van' }, null)).toBe('')
})

const rq2 = (id: string, status: RequestStatus, changedDaysAgo: number | null) =>
  ({ id, status, status_changed_at: changedDaysAgo === null ? null : new Date(2026, 10, 14 - changedDaysAgo, 12).toISOString() })

it('keeps open requests, and closed ones for a week', () => {
  const now = new Date(2026, 10, 14, 12)
  expect(homeRequests([rq2('a', 'requested', null), rq2('b', 'ordered', 20), rq2('c', 'delivered', 6), rq2('d', 'delivered', 8), rq2('e', 'declined', 1), rq2('f', 'declined', 30)], now)
    .map((r) => r.id)).toEqual(['a', 'b', 'c', 'e'])
})

it('reads only my own requests, every job, newest first', async () => {
  // A hand-rolled fake: records the filter and the first sort of each read (the second sort, by id, only makes the paging stable).
  const filters: unknown[] = []
  const db = {
    from: (table: string) => ({
      select: () => ({
        eq: (...eq: string[]) => ({
          order: (column: string, o: { ascending: boolean }) => ({
            order: () => ({
              range: async () => { filters.push({ table, eq, order: [column, o.ascending ? 'asc' : 'desc'] }); return { data: [], error: null } },
            }),
          }),
        }),
      }),
    }),
  } as unknown as SupabaseClient<Database>
  await fetchMyAllRequests(db, 'u')
  expect(filters).toEqual([{ table: 'material_requests', eq: ['author_id', 'u'], order: ['created_at', 'desc'] }])
})
