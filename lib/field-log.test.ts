import { beforeEach, expect, it } from 'vitest'
import { attachPhotos, NOTE_REFUSED, postNote } from './field-log'
import { fakeDb, photo1 } from './field-log-fake'
import type { JobFile } from './job-files'

let f: ReturnType<typeof fakeDb>
beforeEach(() => { f = fakeDb() })

const note = (id: string) => ({ id })
const photo = (id: string, reportId: string) => ({ id, daily_report_id: reportId, job_note_id: null }) as JobFile
const notePhoto = (id: string, noteId: string) => ({ id, daily_report_id: null, job_note_id: noteId }) as JobFile

it('hangs a note photo on its note and never on a report with the same id', () =>
  expect(attachPhotos([note('x')], [notePhoto('p1', 'x'), photo('p2', 'x')], 'job_note_id').map((n) => n.photos.map((p) => p.id))).toEqual([['p1']]))

it('posts the note, then its photos, under the note id', async () => {
  expect(await postNote(f.db, 'u', { id: 'n1', jobId: 'j', body: ' Conduit blocked ', photos: [photo1] })).toEqual({ ok: true, failedPhotos: [] })
  expect(f.ops).toEqual(['insert job_notes', 'upload', 'insert job_files'])
  expect(f.rows.job_notes[0]).toMatchObject({ id: 'n1', job_id: 'j', body: 'Conduit blocked' })
  expect(f.rows.job_files[0]).toMatchObject({ kind: 'photo', job_note_id: 'n1' })
  expect(f.uploads[0]).toMatch(/^j\/reports\/u\/n1\//)
})

it('a photo with no words is saved as "Photo"; nothing at all is refused before any call', async () => {
  await postNote(f.db, 'u', { id: 'n2', jobId: 'j', body: '', photos: [photo1] })
  expect(f.rows.job_notes[0].body).toBe('Photo')
  expect(await postNote(f.db, 'u', { id: 'n3', jobId: 'j', body: ' ', photos: [] })).toEqual({ ok: false, message: 'Write a note or add a photo.' })
  expect(f.ops.filter((op) => op === 'insert job_notes')).toHaveLength(1)
})

it('a retried note with the same id is one note, and its failed photo comes back', async () => {
  f.uploadFails.push(true, true)
  const input = { id: 'n1', jobId: 'j', body: 'x', photos: [photo1] }
  await postNote(f.db, 'u', input)
  // the second try: the insert is refused with 23505, the note is found by its id, the upload fails again
  expect(await postNote(f.db, 'u', input)).toEqual({ ok: true, failedPhotos: [photo1] })
  expect(f.rows.job_notes).toHaveLength(1)
})

it('a refused note says why in plain words', async () => {
  f.insertError.job_notes = { code: '42501', message: 'new row violates row-level security policy' }
  expect(await postNote(f.db, 'u', { id: 'n1', jobId: 'j', body: 'x', photos: [] })).toEqual({ ok: false, message: NOTE_REFUSED })
})

it('a note that never reached the server says to check the connection', async () => {
  f.insertError.job_notes = { code: '', message: 'TypeError: Failed to fetch' }   // what supabase-js returns for a failed fetch
  expect(await postNote(f.db, 'u', { id: 'n1', jobId: 'j', body: 'x', photos: [photo1] }))
    .toEqual({ ok: false, message: 'Couldn’t post. Check your connection and try again.' })
  expect(f.ops).toEqual(['insert job_notes'])
})
