import { describe, expect, it } from 'vitest'
import { closeoutReadiness, closeoutReady, closeoutRows, defaultWarrantyStart, formatDay, signWalkthrough, warrantyEnds, type CloseoutData, type Signoff } from './closeout'

const job: CloseoutData['job'] = { id: 'j', status: 'active', warranty_start: null, warranty_months: 12, completed_at: null, completed_by: null }
const signoff = (kind: Signoff['kind'], extra: Partial<Signoff> = {}): Signoff => ({
  id: kind, created_at: '2026-12-02T22:14:00Z', job_id: 'j', kind, not_needed: false, note: '', signer_name: '',
  signature_path: null, author_id: 'u', author_name: 'Dana', url: null, ...extra,
})
const ready: CloseoutData = {
  job,
  punch: [{ id: 'p1', title: 'Tile', status: 'done' }],
  asBuilts: [{ id: 'f1', file_name: 'a.pdf', created_at: '2026-12-01T00:00:00Z' }],
  signoffs: [signoff('test_aim'), signoff('walkthrough', { signer_name: 'Pat Lee', signature_path: 'j/reports/u/w/s.png' })],
}
const open: CloseoutData = { job, punch: [], asBuilts: [], signoffs: [] }

describe('closeoutRows', () => {
  it('gives four rows in order, each done with its detail', () => {
    const rows = closeoutRows(ready)
    expect(rows.map((r) => r.kind)).toEqual(['punch', 'as_builts', 'test_aim', 'walkthrough'])
    expect(rows.map((r) => r.label)).toEqual(['Punch list clear', 'As-builts uploaded', 'Cameras tested and aimed', 'Customer walkthrough'])
    expect(rows.every((r) => r.done && r.action === null)).toBe(true)
    expect(rows[1].detail).toBe('1 file')
    expect(rows[2].detail).toBe('Signed by Dana · Dec 2, 3:14 pm')
    expect(rows[3].detail).toBe('Signed by Pat Lee (customer) · taken by Dana · Dec 2, 3:14 pm')
  })
  it('an empty punch list is done', () => {
    expect(closeoutRows(open)[0]).toMatchObject({ done: true, detail: 'No punch items', action: null })
  })
  it('the punch row counts the whole crew\'s punch list (crew read every task on the job), on every screen', () => {
    const rows = closeoutRows({ ...open, punch: [{ id: 'a', title: 'x', status: 'review' }, { id: 'b', title: 'y', status: 'todo' }, { id: 'c', title: 'z', status: 'done' }] })
    expect(rows[0]).toMatchObject({ done: false, label: 'Punch list clear', detail: '2 open of 3' })
    expect(closeoutRows(ready)[0]).toMatchObject({ done: true, label: 'Punch list clear', detail: 'All 1 done' })
  })
  it('open rows carry their action', () => {
    const rows = closeoutRows({ ...open, punch: [{ id: 'a', title: 'x', status: 'review' }, { id: 'b', title: 'y', status: 'done' }] })
    expect(rows.map((r) => [r.done, r.action])).toEqual([
      [false, 'Add punch item'], [false, 'Upload as-builts'], [false, 'Sign test and aim'], [false, 'Get customer signature']])
    expect(rows[0].detail).toBe('1 open of 2')
  })
  it('shows Not needed with the reason and who', () => {
    const rows = closeoutRows({ ...open, signoffs: [
      signoff('as_builts', { not_needed: true, note: 'Service call, no prints', author_name: 'Office' }),
      signoff('walkthrough', { not_needed: true, note: 'Owner away' }),
    ] })
    expect(rows[1]).toMatchObject({ done: true, detail: 'Not needed: Service call, no prints · Office' })
    expect(rows[3]).toMatchObject({ done: true, detail: 'Not needed: Owner away · Dana' })
  })
})

describe('closeoutReady', () => {
  it('is true only when every row is done', () => {
    expect(closeoutReady(ready)).toBe(true)
    expect(closeoutReady({ ...ready, punch: [{ id: 'p1', title: 'Tile', status: 'review' }] })).toBe(false)
    expect(closeoutReady({ ...ready, asBuilts: [] })).toBe(false)
    expect(closeoutReady({ ...ready, signoffs: ready.signoffs.filter((s) => s.kind !== 'test_aim') })).toBe(false)
    expect(closeoutReady({ ...ready, signoffs: ready.signoffs.filter((s) => s.kind !== 'walkthrough') })).toBe(false)
  })
})

describe('warranty dates', () => {
  it('adds months on the calendar, clamping to the month end', () => {
    expect(warrantyEnds('2026-12-02', 12)).toBe('2027-12-02')
    expect(warrantyEnds('2027-01-31', 1)).toBe('2027-02-28')
    expect(warrantyEnds('2028-01-31', 1)).toBe('2028-02-29')
    expect(warrantyEnds('2026-11-30', 3)).toBe('2027-02-28')
    expect(formatDay('2027-12-02')).toBe('Dec 2, 2027')
  })
  it('starts on the walkthrough day in Arizona, else today', () => {
    // 05:00 UTC on Dec 3 is 10 pm Dec 2 in Arizona
    expect(defaultWarrantyStart({ ...open, signoffs: [signoff('walkthrough', { created_at: '2026-12-03T05:00:00Z' })] }, '2026-12-10')).toBe('2026-12-02')
    expect(defaultWarrantyStart(open, '2026-12-10')).toBe('2026-12-10')
  })
})

function stubDb(insertError: { message: string } | null = null) {
  const calls: { op: string; path?: string; row?: Record<string, unknown> }[] = []
  const bucket = {
    upload: async (path: string) => { calls.push({ op: 'upload', path }); return { error: null } },
    remove: async (paths: string[]) => { calls.push({ op: 'remove', path: paths[0] }); return { error: null } },
  }
  const db = {
    storage: { from: () => bucket },
    from: () => ({ insert: async (row: Record<string, unknown>) => { calls.push({ op: 'insert', row }); return { error: insertError } } }),
  }
  return { db: db as never, calls }
}

describe('signWalkthrough', () => {
  const png = new Blob(['x'], { type: 'image/png' })
  it('uploads into the signer\'s folder under the sign-off id, then inserts the row', async () => {
    const { db, calls } = stubDb()
    await signWalkthrough(db, { userId: 'u', jobId: 'j', signerName: ' Pat Lee ', png })
    expect(calls.map((c) => c.op)).toEqual(['upload', 'insert'])
    const row = calls[1].row!
    expect(row).toMatchObject({ job_id: 'j', kind: 'walkthrough', signer_name: 'Pat Lee', signature_path: calls[0].path })
    expect(calls[0].path).toMatch(new RegExp(`^j/reports/u/${row.id}/[0-9a-f-]+-signature\\.png$`))
  })
  it('removes the object when the insert fails', async () => {
    const { db, calls } = stubDb({ message: 'refused' })
    await expect(signWalkthrough(db, { userId: 'u', jobId: 'j', signerName: 'Pat', png })).rejects.toBeTruthy()
    expect(calls.map((c) => c.op)).toEqual(['upload', 'insert', 'remove'])
    expect(calls[2].path).toBe(calls[0].path)
  })
  it('never touches storage for a blank name', async () => {
    const { db, calls } = stubDb()
    await expect(signWalkthrough(db, { userId: 'u', jobId: 'j', signerName: '  ', png })).rejects.toThrow()
    expect(calls).toEqual([])
  })
})

describe('closeoutReadiness', () => {
  it('counts the four rows for the ring: 0 of 4 and 4 of 4', () => {
    const none = closeoutReadiness({ ...open, punch: [{ id: 'a', title: 'x', status: 'todo' }] }, null)
    expect(none).toMatchObject({ done: 0, total: 4, pct: 0, punch: { open: 1, total: 1 } })
    expect(closeoutReadiness(ready, { recorded: 3, expected: 4 })).toMatchObject({ done: 4, total: 4, pct: 100, devices: { recorded: 3, expected: 4 }, punch: { open: 0, total: 1 } })
    expect(closeoutReadiness(open, null).pct).toBe(25)
  })
  it('leaves the devices bar out when no device is expected', () => {
    expect(closeoutReadiness(ready, { recorded: 0, expected: 0 }).devices).toBeNull()
    expect(closeoutReadiness(ready, null).devices).toBeNull()
  })
})
