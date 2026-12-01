import { beforeEach, expect, it } from 'vitest'
import { REPORT_REFUSED, submitDailyReport, validateDailyReport } from './daily-report'
import { attachPhotos } from './field-log'
import { fakeDb, huge, photo1, photo2 } from './field-log-fake'
import type { JobFile } from './job-files'
import { localToday } from './tech'

let f: ReturnType<typeof fakeDb>
beforeEach(() => { f = fakeDb() })

const input2photos = { id: 'r1', jobId: 'j', reportDate: localToday(), hours: 6.5, workDone: 'Pulled 12 drops', photos: [photo1, photo2] }
const rep = (id: string) => ({ id })
const photo = (id: string, reportId: string) => ({ id, daily_report_id: reportId, job_note_id: null }) as JobFile

it('validates the form', () => {
  const ok = { reportDate: '2026-11-14', hours: 6.5, workDone: 'Pulled 12 drops' }
  expect(validateDailyReport(ok, '2026-11-14')).toBeNull()
  expect(validateDailyReport({ ...ok, workDone: '  ' }, '2026-11-14')).toBe('Say what was done.')
  expect(validateDailyReport({ ...ok, hours: 0 }, '2026-11-14')).toMatch(/Hours/)
  expect(validateDailyReport({ ...ok, hours: NaN }, '2026-11-14')).toMatch(/Hours/)
  expect(validateDailyReport({ ...ok, reportDate: '2026-11-15' }, '2026-11-14')).toMatch(/future/)
  expect(validateDailyReport({ ...ok, reportDate: '2026-11-07' }, '2026-11-14')).toBeNull()
  expect(validateDailyReport({ ...ok, reportDate: '2026-11-06' }, '2026-11-14')).toMatch(/7 days/)
  expect(validateDailyReport({ ...ok, reportDate: '' }, '2026-11-14')).toBe('Pick a date.')
})

it('saves the report, then each photo and its row', async () => {
  expect(await submitDailyReport(f.db, 'u', input2photos)).toEqual({ ok: true, failedPhotos: [] })
  expect(f.ops).toEqual(['insert daily_reports', 'upload', 'insert job_files', 'upload', 'insert job_files'])
  expect(f.rows.daily_reports[0]).toMatchObject({ id: 'r1', job_id: 'j', hours: 6.5, work_done: 'Pulled 12 drops' })
  expect(f.rows.job_files[0]).toMatchObject({ kind: 'photo', daily_report_id: 'r1', file_name: 'one.jpg' })
  expect(f.uploads[0]).toMatch(/^j\/reports\/u\/r1\//)
})

it('sends nothing when the form is not valid', async () => {
  expect(await submitDailyReport(f.db, 'u', { ...input2photos, workDone: '' })).toEqual({ ok: false, message: 'Say what was done.' })
  expect(f.ops).toEqual([])
})

it('stops before any photo when the report itself is refused', async () => {
  f.insertError.daily_reports = { code: '42501', message: 'new row violates row-level security policy' }
  expect(await submitDailyReport(f.db, 'u', input2photos)).toEqual({ ok: false, message: REPORT_REFUSED })
  expect(f.ops).toEqual(['insert daily_reports'])
})

it('reports any other failure in its own words', async () => {
  f.insertError.daily_reports = { code: '08006', message: 'connection lost' }
  expect(await submitDailyReport(f.db, 'u', input2photos)).toEqual({ ok: false, message: 'connection lost' })
})

it('hangs each photo on its own report', () =>
  expect(attachPhotos([rep('r1'), rep('r2')], [photo('p1', 'r2'), photo('p2', 'r2')], 'daily_report_id').map((r) => r.photos.map((p) => p.id))).toEqual([[], ['p1', 'p2']]))

// Review Focus 4
it('a retry with the same id does not file a second report', async () => {
  await submitDailyReport(f.db, 'u', { ...input2photos, photos: [] })
  expect(await submitDailyReport(f.db, 'u', { ...input2photos, photos: [] })).toEqual({ ok: true, failedPhotos: [] })
  expect(f.rows.daily_reports).toHaveLength(1)
})

it('a duplicate id that is not readable is an error, not a silent success', async () => {
  await submitDailyReport(f.db, 'u', { ...input2photos, photos: [] })
  f.unreadable = true   // the id belongs to a row this user cannot read
  f.ops.length = 0
  expect((await submitDailyReport(f.db, 'u', input2photos)).ok).toBe(false)
  expect(f.ops).toEqual(['insert daily_reports'])
})

it('keeps the report and hands back the photos that failed', async () => {
  f.uploadFails.push(true, false)
  expect(await submitDailyReport(f.db, 'u', input2photos)).toEqual({ ok: true, failedPhotos: [photo1] })
  expect(f.rows.daily_reports).toHaveLength(1)
  expect(f.rows.job_files).toHaveLength(1)
})

it('treats a photo whose row could not be saved as failed', async () => {
  f.insertError.job_files = { code: '42501', message: 'new row violates row-level security policy' }
  expect((await submitDailyReport(f.db, 'u', { ...input2photos, photos: [photo1] }) as { failedPhotos: File[] }).failedPhotos).toEqual([photo1])
})

it('does not upload a photo over 50 MB', async () => {
  expect(await submitDailyReport(f.db, 'u', { ...input2photos, photos: [huge] })).toEqual({ ok: true, failedPhotos: [huge] })
  expect(f.ops).toEqual(['insert daily_reports'])
})

it('sends the team note trimmed, and an empty one as empty', async () => {
  await submitDailyReport(f.db, 'u', { ...input2photos, photos: [], teamNote: '  Gate code changed to 7788 \n' })
  await submitDailyReport(f.db, 'u', { ...input2photos, id: 'r2', photos: [] })
  expect(f.rows.daily_reports.map((r) => r.team_note)).toEqual(['Gate code changed to 7788', ''])
})
