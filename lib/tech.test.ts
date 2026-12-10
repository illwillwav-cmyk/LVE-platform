import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'
import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import type { Database } from '@/lib/database.types'
import { CALL_DEVICE_COLUMNS, canSendForReview, fetchJobNumber, fetchMyJob, MY_JOB_COLUMNS, myJobCards, myTaskList, setMyTaskStatus, setTaskProgress, type MyJobCard } from '@/lib/tech'

const today = '2026-11-14'
const j = (job_number: number, status: 'active' | 'complete' | 'cancelled') =>
  ({ id: `job-${job_number}`, job_number, phase_no: null, title: `Job ${job_number}`, customer_name: 'Alex Sample', site_address: '1 Main St', status })
const tk = (id: string, due_date: string | null, status: 'todo' | 'done' = 'todo') =>
  ({ id, job_id: 'job-1001', title: id, status, priority: 'normal' as const, due_date, sort_order: 0, requires_photo: false, progress_total: null })

describe('myJobCards', () => {
  it('lists active jobs only, newest first', () => expect(myJobCards([j(1001, 'active'), j(1002, 'active'), j(1003, 'complete'), j(1004, 'cancelled')], [], today)
    .map((c) => c.job_number)).toEqual([1002, 1001]))
  it('puts overdue tasks first, undated last, and hides done', () => expect(myJobCards([j(1001, 'active')],
    [tk('a', null), tk('b', '2026-11-20'), tk('c', '2026-11-01'), tk('d', '2026-11-02', 'done')], '2026-11-14')[0].tasks.map((x) => x.id)).toEqual(['c', 'b', 'a']))
  it('keeps a job whose tasks are all done', () => expect(myJobCards([j(1001, 'active')], [tk('d', null, 'done')], today)[0].tasks).toEqual([]))
})

describe('myTaskList', () => {
  const card = (job_number: number, tasks: MyJobCard['tasks']): MyJobCard =>
    ({ id: `job-${job_number}`, job_number, phase_no: null, title: `Job ${job_number}`, customer_name: 'Alex Sample', site_address: '1 Main St', tasks })
  // Review Focus 8
  it('orders my tasks: overdue, today, then by date, undated last, across jobs', () => {
    const rows = myTaskList([card(1002, [tk('a', null), tk('b', '2026-11-20')]), card(1001, [tk('c', '2026-11-14'), tk('d', '2026-11-01'), tk('e', '2026-11-10')])], '2026-11-14')
    expect(rows.map((r) => [r.id, r.when, r.jobNumber])).toEqual([['d', 'overdue', 1001], ['e', 'overdue', 1001], ['c', 'today', 1001], ['b', 'later', 1002], ['a', 'undated', 1002]])
  })
  it('breaks a tie on the date by job number, then the order on the card', () => {
    const rows = myTaskList([card(1002, [tk('a', null), tk('b', null)]), card(1001, [tk('c', null)])], '2026-11-14')
    expect(rows.map((r) => r.id)).toEqual(['c', 'a', 'b'])
  })
  it('has nothing to list when every job is done or gone', () => expect(myTaskList([card(1001, [])], '2026-11-14')).toEqual([]))
})

describe('setMyTaskStatus', () => {
  // A hand-rolled fake: records the one call and answers with `result`.
  function fake(result: { data: { id: string }[] | null; error: { code: string; message: string } | null }) {
    const calls: unknown[] = []
    const db = {
      from: (table: string) => ({
        update: (patch: unknown) => ({
          eq: (_column: 'id', id: string) => ({
            select: async () => { calls.push({ table, op: 'update', patch, id }); return result },
          }),
        }),
      }),
    } as unknown as SupabaseClient<Database>
    return { db, calls }
  }

  it('sets only In progress or Ready for review; Blocked is a roadblock', async () => {
    const { db, calls } = fake({ data: [{ id: 't1' }], error: null })
    await setMyTaskStatus(db, 't1', 'review')
    expect(calls).toEqual([{ table: 'tasks', op: 'update', patch: { status: 'review' }, id: 't1' }])
    // @ts-expect-error Blocked goes through reportRoadblock, with a reason
    const blocked = () => setMyTaskStatus(db, 't1', 'blocked')
    expect(blocked).toBeTypeOf('function')   // never called: the check is the type error above (npx tsc)
  })
  it('passes the database refusal through', async () =>
    expect(setMyTaskStatus(fake({ data: null, error: { code: '42501', message: 'this task is done' } }).db, 't1', 'in_progress')).rejects.toThrow('this task is done'))
  it('says so when the task is no longer theirs', async () =>
    expect(setMyTaskStatus(fake({ data: [], error: null }).db, 't1', 'review')).rejects.toThrow('This task is no longer yours'))
})

describe('setTaskProgress', () => {
  function stubProgressDb(
    updateRes: { data: { id: string }[] | null; error: { code: string; message: string } | null },
    readRes: { data: { progress_done: number } | null; error: { message: string } | null } = { data: null, error: null },
  ) {
    const calls: unknown[] = []
    const db = {
      from: (table: string) => ({
        update: (patch: unknown) => ({
          eq: (c1: string, v1: unknown) => ({
            eq: (c2: string, v2: unknown) => ({
              select: async () => { calls.push({ table, op: 'update', patch, where: [[c1, v1], [c2, v2]] }); return updateRes },
            }),
          }),
        }),
        select: (cols: string) => ({
          eq: (c1: string, v1: unknown) => ({
            maybeSingle: async () => { calls.push({ table, op: 'select', cols, where: [[c1, v1]] }); return readRes },
          }),
        }),
      }),
    } as unknown as SupabaseClient<Database>
    return { db, calls }
  }

  it('updates progress_done (and total/unit/status when given) with optimistic eq(progress_done, seen)', async () => {
    const { db, calls } = stubProgressDb({ data: [{ id: 't1' }], error: null })
    const res = await setTaskProgress(db, 't1', 0, { done: 6, total: 15, unit: 'cables', startIfTodo: true })
    expect(res).toEqual({ ok: true })
    expect(calls).toEqual([{
      table: 'tasks', op: 'update',
      patch: { progress_done: 6, progress_total: 15, progress_unit: 'cables', status: 'in_progress' },
      where: [['id', 't1'], ['progress_done', 0]],
    }])
  })

  it('returns { ok: false, current } when another tech updated progress_done first', async () => {
    const { db, calls } = stubProgressDb({ data: [], error: null }, { data: { progress_done: 8 }, error: null })
    const res = await setTaskProgress(db, 't1', 6, { done: 7 })
    expect(res).toEqual({ ok: false, current: 8 })
    expect(calls).toHaveLength(2)
    expect(calls[1]).toEqual({ table: 'tasks', op: 'select', cols: 'progress_done', where: [['id', 't1']] })
  })

  it('throws when the database rejects the update', async () => {
    const { db } = stubProgressDb({ data: null, error: { code: '42501', message: 'the office sets the total' } })
    await expect(setTaskProgress(db, 't1', 6, { done: 6, total: 20 })).rejects.toThrow('the office sets the total')
  })

  it('throws when the task is no longer visible after 0 rows updated', async () => {
    const { db } = stubProgressDb({ data: [], error: null }, { data: null, error: null })
    await expect(setTaskProgress(db, 't1', 6, { done: 7 })).rejects.toThrow('This task is no longer yours')
  })
})

it('a photo task cannot go for review until it has a photo', () => {
  expect(canSendForReview({ requires_photo: true }, 0)).toBe(false)
  expect(canSendForReview({ requires_photo: true }, 1)).toBe(true)
  expect(canSendForReview({ requires_photo: false }, 0)).toBe(true)
})

// Every app file reached from the roots through `@/…` and relative imports (type imports included). Packages are skipped.
async function importWalk(roots: string[]): Promise<string[]> {
  const list = (dir: string): string[] => !existsSync(dir) ? [] : !statSync(dir).isDirectory() ? [dir] : readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? list(path) : /\.tsx?$/.test(name) ? [path] : []
  })
  const resolve = (base: string) => [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]
    .find((p) => existsSync(p) && statSync(p).isFile())
  const reached = new Set<string>()
  const queue = roots.flatMap(list)
  for (let file = queue.pop(); file; file = queue.pop()) {
    if (reached.has(file)) continue
    reached.add(file)
    // `from '…'`, a bare `import '…'` and `import('…')`
    for (const [, spec] of readFileSync(file, 'utf8').matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g)) {
      const base = spec.startsWith('@/') ? spec.slice(2) : spec.startsWith('.') ? normalize(join(dirname(file), spec)) : null
      if (base === null) continue
      const found = resolve(base)
      if (!found) throw new Error(`${file} imports ${spec}, which is not a file in the app`)
      queue.push(found)
    }
  }
  return [...reached].map((f) => f.replaceAll('\\', '/'))
}

// Review Focus 1, the bundle half: nothing a tech screen loads, directly or through another file, knows about money
// (or about a service call's billing and warranty words: lib/service-calls)
it('no tech screen reaches a money module through any chain of imports', async () => {
  const reached = await importWalk(['app/(tech)', 'components/tech', 'app/(guide)', 'components/guide'])
  expect(reached).toEqual(expect.arrayContaining(['lib/tech.ts', 'lib/tasks.ts', 'lib/job-common.ts', 'lib/job-materials.ts', 'lib/job-files.ts',
    'lib/field-log.ts', 'lib/daily-report.ts', 'lib/time.ts', 'lib/material-requests.ts', 'lib/roadblocks.ts',
    'lib/guides.ts', 'lib/guide-text.ts', 'lib/notifications.ts', 'lib/sites.ts', 'lib/plan-devices.ts', 'lib/hub.ts']))
  expect(reached.filter((f) => /^lib\/(pricing|money|estimate-data|estimate-xlsx|proposal|proposal-pdf|jobs|job-baseline|po-cost|po-pdf|vendor-prices|price-import|price-age|special-costs|assembly-from-lines|e-signing|e-signing-server|site-list|jobber-jobs|job-costing|dashboard|dashboard-layout|change-orders|device-slots|device-schedule-pdf|service-calls|inventory-value|meetings)\.tsx?$/.test(f))).toEqual([])
})

// Slice 4: the hub rules and the two hub components the supervisor's field page loads know nothing about money
it('the project hub reaches no money module', async () => {
  const reached = await importWalk(['lib/hub.ts', 'components/job/progress-strip.tsx', 'components/job/plan-tab.tsx'])
  expect(reached).toContain('lib/hub.ts')
  expect(reached.filter((f) => /^lib\/(pricing|money|estimate-data|estimate-xlsx|proposal|proposal-pdf|jobs|job-baseline|po-cost|po-pdf|vendor-prices|price-import|price-age|special-costs|assembly-from-lines|e-signing|e-signing-server|site-list|jobber-jobs|job-costing|dashboard|dashboard-layout|change-orders|project)\.tsx?$/.test(f))).toEqual([])
})

// Slice 6: the closeout rules and components, shared by the office, supervisor and tech screens, know nothing about money
it('closeout reaches no money module', async () => {
  const reached = await importWalk(['lib/closeout.ts', 'components/closeout'])
  expect(reached).toEqual(expect.arrayContaining(['lib/closeout.ts', 'components/closeout/closeout-checklist.tsx']))
  expect(reached.filter((f) => /^lib\/(pricing|money|estimate-data|estimate-xlsx|proposal|proposal-pdf|jobs|job-baseline|po-cost|po-pdf|vendor-prices|price-import|price-age|special-costs|assembly-from-lines|e-signing|e-signing-server|site-list|jobber-jobs|job-costing|dashboard|dashboard-layout|change-orders|project)\.tsx?$/.test(f))).toEqual([])
})

// Inventory value: /my, /field and /inventory share the board, so it knows nothing about money. Only the office page's
// wrapper loads the value maths, costs and the Receive sheet's item form, and hands the board finished cells.
it('the shared inventory board reaches no money module; the office wrapper does', async () => {
  const money = /^lib\/(money|inventory-value|library|item-form|vendor-prices|pricing)\.tsx?$/
  const board = await importWalk(['components/inventory/inventory-board.tsx', 'lib/inventory.ts'])
  expect(board.filter((f) => money.test(f) || f.startsWith('components/inventory/office-'))).toEqual([])
  const office = await importWalk(['app/(app)/inventory/page.tsx'])
  expect(office).toEqual(expect.arrayContaining(['lib/inventory-value.ts', 'components/inventory/inventory-board.tsx']))
})

// The field screens are walked in lib/field-wall.test.ts, which allows the office-only panel's dynamic import.
it('no crew module reaches lib/job-costing.ts', async () => {
  const reached = await importWalk(['lib/field.ts', 'lib/job-common.ts'])
  expect(reached.filter((f) => f === 'lib/job-costing.ts')).toEqual([])
})

// The banner and the check-in card name the job a tech is still checked in at from the job itself, so a job the office
// marked Complete keeps its name and link; null only when row-level security hides it (taken off it, or cancelled).
describe('fetchJobNumber', () => {
  const jobsDb = (row: { job_number: number; phase_no: number | null } | null) => ({
    from: (table: string) => ({ select: (cols: string) => ({ eq: (col: string, id: string) => ({
      maybeSingle: async () => ({ data: table === 'jobs' && cols === 'job_number, phase_no' && col === 'id' && id === 'job-1003' ? row : null, error: null }),
    }) }) }),
  }) as unknown as SupabaseClient<Database>
  it('reads the number of a job the tech can still see, Complete or not', async () => expect(await fetchJobNumber(jobsDb({ job_number: 1003, phase_no: 2 }), 'job-1003')).toEqual({ job_number: 1003, phase_no: 2 }))
  it('is null for a job the tech can no longer see', async () => expect(await fetchJobNumber(jobsDb(null), 'job-1003')).toBeNull())
})

// The tech's phone keeps the job (offline cache): no billing word, warranty-for job or warranty date reaches it.
describe('what a tech screen reads', () => {
  const office = /\*|service_billing|warranty|price|cost|sell|margin|budget|contract|amount|cents|msrp/
  it('the job: named columns, none of them billing or warranty', async () => {
    let cols = ''
    const db = { from: () => ({ select: (c: string) => { cols = c; return { eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) } } }) }
    expect(await fetchMyJob(db as never, 'job-1')).toBeNull()
    expect(cols).toBe(MY_JOB_COLUMNS)
    expect(cols).not.toMatch(office)
  })
  it('the device a call is about: no warranty date', () => expect(CALL_DEVICE_COLUMNS).not.toMatch(office))
})
