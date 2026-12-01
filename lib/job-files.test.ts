import { beforeEach, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { deleteJobFile, fetchJobFiles, LINK_SECONDS, MAX_FILE_BYTES, officePath, photoPath, safeName, signThumb, uploadJobFile } from './job-files'

// A fake client that records what the module asks of Storage and of the job_files table.
let calls: { op: string; path?: string; row?: Record<string, unknown> }[]
let signCalls: { paths: string[]; seconds: number }[]
let thumbCalls: { bucket: string; path: string; seconds: number; options?: unknown }[]
let thumbError: { message: string } | null
let kindFilters: string[][]
let rows: { storage_path: string }[]
let insertError: { message: string } | null

const table = {
  insert: (row: Record<string, unknown>) => {
    calls.push({ op: 'insert', row })
    return { select: () => ({ single: async () => (insertError ? { data: null, error: insertError } : { data: row, error: null }) }) }
  },
  delete: () => ({ eq: async () => { calls.push({ op: 'delete' }); return { error: null } } }),
  select: () => ({ eq: () => ({ in: (_column: string, kinds: string[]) => { kindFilters.push(kinds)
    return { order: () => ({ order: async () => ({ data: rows, error: null }) }) } } }) }),
}
const bucket = {
  upload: async (path: string) => { calls.push({ op: 'upload', path }); return { data: { path }, error: null } },
  remove: async (paths: string[]) => { calls.push({ op: 'remove', path: paths[0] }); return { data: [], error: null } },
  createSignedUrls: async (paths: string[], seconds: number) => { signCalls.push({ paths, seconds })
    return { data: [{ path: paths[0], signedUrl: 'https://signed/1', error: null }, { path: paths[1], signedUrl: null, error: 'not found' }], error: null } },
}
const db = {
  from: () => table,
  storage: {
    from: (b: string) => ({
      ...bucket,
      createSignedUrl: async (path: string, seconds: number, options?: unknown) => {
        thumbCalls.push({ bucket: b, path, seconds, options })
        return thumbError ? { data: null, error: thumbError } : { data: { signedUrl: 'https://signed/thumb' }, error: null }
      },
    }),
  },
} as unknown as SupabaseClient<Database>

const file = new File(['plan'], 'Plan A.pdf', { type: 'application/pdf' })
const big = { name: 'big.pdf', type: 'application/pdf', size: MAX_FILE_BYTES + 1 } as File

beforeEach(() => { calls = []; signCalls = []; thumbCalls = []; thumbError = null; kindFilters = []; insertError = null
  rows = [{ storage_path: 'j/f1/a.pdf' }, { storage_path: 'j/f2/b.pdf' }] })

it('makes a safe object name and keeps the extension', () => { expect(safeName('Level 2 – CCTV (rev B).pdf')).toBe('Level_2___CCTV__rev_B_.pdf')
  expect(safeName('')).toBe('file'); expect(safeName('a'.repeat(200) + '.pdf')).toHaveLength(100); expect(safeName('a'.repeat(200) + '.pdf').endsWith('.pdf')).toBe(true) })
it('builds the two path shapes', () => { expect(officePath('j', 'f', 'a b.pdf')).toBe('j/f/a_b.pdf')
  expect(photoPath('j', 'u', 'r', 'f', 'IMG 1.jpg')).toBe('j/reports/u/r/f-IMG_1.jpg') })
it('refuses a file over 50 MB before touching storage', async () => {
  await expect(uploadJobFile(db, { jobId: 'j', kind: 'print', file: big })).rejects.toThrow('File is over 50 MB'); expect(calls).toEqual([]) })
it('uploads, then records the row with the display name', async () => { await uploadJobFile(db, { jobId: 'j', kind: 'office', file })
  expect(calls.map((c) => c.op)).toEqual(['upload', 'insert']); expect(calls[1].row).toMatchObject({ job_id: 'j', kind: 'office', file_name: 'Plan A.pdf', size_bytes: file.size })
  expect(calls[1].row!.storage_path).toBe(calls[0].path); expect(calls[0].path).toBe(`j/${calls[1].row!.id}/Plan_A.pdf`) })
it('marks an as-built print', async () => { await uploadJobFile(db, { jobId: 'j', kind: 'print', file, asBuilt: true })
  expect(calls[1].row).toMatchObject({ kind: 'print', as_built: true }) })
it('removes the object when the row cannot be saved', async () => { insertError = { message: 'refused' }
  await expect(uploadJobFile(db, { jobId: 'j', kind: 'print', file })).rejects.toThrow(); expect(calls.map((c) => c.op)).toEqual(['upload', 'insert', 'remove'])
  expect(calls[2].path).toBe(calls[0].path) })
it('signs every path in one call and tolerates a missing link', async () => {
  const files = await fetchJobFiles(db, 'j', ['print', 'office']); expect(signCalls).toEqual([{ paths: ['j/f1/a.pdf', 'j/f2/b.pdf'], seconds: 600 }])
  expect(files.map((f) => f.url)).toEqual(['https://signed/1', null]) })
it('asks only for the kinds named, and signs nothing when there are no rows', async () => { rows = []
  expect(await fetchJobFiles(db, 'j', ['print'])).toEqual([]); expect(kindFilters).toEqual([['print']]); expect(signCalls).toEqual([]) })
it('deletes the row before the object', async () => { await deleteJobFile(db, { id: 'f', storage_path: 'j/f/a.pdf' }); expect(calls.map((c) => c.op)).toEqual(['delete', 'remove']) })
it('signs a transformed thumbnail URL and returns null on error', async () => {
  expect(await signThumb(db, 'job-files', 'j/p.jpg', 160, 160)).toBe('https://signed/thumb')
  expect(thumbCalls).toEqual([{ bucket: 'job-files', path: 'j/p.jpg', seconds: LINK_SECONDS, options: { transform: { width: 160, height: 160, resize: 'cover' } } }])
  thumbError = { message: 'no transform' }
  expect(await signThumb(db, 'job-files', 'j/p.jpg', 160, 160)).toBeNull()
})
