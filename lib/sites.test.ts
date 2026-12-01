import { beforeEach, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { MAX_FILE_BYTES } from './job-files'
import { addSiteNote, deleteSiteFile, fetchSiteInfo, mergeNotes, noteLabel, SITE_REFUSED, sitePath, techSitePath, updateSiteNote, uploadSiteFile, uploadSitePhoto } from './sites'

// A fake client, after the one in job-files.test.ts: it records what the module asks of Storage and of the two tables.
type Err = { code?: string; message: string } | null
let calls: { op: string; path?: string; row?: Record<string, unknown> }[]
let signCalls: { paths: string[]; seconds: number }[]
let kindFilters: string[][]
let orFilters: string[]
let insertError: Err
let uploadError: Err
let removeError: Err

function query(table: string) {
  let op = 'select'
  let row: Record<string, unknown> | undefined
  const result = async () => {
    if (op === 'insert') return insertError ? { data: null, error: insertError } : { data: row, error: null }
    if (op === 'update') return { data: [], error: null }   // the note is gone
    if (op === 'delete') return { data: null, error: null }
    if (table === 'jobber_notes') return { data: [{ id: 'jn1', kind: 'customer' }], error: null }
    return { data: table === 'site_files' ? [{ id: 'f1', storage_path: 'sites/p/f1/a.pdf' }] : [], error: null }
  }
  const chain = {
    select: () => { if (op !== 'insert' && op !== 'update') op = 'select'; return chain },
    insert: (r: Record<string, unknown>) => { calls.push({ op: 'insert', row: r }); op = 'insert'; row = r; return chain },
    update: () => { op = 'update'; return chain },
    delete: () => { calls.push({ op: 'delete' }); op = 'delete'; return chain },
    eq: () => chain, or: (f: string) => { orFilters.push(f); return chain }, order: () => chain, range: () => chain,
    in: (_column: string, kinds: string[]) => { kindFilters.push(kinds); return chain },
    // a read of one row is the re-read after a retried insert: the earlier try's row
    single: () => (op === 'select' ? Promise.resolve({ data: { id: 'f' }, error: null }) : result()),
    then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => result().then(resolve, reject),
  }
  return chain
}
const bucket = {
  upload: async (path: string) => { calls.push({ op: 'upload', path }); return uploadError ? { data: null, error: uploadError } : { data: { path }, error: null } },
  remove: async (paths: string[]) => { calls.push({ op: 'remove', path: paths[0] }); return removeError ? { data: null, error: removeError } : { data: [], error: null } },
  createSignedUrls: async (paths: string[], seconds: number) => { signCalls.push({ paths, seconds })
    return { data: [{ path: paths[0], signedUrl: 'https://signed/1', error: null }], error: null } },
}
const db = { from: (table: string) => query(table), storage: { from: () => bucket } } as unknown as SupabaseClient<Database>

const file = new File(['plan'], 'Plan A.pdf', { type: 'application/pdf' })
const jpg = new File(['jpg'], 'IMG 1.jpg', { type: 'image/jpeg' })
const big = { name: 'big.pdf', type: 'application/pdf', size: MAX_FILE_BYTES + 1 } as File
const failInsert = () => { insertError = { message: 'refused' } }

beforeEach(() => { calls = []; signCalls = []; kindFilters = []; orFilters = []; insertError = null; uploadError = null; removeError = null })

it('puts site files under their own prefix', () => expect(sitePath('p', 'f', 'Rack A (rev 2).pdf')).toBe('sites/p/f/Rack_A__rev_2_.pdf'))
it('refuses a file over 50 MB before touching storage', async () => {
  await expect(uploadSiteFile(db, { propertyId: 'p', kind: 'crew', file: big })).rejects.toThrow('File is over 50 MB'); expect(calls).toEqual([]) })
it('uploads, then records the row; removes the object when the row cannot be saved', async () => {
  await uploadSiteFile(db, { propertyId: 'p', kind: 'office', file }); expect(calls.map((c) => c.op)).toEqual(['upload', 'insert'])
  expect(calls[1].row).toMatchObject({ property_id: 'p', kind: 'office', file_name: 'Plan A.pdf' })
  failInsert(); await expect(uploadSiteFile(db, { propertyId: 'p', kind: 'crew', file })).rejects.toThrow(); expect(calls.slice(2).map((c) => c.op)).toEqual(['upload', 'insert', 'remove']) })
it('asks only for the kinds named and signs every path in one call', async () => {
  const { files } = await fetchSiteInfo(db, 'p', ['crew'], null); expect(kindFilters).toEqual([['crew']]); expect(signCalls).toEqual([{ paths: ['sites/p/f1/a.pdf'], seconds: 600 }]); expect(files[0].url).toBe('https://signed/1') })
it('deletes the object before the row, and keeps the row when the object stays', async () => {
  await deleteSiteFile(db, { id: 'f', storage_path: 'sites/p/f/a.pdf' }); expect(calls.map((c) => c.op)).toEqual(['remove', 'delete'])
  calls = []; removeError = { message: 'storage down' }
  await expect(deleteSiteFile(db, { id: 'f', storage_path: 'sites/p/f/a.pdf' })).rejects.toThrow('storage down'); expect(calls.map((c) => c.op)).toEqual(['remove']) })
it('says so when an edited note is gone', async () => expect(updateSiteNote(db, 'n', 'x')).rejects.toThrow('This note no longer exists'))
// a tech's additions from the field
it('puts a tech\'s site photo in their own crew folder', () => expect(techSitePath('p', 'u', 'f', 'IMG 1.jpg')).toBe('sites/p/crew/u/f-IMG_1.jpg'))
it('uploads a site photo as a crew file under the id it was given', async () => { await uploadSitePhoto(db, 'u', { propertyId: 'p', file: jpg, fileId: 'f' })
  expect(calls.map((c) => c.op)).toEqual(['upload', 'insert']); expect(calls[0].path).toBe('sites/p/crew/u/f-IMG_1.jpg')
  expect(calls[1].row).toMatchObject({ id: 'f', property_id: 'p', kind: 'crew', file_name: 'IMG 1.jpg' }) })
it('a retried site photo with the same id is one photo', async () => {
  uploadError = { message: 'The resource already exists' }; insertError = { code: '23505', message: 'duplicate key' }
  await expect(uploadSitePhoto(db, 'u', { propertyId: 'p', file: jpg, fileId: 'f' })).resolves.toBeDefined(); expect(calls.some((c) => c.op === 'remove')).toBe(false) })
it('a refused site photo or note says why in plain words', async () => {
  insertError = { code: '42501', message: 'new row violates row-level security policy' }
  await expect(uploadSitePhoto(db, 'u', { propertyId: 'p', file: jpg, fileId: 'f' })).rejects.toThrow(SITE_REFUSED)
  await expect(addSiteNote(db, 'p', 'x', 'n1')).rejects.toThrow(SITE_REFUSED) })
it('a retried site note with the same id is one note', async () => {
  insertError = { code: '23505', message: 'duplicate key' }
  await expect(addSiteNote(db, 'p', 'x', 'n1')).resolves.toBeUndefined() })

it('labels a Jobber note by where it came from', () => {
  expect(noteLabel({ kind: 'instructions', job_number: 2298 })).toBe('Job #2298 instructions')
  expect(noteLabel({ kind: 'job', job_number: 2298 })).toBe('Job #2298 note')
  expect(noteLabel({ kind: 'visit', job_number: 2298 })).toBe('Visit note (Job #2298)')
  expect(noteLabel({ kind: 'customer', job_number: null })).toBe('Customer note')
})
it('merges LVE and Jobber notes newest first', () => {
  const m = mergeNotes([{ id: 'a', created_at: '2026-11-02T00:00:00Z' }, { id: 'c', created_at: '2026-10-01T00:00:00Z' }] as never,
    [{ id: 'b', created_at: '2026-11-03T00:00:00Z' }] as never)
  expect(m.map((x) => x.note.id)).toEqual(['b', 'a', 'c']); expect(m[0].source).toBe('jobber')
})
it('reads the customer\'s Jobber notes too when it knows the customer', async () => {
  await fetchSiteInfo(db, 'p', ['crew'], 'c1'); expect(orFilters).toEqual(['property_id.eq.p,and(kind.eq.customer,customer_id.eq.c1)'])
  expect((await fetchSiteInfo(db, 'p', ['crew'], 'c1')).jobberNotes.map((n) => n.id)).toEqual(['jn1'])
  orFilters = []; await fetchSiteInfo(db, 'p', ['crew'], null); expect(orFilters).toEqual([])
})
