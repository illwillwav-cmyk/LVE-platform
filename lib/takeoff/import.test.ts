import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeEach, expect, it, vi } from 'vitest'
import type { Database } from '@/lib/database.types'
import type { PageGeom } from './geometry'
import { checkFile, sheetName, storeSheet, storeTiles } from './import'
import { importPlan } from './render-plan'
import { sheetPaths } from './sheet-images'

// Review Focus 6
const E: PageGeom = { view: [0, 0, 3456, 2592], rotate: 0, userUnit: 1 }
const upload = vi.fn(), rpc = vi.fn()
const db = { storage: { from: () => ({ upload }) }, rpc } as unknown as SupabaseClient<Database>
const draw = async () => new Blob(['x'], { type: 'image/webp' })
const src = { estimateId: 'e1', fileName: 'Set A.pdf', fileSize: 5e9, pageCount: 400 }
const sheet = { id: 's1', pageNo: 212, name: 'T-201', geom: E }
let o: { signal: AbortSignal; onProgress: ReturnType<typeof vi.fn<(done: number, total: number) => void>> }

beforeEach(() => {
  upload.mockReset().mockResolvedValue({ data: {}, error: null })
  rpc.mockReset().mockResolvedValue({ data: 's1', error: null })
  o = { signal: new AbortController().signal, onProgress: vi.fn<(done: number, total: number) => void>() }
})

it('names a sheet from its page label, and from the file where there is none', () => {
  expect(sheetName('Set A.pdf', 'E-101', 1)).toBe('E-101'); expect(sheetName('Set A.pdf', null, 2)).toBe('Set A p2')
  expect(sheetName('Set A.pdf', '2', 2)).toBe('Set A p2'); expect(sheetName('Set A.PDF', ' T-201 ', 7)).toBe('T-201')
})

it('refuses what is not a PDF, and has no size limit', () => {
  expect(checkFile({ name: 'plan.dwg', size: 10, type: '' })).toBe('plan.dwg is not a PDF.'); expect(checkFile({ name: 'a.pdf', size: 0, type: 'application/pdf' })).toBe('a.pdf is not a PDF.')
  expect(checkFile({ name: 'Big.pdf', size: 5 * 2 ** 30, type: 'application/pdf' })).toBeNull(); expect(checkFile({ name: 'Set.PDF', size: 10, type: '' })).toBeNull()
})

it('lists every stored object of a sheet', () => {
  const p = sheetPaths('e1', 's1', importPlan(E))
  expect(p).toHaveLength(114); expect(p).toContain('e1/s1/thumb'); expect(p).toContain('e1/s1/0/0_0'); expect(p).toContain('e1/s1/2/10_7')
})

it('stores the overview first, then every image, then records the sheet', async () => {
  expect(await storeSheet(db, src, sheet, draw, o)).toBe('s1')
  expect(upload).toHaveBeenCalledTimes(114); expect(upload.mock.calls[0][0]).toBe('e1/s1/0/0_0')
  expect(upload).toHaveBeenCalledWith('e1/s1/2/10_7', expect.any(Blob), { contentType: 'image/webp', cacheControl: '31536000', upsert: false })
  expect(rpc).toHaveBeenCalledWith('add_sheet', expect.objectContaining({ p_id: 's1', p_estimate_id: 'e1', p_file_name: 'Set A.pdf', p_size_bytes: 5e9, p_page_count: 400,
    p_page_no: 212, p_name: 'T-201', p_page_box: [0, 0, 3456, 2592], p_page_rotate: 0, p_user_unit: 1, p_images: importPlan(E) }))
  expect(o.onProgress).toHaveBeenLastCalledWith(114, 114)
})

it('an image that is already stored counts as stored', async () => {
  upload.mockResolvedValue({ data: null, error: { statusCode: '409', error: 'Duplicate' } })
  await expect(storeSheet(db, src, sheet, draw, o)).resolves.toBe('s1'); expect(rpc).toHaveBeenCalledTimes(1)
})

it('does not record a sheet whose image could not be stored', async () => {
  upload.mockImplementation(async (path: string) => (path === 'e1/s1/1/2_2' ? { data: null, error: { message: 'network' } } : { data: {}, error: null }))
  await expect(storeSheet(db, src, sheet, draw, o)).rejects.toThrow('T-201 could not be stored: network'); expect(rpc).not.toHaveBeenCalled()
  expect(upload.mock.calls.filter((c) => c[0] === 'e1/s1/1/2_2')).toHaveLength(3)
})

it('says storage is full when the bucket refuses for size', async () => {
  upload.mockResolvedValue({ data: null, error: { status: 413, statusCode: '413', message: 'Payload too large' } })
  await expect(storeSheet(db, src, sheet, draw, o)).rejects.toThrow('Storage is full.'); expect(rpc).not.toHaveBeenCalled()
})

it('says which sheet has an image over the per-file limit, not that storage is full', async () => {
  upload.mockResolvedValue({ data: null, error: { status: 413, statusCode: '413', message: 'The object exceeded the maximum allowed size' } })
  await expect(storeSheet(db, src, sheet, draw, o)).rejects.toThrow('T-201 could not be stored: one of its images is over the 5 MB a stored image may be.')
})

it('stops when cancelled', async () => {
  const c = new AbortController(); c.abort()
  await expect(storeSheet(db, src, sheet, draw, { ...o, signal: c.signal })).rejects.toBeDefined(); expect(upload).not.toHaveBeenCalled(); expect(rpc).not.toHaveBeenCalled()
})

it('stores a sheet\'s images under any path prefix and records nothing (a job\'s plans)', async () => {
  const images = await storeTiles(db, 'jobs/j1', sheet, draw, o)
  expect(images).toEqual(importPlan(E)); expect(upload).toHaveBeenCalledTimes(114)
  expect(upload.mock.calls[0][0]).toBe('jobs/j1/s1/0/0_0'); expect(upload).toHaveBeenCalledWith('jobs/j1/s1/2/10_7', expect.any(Blob), expect.anything())
  expect(rpc).not.toHaveBeenCalled()
  expect(sheetPaths('jobs/j1', 's1', images)).toContain('jobs/j1/s1/thumb')
})
