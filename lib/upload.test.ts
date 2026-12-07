import { beforeEach, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { MAX_FILE_BYTES } from './job-files'
import { readOnlyClient } from './supabase/read-only'
import { CANCELLED, CHUNK_BYTES, uploadFile } from './upload'

// tus's Upload, faked: records its options; `start` plays back whatever `next` says.
type Opts = { endpoint: string; chunkSize: number; headers: Record<string, string>; metadata: Record<string, string>
  onBeforeRequest: (req: { setHeader: (k: string, v: string) => void }) => Promise<void>
  onProgress: (sent: number, total: number) => void; onSuccess: () => void; onError: (e: Error) => void }
let made: Opts[]
let next: (o: Opts) => void
const abort = vi.fn(async () => {})
vi.mock('tus-js-client', () => ({
  Upload: class { constructor(_file: unknown, public o: Opts) { made.push(o) } start() { next(this.o) } abort = abort },
}))

let uploads: string[]
const db = {
  storage: { from: () => ({ upload: async (path: string) => { uploads.push(path); return { data: { path }, error: null } } }) },
  auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) },
} as unknown as SupabaseClient
const sized = (size: number) => ({ name: 'plan.pdf', type: 'application/pdf', size }) as File

beforeEach(() => { made = []; uploads = []; abort.mockClear(); next = (o) => { o.onProgress(CHUNK_BYTES, CHUNK_BYTES * 2); o.onSuccess() } })

it('is 5 GB a file', () => expect(MAX_FILE_BYTES).toBe(5368709120))

it('sends a file of 6 MB or less in one request', async () => {
  const seen: number[] = []
  expect(await uploadFile(db, 'job-files', 'j/a.pdf', sized(CHUNK_BYTES), { onProgress: (p) => seen.push(p) })).toEqual({ error: null })
  expect(uploads).toEqual(['j/a.pdf']); expect(made).toEqual([]); expect(seen).toEqual([100])
})

it('sends a bigger file through the resumable endpoint in 6 MB chunks', async () => {
  const seen: number[] = []
  expect(await uploadFile(db, 'job-files', 'j/a.pdf', sized(CHUNK_BYTES + 1), { contentType: 'application/pdf', onProgress: (p) => seen.push(p) })).toEqual({ error: null })
  expect(uploads).toEqual([])
  const [o] = made
  expect(o.endpoint).toMatch(/\/storage\/v1\/upload\/resumable$/)
  expect(o.chunkSize).toBe(6 * 1024 * 1024)
  expect(o.headers['x-upsert']).toBe('false')
  expect(o.metadata).toEqual({ bucketName: 'job-files', objectName: 'j/a.pdf', contentType: 'application/pdf', cacheControl: '3600' })
  const headers: Record<string, string> = {}
  await o.onBeforeRequest({ setHeader: (k, v) => { headers[k] = v } })
  expect(headers.authorization).toBe('Bearer tok')
  expect(seen).toEqual([50])
})

it('hands back Storage’s own words when a chunk is refused', async () => {
  next = (o) => o.onError(Object.assign(new Error('tus: unexpected response'), { originalResponse: { getBody: () => '{"message":"The resource already exists"}' } }))
  expect((await uploadFile(db, 'job-files', 'p', sized(CHUNK_BYTES + 1))).error?.message).toBe('The resource already exists')
  next = (o) => o.onError(new Error('tus: failed to upload chunk'))
  expect((await uploadFile(db, 'job-files', 'p', sized(CHUNK_BYTES + 1))).error?.message).toMatch(/Check the connection/)
})

it('stops when its signal is aborted', async () => {
  const c = new AbortController()
  next = () => c.abort()
  expect((await uploadFile(db, 'job-files', 'p', sized(CHUNK_BYTES + 1), { signal: c.signal })).error?.message).toBe(CANCELLED)
  expect(abort).toHaveBeenCalledWith(true)
  expect((await uploadFile(db, 'job-files', 'p', sized(1), { signal: c.signal })).error?.message).toBe(CANCELLED)
  expect(uploads).toEqual([])
})

it('refuses a signed-out upload and one while viewing as someone', async () => {
  const out = { ...db, auth: { getSession: async () => ({ data: { session: null } }) } } as unknown as SupabaseClient
  expect((await uploadFile(out, 'job-files', 'p', sized(CHUNK_BYTES + 1))).error?.message).toMatch(/Signed out/)
  await expect(uploadFile(readOnlyClient(db, 'Ana'), 'job-files', 'p', sized(CHUNK_BYTES + 1))).rejects.toThrow('Read only while viewing as Ana.')
  expect(made).toEqual([])
})
