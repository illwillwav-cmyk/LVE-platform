import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import type { Database } from '@/lib/database.types'
import { canDropPin, canMovePin, deletePin, devicePinArgs, dropKinds, dropPhotoPin, fetchJobPlans, fetchPinDetail, planPhotoPath, problemPinArgs, taskPinArgs, movedSortOrder, pageToView, pinCodes, pinColour, pinLabel, pinStatusWord, pinTone, planPinsKey, sheetSource, TONE_COLOUR, viewToPage, type JobSheet, type PlanPin } from '@/lib/plans'

const pin = (p: Partial<PlanPin>) => ({ id: 'p', kind: 'task', status: null, label: '', ...p }) as PlanPin
const sheet = (o: Partial<JobSheet> = {}) => ({ id: 's1', page_box: [0, 0, 3456, 2592], page_rotate: 0, rotation: 0, user_unit: 1, ...o }) as JobSheet

describe('pinColour', () => {
  it.each([['todo', 'grey'], ['scheduled', 'blue'], ['in_progress', 'amber'], ['blocked', 'red'], ['review', 'purple'], ['done', 'green']])('task %s is %s', (status, name) =>
    expect(pinColour(pin({ kind: 'task', status }))).toBe(PALETTE[name as keyof typeof PALETTE]))
  it('problems: open red, resolved green', () => {
    expect(pinColour(pin({ kind: 'problem', status: 'open' }))).toBe(PALETTE.red); expect(pinColour(pin({ kind: 'problem', status: 'resolved' }))).toBe(PALETTE.green)
  })
  it('photo slate', () => expect(pinColour(pin({ kind: 'photo' }))).toBe(PALETTE.slate))
  it('rfi: draft grey, sent blue, answered green', () => {
    expect(pinColour(pin({ kind: 'rfi', status: 'draft' }))).toBe(PALETTE.grey); expect(pinColour(pin({ kind: 'rfi', status: 'sent' }))).toBe(PALETTE.blue)
    expect(pinColour(pin({ kind: 'rfi', status: 'answered' }))).toBe(PALETTE.green)
  })
  it('keeps the six task colours apart', () => expect(new Set(['todo', 'scheduled', 'in_progress', 'blocked', 'review', 'done'].map((status) => pinColour(pin({ status })))).size).toBe(6))
})
const PALETTE = { grey: '#6b7280', blue: '#2563eb', amber: '#d97706', red: '#d7263d', purple: '#7c3aed', green: '#16a34a', slate: '#475569' }

it('labels a pin by what it points at', () => {
  expect(pinLabel(pin({ kind: 'task', label: 'Pull cable' }))).toBe('Pull cable'); expect(pinLabel(pin({ kind: 'photo' }))).toBe('Photo')
  expect(pinLabel(pin({ kind: 'rfi', label: 'RFI-3 Ceiling' }))).toBe('RFI-3 Ceiling'); expect(pinLabel(pin({ kind: 'problem', label: '' }))).toBe('Problem')
  expect(pinLabel(pin({ kind: 'device', label: 'CAM-25', note: '', device_type: 'camera', device_style: 'dome' }))).toBe('Dome camera')
  expect(pinLabel(pin({ kind: 'device', label: 'CAM-25', note: 'Per GC', device_type: 'camera', device_style: 'dome' }))).toBe('Per GC')
})

describe('coordinates', () => {
  const geoms = [sheet(), sheet({ page_rotate: 90 }), sheet({ page_box: [10, 20, 1210, 920], page_rotate: 270 }), sheet({ rotation: 180 }), sheet({ page_rotate: 90, rotation: 90, page_box: [0, 0, 612, 792] })]
  it.each([0, 90, 180, 270] as const)('round trips at viewing rotation %i and several zooms', (rotation) => {
    for (const g of geoms) for (const zoom of [0.05, 0.4, 1, 3.5, 8]) {
      const view = { zoom, panX: -123.5, panY: 77, rotation }
      const [sx, sy] = pageToView(500.25, 300.5, g, view)
      const [x, y] = viewToPage(sx, sy, g, view)
      expect(x).toBeCloseTo(500.25, 1); expect(y).toBeCloseTo(300.5, 1)
    }
  })
  it('uses the sheet\'s own turn when the view gives none', () => {
    const g = sheet({ rotation: 90 })
    expect(pageToView(10, 20, g, { zoom: 1, panX: 0, panY: 0 })).toEqual(pageToView(10, 20, sheet(), { zoom: 1, panX: 0, panY: 0, rotation: 90 }))
  })
  it('puts the page\'s top left at the pan when unrotated (y is up in a page)', () => expect(pageToView(0, 2592, sheet(), { zoom: 2, panX: 5, panY: 6 })).toEqual([5, 6]))
})

describe('canDropPin', () => {
  const active = { status: 'active' as const }
  it.each(['task', 'problem', 'photo'] as const)('%s: anyone on an active job', (kind) => {
    for (const r of ['office', 'supervisor', 'tech'] as const) expect(canDropPin(r, active, kind)).toBe(true)
  })
  it('rfi: office only', () => {
    expect(canDropPin('office', active, 'rfi')).toBe(true); expect(canDropPin('supervisor', active, 'rfi')).toBe(false); expect(canDropPin('tech', active, 'rfi')).toBe(false)
  })
  it('a closed job takes none, and no role takes none', () => {
    for (const kind of ['task', 'problem', 'photo', 'rfi'] as const) for (const status of ['complete', 'cancelled'] as const) expect(canDropPin('office', { status }, kind)).toBe(false)
    expect(canDropPin(null, active, 'task')).toBe(false)
  })
})

describe('fetchJobPlans', () => {
  // Chain fake: every builder method returns itself; awaiting gives the table's rows.
  function fake(o: { seed?: { error: unknown }; rfis?: unknown; rfiRow?: unknown } = {}) {
    const tables: Record<string, unknown[]> = {
      job_sheets: [{ id: 's1', sort_order: 1, archived: true }, { id: 's2', sort_order: 2, archived: false }],
      device_slots: [{ label: 'CAM-01' }],
      plan_pins: [
        { id: 'a', kind: 'task', label: '', tasks: { title: 'Pull', status: 'blocked' }, roadblocks: null, rfis: null },
        { id: 'b', kind: 'problem', label: '', tasks: null, roadblocks: { reason: 'Wet', status: 'open' }, rfis: null },
        { id: 'c', kind: 'rfi', label: '', tasks: null, roadblocks: null, rfis: o.rfiRow ?? { number: 'RFI-1', subject: 'Ceiling', status: 'sent' } },
        { id: 'd', kind: 'device', label: 'CAM-07', tasks: null, roadblocks: null, rfis: null }],
    }
    const order: string[] = []
    const from = vi.fn((t: string) => {
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'order', 'range']) q[m] = (...a: unknown[]) => { if (m === 'order') order.push(`${t}:${a[0]}`); return q }
      q.then = (r: (v: unknown) => unknown) => r({ data: tables[t], error: null })
      return q
    })
    const marks = [{ mark_id: 'm1', job_sheet_id: 's2', x: 5, y: 5, device_type: 'camera', device_style: null, item_name: 'Dome', slot_label: null }]
    const rpc = vi.fn((fn: string) => {
      const res = fn === 'seed_job_sheets' ? (o.seed ?? { data: 1, error: null }) : fn === 'job_device_marks' ? { data: marks, error: null }
        : { data: o.rfis ?? [{ pin_id: 'c', number: 'RFI-1', subject: 'Ceiling', status: 'sent' }], error: null }
      const q = { range: () => q, then: (r: (v: unknown) => unknown, j?: (e: unknown) => unknown) => Promise.resolve(res).then(r, j) }
      return q
    })
    return { db: { from, rpc } as unknown as SupabaseClient<Database>, rpc, order }
  }
  it('seeds first, then reads sheets (live first, by order) and pins with their status', async () => {
    const { db, rpc, order } = fake()
    const r = await fetchJobPlans(db, 'j1', 'office')
    expect(rpc.mock.calls[0]).toEqual(['seed_job_sheets', { p_job: 'j1' }]); expect(order).toContain('job_sheets:archived'); expect(order).toContain('job_sheets:sort_order')
    expect(r.sheets.map((s) => s.id)).toEqual(['s1', 's2'])
    expect(r.pins.map((p) => [p.id, p.status, p.label])).toEqual([['a', 'blocked', 'Pull'], ['b', 'open', 'Wet'], ['c', 'sent', 'RFI-1 Ceiling'], ['d', null, 'CAM-07']])
    expect(rpc).not.toHaveBeenCalledWith('job_rfi_pins', expect.anything())   // office reads the RFI from the pin's own row
  })
  it('reads the takeoff devices, labelled past the job\'s slot labels only (a dropped CAM-07 never renumbers them)', async () => {
    const { db, rpc } = fake()
    const r = await fetchJobPlans(db, 'j1', 'tech')
    expect(rpc).toHaveBeenCalledWith('job_device_marks', { p_job: 'j1' })
    expect(r.devices.map((d) => [d.mark_id, d.label])).toEqual([['m1', 'CAM-02']])
  })
  it('still reads what exists when seeding is refused (View as)', async () => {
    const { db } = fake({ seed: { error: { message: 'Read only while viewing as Terry.' } } })
    expect((await fetchJobPlans(db, 'j1', 'office')).sheets).toHaveLength(2)
  })
  it('a draft RFI (no number yet) is labelled by its subject alone', async () => {
    const { db } = fake({ rfiRow: { number: null, subject: 'Ceiling', status: 'draft' } })
    expect((await fetchJobPlans(db, 'j1', 'office')).pins.find((p) => p.id === 'c')!.label).toBe('Ceiling')
  })
  it('a field user gets RFI pin summaries from job_rfi_pins', async () => {
    const { db, rpc } = fake()
    const r = await fetchJobPlans(db, 'j1', 'tech')
    expect(rpc).toHaveBeenCalledWith('job_rfi_pins', { p_job: 'j1' }); expect(r.pins.find((p) => p.id === 'c')).toMatchObject({ status: 'sent', label: 'RFI-1 Ceiling' })
  })
})

it('keys by job', () => expect(planPinsKey('j1')).toEqual(['job-plans', 'j1']))

describe('pin tone, word and code', () => {
  it('maps statuses onto the Studio status tokens, and pinColour is the token colour', () => {
    expect(pinTone(pin({ kind: 'task', status: 'in_progress' }))).toBe('prog'); expect(pinTone(pin({ kind: 'problem', status: 'open' }))).toBe('block')
    expect(pinTone(pin({ kind: 'rfi', status: 'sent' }))).toBe('scheduled'); expect(pinTone(pin({ kind: 'photo' }))).toBe('photo')
    expect(pinColour(pin({ kind: 'task', status: 'blocked' }))).toBe(TONE_COLOUR.block)
    expect(pinTone(pin({ kind: 'device' }))).toBe('navy'); expect(TONE_COLOUR.navy).toBe('#1f3b7c')   // app/globals.css --navy
  })
  it('says the status in words (colour is never the only signal)', () => {
    expect(pinStatusWord(pin({ kind: 'task', status: 'in_progress' }))).toBe('In progress'); expect(pinStatusWord(pin({ kind: 'problem', status: 'resolved' }))).toBe('Resolved')
    expect(pinStatusWord(pin({ kind: 'photo' }))).toBe('Photo'); expect(pinStatusWord(pin({ kind: 'task', status: null }))).toBe('Unknown')
    expect(pinStatusWord(pin({ kind: 'device', device_type: 'camera', device_style: 'ptz' }))).toBe('PTZ camera')
    expect(pinStatusWord(pin({ kind: 'device', device_type: 'wap', device_style: null }))).toBe('WAP')
  })
  it('calls a device pin by its own label, D-n only without one', () => {
    const codes = pinCodes([pin({ id: 'd1', kind: 'device', label: 'CAM-25', created_at: '1' }), pin({ id: 'd2', kind: 'device', label: '', created_at: '2' })])
    expect(Object.fromEntries(codes)).toEqual({ d1: 'CAM-25', d2: 'D-1' })
  })
  it('numbers pins per kind, oldest first, whatever order they come in', () => {
    const at = (id: string, kind: PlanPin['kind'], created_at: string) => pin({ id, kind, created_at })
    const codes = pinCodes([at('c', 'task', '2026-12-03'), at('a', 'task', '2026-12-01'), at('p', 'problem', '2026-12-02'), at('r', 'rfi', '2026-12-04'), at('f', 'photo', '2026-12-05')])
    expect(Object.fromEntries(codes)).toEqual({ a: 'T-1', c: 'T-2', p: 'P-1', r: 'RFI-1', f: 'F-1' })
  })
  it('finds a takeoff sheet\'s images under its estimate and an upload\'s under the job', () => {
    expect(sheetSource({ id: 's', job_id: 'j', takeoff_sheet_id: 't' }, 'e')).toEqual({ prefix: 'e', id: 't' })
    expect(sheetSource({ id: 's', job_id: 'j', takeoff_sheet_id: null }, 'e')).toEqual({ prefix: 'jobs/j', id: 's' })
  })
})

describe('movedSortOrder', () => {
  const sheets = [
    { id: 'a', sort_order: 1, archived: false }, { id: 'b', sort_order: 2, archived: false }, { id: 'c', sort_order: 4, archived: false },
    { id: 'x', sort_order: 3, archived: true },
  ]
  it('lands between the new neighbours, or one past the end', () => {
    expect(movedSortOrder(sheets, 'c', -1)).toBe(1.5)   // between a and b
    expect(movedSortOrder(sheets, 'b', -1)).toBe(0)     // before a
    expect(movedSortOrder(sheets, 'a', 1)).toBe(3)      // between b and c
    expect(movedSortOrder(sheets, 'b', 1)).toBe(5)      // after c
  })
  it('stays inside live or archived, and is null at an end or for an unknown sheet', () => {
    expect(movedSortOrder(sheets, 'a', -1)).toBeNull(); expect(movedSortOrder(sheets, 'c', 1)).toBeNull()
    expect(movedSortOrder(sheets, 'x', -1)).toBeNull(); expect(movedSortOrder(sheets, 'nope', 1)).toBeNull()
  })
})

describe('dropping pins', () => {
  const at = { jobId: 'j1', sheetId: 's1', x: 12.5, y: 40 }
  it('a task pin sends the trimmed title, instructions, priority and due date where it was dropped', () => {
    expect(taskPinArgs(at, { title: '  Pull cable ', description: ' to IDF ', priority: 'high', due: '2026-12-09' })).toEqual({
      p_job: 'j1', p_sheet: 's1', p_x: 12.5, p_y: 40, p_title: 'Pull cable', p_description: 'to IDF', p_priority: 'high', p_due: '2026-12-09' })
    expect(taskPinArgs(at, { title: 'A', description: '', priority: 'normal', due: '' })).not.toHaveProperty('p_due')
    expect(() => taskPinArgs(at, { title: '  ', description: '', priority: 'normal', due: '' })).toThrow('Enter a task title')
  })
  it('a problem pin is always the problem kind, never Material, with the task it blocks if any', () => {
    expect(problemPinArgs(at, ' No power ', 't1')).toEqual({ p_job: 'j1', p_sheet: 's1', p_x: 12.5, p_y: 40, p_kind: 'problem', p_reason: 'No power', p_task: 't1' })
    expect(problemPinArgs(at, 'x', null)).not.toHaveProperty('p_task')
    expect(() => problemPinArgs(at, ' ', null)).toThrow('Say what is wrong.')
  })
  it('a device pin sends its type, style, label (upper case; blank: the suggestion) and note', () => {
    expect(devicePinArgs(at, { type: 'camera', style: 'dome', label: ' cam-25 ', note: ' per GC ' })).toEqual({
      p_job: 'j1', p_sheet: 's1', p_x: 12.5, p_y: 40, p_type: 'camera', p_style: 'dome', p_label: 'CAM-25', p_note: 'per GC' })
    expect(devicePinArgs(at, { type: 'wap', style: null, label: ' ', note: '' }, 'WAP-03')).toMatchObject({ p_type: 'wap', p_label: 'WAP-03' })
    expect(devicePinArgs(at, { type: 'wap', style: null, label: '', note: '' })).not.toHaveProperty('p_style')
  })
  it('a photo goes in the dropper\'s own folder, under the pin it makes', () =>
    expect(planPhotoPath('j1', 'u1', 'p1', 'IMG 1.jpg')).toBe('j1/plans/u1/p1/IMG_1.jpg'))
  it('office drops every kind; the field all but RFIs', () => {
    expect(dropKinds('office')).toEqual(['task', 'problem', 'photo', 'rfi', 'device'])
    expect(dropKinds('supervisor')).toEqual(['task', 'problem', 'photo', 'device']); expect(dropKinds('tech')).toEqual(['task', 'problem', 'photo', 'device'])
    expect(dropKinds(null)).toEqual([])
  })
  it('moves and deletes: office, leads or the maker, never read only', () => {
    expect(canMovePin('tech', 'u1', { created_by: 'u1' }, false)).toBe(true); expect(canMovePin('tech', 'u1', { created_by: 'u2' }, false)).toBe(false)
    expect(canMovePin('supervisor', 'u1', { created_by: 'u2' }, false)).toBe(true); expect(canMovePin('office', 'u1', { created_by: 'u2' }, false)).toBe(true)
    expect(canMovePin('office', 'u1', { created_by: 'u1' }, true)).toBe(false); expect(canMovePin('tech', null, { created_by: 'u1' }, false)).toBe(false)
  })

  // records storage and RPC calls in order
  const fake = (rpcError: string | null = null, refused = false) => {
    const calls: string[] = []
    const db = {
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { storage_path: 'j1/plans/u1/p1/a.jpg' }, error: null }) }) }) }),
      storage: { from: () => ({
        upload: async (path: string) => { calls.push(`upload ${path}`); return { error: null } },
        remove: async (paths: string[]) => { calls.push(`remove ${paths.join()}`); return { data: refused ? [] : paths.map((name) => ({ name })), error: null } },
      }) },
      rpc: async (fn: string, args: Record<string, unknown>) => { calls.push(`rpc ${fn} ${JSON.stringify(args)}`); return rpcError ? { data: null, error: { message: rpcError } } : { data: 'p1', error: null } },
    }
    return { db: db as unknown as SupabaseClient<Database>, calls }
  }
  it('deleting a photo pin removes its picture first, then the pin', async () => {
    const { db, calls } = fake()
    await deletePin(db, { id: 'p1', kind: 'photo', job_file_id: 'f1' })
    expect(calls).toEqual(['remove j1/plans/u1/p1/a.jpg', 'rpc delete_pin {"p_pin":"p1"}'])
    const other = fake()
    await deletePin(other.db, { id: 't1', kind: 'task', job_file_id: null })
    expect(other.calls).toEqual(['rpc delete_pin {"p_pin":"t1"}'])
  })
  it('a photo pin whose picture storage refused to remove is kept', async () => {
    const { db, calls } = fake(null, true)
    await expect(deletePin(db, { id: 'p1', kind: 'photo', job_file_id: 'f1' })).rejects.toThrow('Couldn’t delete the photo, so the pin was kept.')
    expect(calls).toEqual(['remove j1/plans/u1/p1/a.jpg'])
  })
  it('a photo pin uploads, then pins; a refused pin removes the upload', async () => {
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' })
    const ok = fake()
    expect(await dropPhotoPin(ok.db, 'u1', at, file)).toBe('p1')
    const path = ok.calls[0].slice('upload '.length)
    expect(path).toMatch(/^j1\/plans\/u1\/[0-9a-f-]{36}\/a\.jpg$/)
    expect(ok.calls[1]).toBe(`rpc create_pinned_photo ${JSON.stringify({ p_job: 'j1', p_sheet: 's1', p_x: 12.5, p_y: 40, p_storage_path: path, p_mime: 'image/jpeg', p_size: 1 })}`)
    const refused = fake('you cannot pin on this job')
    await expect(dropPhotoPin(refused.db, 'u1', at, file)).rejects.toThrow('you cannot pin on this job')
    expect(refused.calls[2]).toBe(`remove ${refused.calls[0].slice('upload '.length)}`)
  })
})

describe('fetchPinDetail', () => {
  const rows: Record<string, unknown> = {
    task_assignees: [{ user_id: 'u2' }],
    roadblocks: { author_name: 'Jess S', created_at: '2026-12-02T16:00:00Z', resolved_at: '2026-12-03T17:30:00Z', resolved_by_name: 'Will W', resolution_note: 'Fixed' },
    job_files: [{ id: 'f1', file_name: 'a.jpg', created_at: '2026-12-02T16:05:00Z', uploaded_by: 'u2' }, { id: 'f2', file_name: 'b.jpg', created_at: '2026-12-02T18:00:00Z', uploaded_by: 'u1' }],
  }
  const db = {
    from: (t: string) => {
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'order']) q[m] = () => q
      q.maybeSingle = async () => ({ data: rows[t], error: null })
      q.then = (r: (v: unknown) => unknown) => r({ data: rows[t], error: null })
      return q
    },
  } as unknown as SupabaseClient<Database>
  const name = (id: string) => ({ u1: 'Will W', u2: 'Ana R' })[id] ?? ''
  const base = { task_id: null, roadblock_id: null, job_file_id: null, created_at: '2026-12-02T15:59:00Z', created_by: 'u1' }
  it('a problem: its author, newest photo, and history oldest first on Arizona\'s clock', async () => {
    const d = await fetchPinDetail(db, { ...base, kind: 'problem', roadblock_id: 'r1' }, name)
    expect(d.assignees).toEqual(['Jess S'])
    expect(d.photo).toEqual({ id: 'f2', caption: 'Will W · Dec 2, 11:00 am' })
    expect(d.history.map(([, t]) => t)).toEqual(['Pin dropped by Will W', 'Problem raised by Jess S', 'Photo added by Ana R', 'Photo added by Will W', 'Resolved by Will W: Fixed'])
    expect(d.history[0][0]).toBe('Dec 2, 8:59 am')
  })
  it('a task: its assignees and no photo', async () => {
    const d = await fetchPinDetail(db, { ...base, kind: 'task', task_id: 't1' }, name)
    expect(d).toEqual({ assignees: ['Ana R'], photo: null, history: [['Dec 2, 8:59 am', 'Pin dropped by Will W']] })
  })
})
