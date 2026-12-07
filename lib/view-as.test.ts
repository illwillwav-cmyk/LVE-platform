import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import type { Database } from '@/lib/database.types'
import { readOnlyClient } from '@/lib/supabase/read-only'
import { fetchMyJob, fetchMyJobs } from '@/lib/tech'
import { readViewAs, screenPerms } from '@/lib/view-as'

const TECH = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'
const OFFICE = '33333333-3333-4333-8333-333333333333'
type Row = Record<string, unknown>

// A chainable, read-only fake of the browser/server client over in-memory tables. eq on 'rel.col' keeps rows whose
// embedded `rel` has a match (an !inner join); everything else the fetchers chain is accepted and ignored.
function fakeDb(tables: Record<string, Row[]>, sub = OFFICE) {
  const queried: string[] = []
  const builder = (table: string) => {
    let rows = [...(tables[table] ?? [])]
    const b: Record<string, unknown> = {}
    const keep = (f: (r: Row) => boolean) => { rows = rows.filter(f); return b }
    Object.assign(b, {
      select: () => b, order: () => b, range: () => b,
      eq: (col: string, v: unknown) => col.includes('.')
        ? keep((r) => (r[col.split('.')[0]] as Row[] | undefined)?.some((x) => x[col.split('.')[1]] === v) ?? false)
        : keep((r) => r[col] === v),
      neq: (col: string, v: unknown) => keep((r) => r[col] !== v),
      is: (col: string, v: unknown) => keep((r) => (r[col] ?? null) === v),
      in: (col: string, vs: unknown[]) => keep((r) => vs.includes(r[col])),
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      then: (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(ok, bad),
    })
    return b
  }
  const db = {
    auth: { getClaims: async () => ({ data: { claims: { sub } } }) },
    from: (t: string) => { queried.push(t); return builder(t) },
    storage: { from: () => ({ createSignedUrls: async () => ({ data: [], error: null }) }) },
  }
  return { db: db as unknown as SupabaseClient<Database>, queried }
}

const jar = (v?: string) => ({ get: (n: string) => (n === 'lve_view_as' && v ? { value: v } : undefined) })
const people = [
  { id: TECH, full_name: 'Terry Tech', role: 'tech' },
  { id: OTHER, full_name: 'Sam Super', role: 'supervisor' },
  { id: OFFICE, full_name: 'Olive Office', role: 'office' },
]

describe('readViewAs', () => {
  const session = (role: string | null) => ({ supabase: fakeDb({ profiles: people }).db, role })
  const active = async () => null

  it('names an active tech or supervisor for an office user', async () => {
    expect(await readViewAs(jar(TECH), session('office'), active)).toEqual({ id: TECH, name: 'Terry Tech', role: 'tech' })
    expect(await readViewAs(jar(OTHER), session('office'), active)).toEqual({ id: OTHER, name: 'Sam Super', role: 'supervisor' })
  })
  it.each(['supervisor', 'tech', null])('ignores the cookie for a %s session', async (role) => {
    expect(await readViewAs(jar(TECH), session(role), active)).toBeNull()
  })
  it('ignores no session, no cookie, and a cookie that is not an id', async () => {
    expect(await readViewAs(jar(TECH), null, active)).toBeNull()
    expect(await readViewAs(jar(), session('office'), active)).toBeNull()
    expect(await readViewAs(jar("x' or 1=1"), session('office'), active)).toBeNull()
  })
  it('ignores an office user, an unknown id, and someone whose access was removed', async () => {
    expect(await readViewAs(jar(OFFICE), session('office'), active)).toBeNull()
    expect(await readViewAs(jar('44444444-4444-4444-8444-444444444444'), session('office'), active)).toBeNull()
    const removed = vi.fn(async () => '2999-01-01T00:00:00Z')
    expect(await readViewAs(jar(TECH), session('office'), removed)).toBeNull()
    expect(removed).toHaveBeenCalledWith(TECH)
  })
})

describe('screenPerms', () => {
  const session = (asked: string[]) => ({
    perms: new Set(['money.costs', 'money.labor'] as const),
    supabase: { rpc: async (fn: string, args: { p_user: string }) => { asked.push(`${fn}:${args.p_user}`); return { data: ['money.costs', 'purchasing.requests'], error: null } } },
  }) as unknown as Parameters<typeof screenPerms>[0]
  it('is your own set when not viewing as anyone', async () => {
    const asked: string[] = []
    expect(await screenPerms(session(asked), null)).toEqual({ perms: ['money.costs', 'money.labor'], hidden: [] })
    expect(asked).toEqual([])
  })
  it('is the viewed person\'s set while viewing as, with what the viewer lacks', async () => {
    const asked: string[] = []
    expect(await screenPerms(session(asked), { id: 's1', name: 'Sam', role: 'supervisor' }))
      .toEqual({ perms: ['money.costs', 'purchasing.requests'], hidden: ['purchasing.requests'] })
    expect(asked).toEqual(['effective_permissions:s1'])
  })
})

describe('readOnlyClient', () => {
  const MSG = 'Read only while viewing as Terry Tech.'
  const calls: string[] = []
  const table = { select: () => { calls.push('select'); return 'rows' }, insert: () => calls.push('insert'), update: () => calls.push('update'),
    upsert: () => calls.push('upsert'), delete: () => calls.push('delete') }
  const bucket = { upload: () => calls.push('upload'), remove: () => calls.push('remove'), createSignedUrl: () => 'url' }
  const raw = { from: () => table, rpc: (fn: string) => { calls.push(`rpc:${fn}`); return 'rpc' }, storage: { from: () => bucket },
    auth: { getClaims: () => 'claims' } } as unknown as SupabaseClient<Database>
  type Loose = (...a: unknown[]) => unknown
  const db = readOnlyClient(raw, 'Terry Tech') as unknown as { from: (t: string) => Record<string, Loose>; rpc: Loose
    storage: { from: (b: string) => Record<string, Loose> }; auth: Record<string, Loose> }

  it('throws on every table write and lets reads through', () => {
    for (const op of ['insert', 'update', 'upsert', 'delete'] as const) expect(() => db.from('tasks')[op]({})).toThrow(MSG)
    expect(db.from('tasks').select('*')).toBe('rows')
    expect(calls).toEqual(['select'])
  })
  it('throws on a write RPC and file uploads, and allows read RPCs, signed links and auth', () => {
    expect(() => db.rpc('report_roadblock', {})).toThrow(MSG)
    expect(() => db.rpc('check_out', {})).toThrow(MSG)
    // plan pins: dropping, moving and deleting are writes; only the field's RFI summary reads
    for (const fn of ['create_pinned_task', 'create_pinned_problem', 'create_pinned_photo', 'create_pinned_device', 'pin_rfi', 'move_pin', 'delete_pin', 'seed_job_sheets', 'add_job_sheet'])
      expect(() => db.rpc(fn, {})).toThrow(MSG)
    expect(() => db.storage.from('job-files').upload('a', new Blob())).toThrow(MSG)
    expect(() => db.storage.from('job-files').remove(['a'])).toThrow(MSG)
    // permission editors are writes; reading a set is what View as needs
    for (const fn of ['save_role', 'delete_role', 'set_role_permissions', 'set_person_permissions', 'set_person_role', 'add_person_profile', 'record_access_change'])
      expect(() => db.rpc(fn, {})).toThrow(MSG)
    expect(db.rpc('effective_permissions', {})).toBe('rpc')
    expect(db.rpc('my_permissions', {})).toBe('rpc')
    calls.length = 1
    expect(db.rpc('site_other_jobs', {})).toBe('rpc')
    expect(db.storage.from('job-files').createSignedUrl('a', 60)).toBe('url')
    expect(db.auth.getClaims()).toBe('claims')
    for (const k of ['rest', 'functions', 'channel'] as const) expect(() => (db as unknown as Record<string, unknown>)[k]).toThrow(MSG)
    expect(calls).toEqual(['select', 'rpc:site_other_jobs'])
  })
})

describe('tech fetchers viewing as a tech', () => {
  const job = (id: string, n: number) => ({ id, job_number: n, phase_no: null, title: id, customer_name: 'C', site_address: 'A', site_contact: '', status: 'active' })
  const task = (id: string, job_id: string, who: string) => ({ id, job_id, title: id, status: 'todo', priority: 'normal', due_date: null, sort_order: 0,
    task_assignees: [{ user_id: who }] })
  // Office RLS returns every active job and task; only the viewed tech's assignments may show.
  const tables = {
    jobs: [job('j-task', 1), job('j-visit', 2), job('j-clock', 3), job('j-none', 4)],
    tasks: [task('t-mine', 'j-task', TECH), task('t-theirs', 'j-task', OTHER), task('t-other', 'j-none', OTHER)],
    task_assignees: [{ job_id: 'j-task', task_id: 't-mine', user_id: TECH }, { job_id: 'j-task', task_id: 't-theirs', user_id: OTHER },
      { job_id: 'j-none', task_id: 't-other', user_id: OTHER }],
    job_schedule_assignees: [{ job_id: 'j-visit', schedule_id: 's1', user_id: TECH }],
    time_entries: [{ job_id: 'j-clock', user_id: TECH, ended_at: null }, { job_id: 'j-none', user_id: TECH, ended_at: '2026-12-01T00:00:00Z' }],
    job_materials: [], task_guides: [], task_line_items: [],
  }

  it('fetchMyJobs lists only the jobs the tech is on (task, visit or clocked in) and only their tasks', async () => {
    const cards = await fetchMyJobs(fakeDb(tables).db, TECH)
    expect(cards.map((c) => c.id).sort()).toEqual(['j-clock', 'j-task', 'j-visit'])
    expect(cards.find((c) => c.id === 'j-task')!.tasks.map((t) => t.id)).toEqual(['t-mine'])
  })
  it('fetchMyJob gives nothing for a job the tech is not on, and only their tasks on one they are', async () => {
    expect(await fetchMyJob(fakeDb(tables).db, 'j-none', TECH)).toBeNull()
    const mine = await fetchMyJob(fakeDb(tables).db, 'j-task', TECH)
    expect(mine!.tasks.map((t) => t.id)).toEqual(['t-mine'])
  })
  it('fetchMyJob as the tech: My tasks are only their own, though RLS now returns every task on the job', async () => {
    const own = await fetchMyJob(fakeDb(tables, TECH).db, 'j-task')
    expect(own!.tasks.map((t) => t.id)).toEqual(['t-mine'])
  })
})

describe('setViewAs', () => {
  it('is refused to anyone but office, and sets no cookie', async () => {
    vi.resetModules()
    const set = vi.fn()
    vi.doMock('next/headers', () => ({ cookies: async () => ({ set, delete: set }) }))
    for (const role of ['supervisor', 'tech', null]) {
      vi.doMock('@/lib/auth', async (orig) => ({ ...(await orig<typeof import('@/lib/auth')>()), getSessionRole: async () => (role ? { role } : null) }))
      const { setViewAs } = await import('@/lib/view-as-actions')
      expect((await setViewAs(TECH)).ok).toBe(false)
      expect((await setViewAs(null)).ok).toBe(false)
      vi.resetModules()
    }
    expect(set).not.toHaveBeenCalled()
  })
})
