import { describe, expect, it } from 'vitest'
import { fetchSupervisorBadges, fieldHome, sortFieldJobs, startYourDay, supervisorBadgesKey } from '@/lib/field'

const job = (job_number: number) => ({ id: `job-${job_number}`, job_number, phase_no: null, title: `Job ${job_number}`, customer_name: 'Alex Sample' })
const task = (id: string, job_number: number, status: 'todo' | 'review' | 'done', created_at: string) =>
  ({ id, job_id: `job-${job_number}`, title: id, status, due_date: null, created_at })
const open = (id: string, job_number: number, created_at: string, taskTitle: string | null = null) =>
  ({ id, job_id: `job-${job_number}`, reason: `reason ${id}`, author_name: 'Dev Tech', created_at, task: taskTitle === null ? null : { title: taskTitle } })

describe('fieldHome', () => {
  it("Ready for review lists every job's tasks waiting to be closed, oldest first", () => {
    const home = fieldHome({
      jobs: [job(1001), job(1002)],
      tasks: [
        task('new', 1002, 'review', '2026-11-14T10:00:00Z'),
        task('old', 1001, 'review', '2026-11-01T10:00:00Z'),
        task('open', 1001, 'todo', '2026-10-01T10:00:00Z'),
        task('closed', 1002, 'done', '2026-10-01T10:00:00Z'),
      ],
      roadblocks: [],
    })
    expect(home.review.map((t) => [t.id, t.jobId, t.jobNumber])).toEqual([['old', 'job-1001', 1001], ['new', 'job-1002', 1002]])
  })

  it('jobs: newest number first, with open task, roadblock, review and unassigned counts', () => {
    const home = fieldHome({
      jobs: [job(1001), job(1003), job(1002)],
      tasks: [
        task('a', 1001, 'todo', '2026-11-01T00:00:00Z'),
        task('b', 1001, 'review', '2026-11-01T00:00:00Z'),
        task('c', 1001, 'done', '2026-11-01T00:00:00Z'),
        task('d', 1003, 'done', '2026-11-01T00:00:00Z'),
      ],
      roadblocks: [open('r1', 1001, '2026-11-01T00:00:00Z'), open('r2', 1001, '2026-11-02T00:00:00Z'), open('r3', 1002, '2026-11-03T00:00:00Z')],
      assignees: [{ task_id: 'b', user_id: 'u1' }],
    })
    expect(home.jobs.map((j) => [j.job_number, j.openTasks, j.openRoadblocks, j.review, j.unassigned])).toEqual([
      [1003, 0, 0, 0, 0],
      [1002, 0, 1, 0, 0],
      [1001, 2, 2, 1, 1],
    ])
    expect(home.jobs[0]).toEqual({
      id: 'job-1003',
      job_number: 1003,
      phase_no: null,
      title: 'Job 1003',
      customer_name: 'Alex Sample',
      openTasks: 0,
      openRoadblocks: 0,
      review: 0,
      unassigned: 0,
    })
  })

  it('shows a job nobody leads, with its open task and problem (office sees every active job)', () => {
    const home = fieldHome({
      jobs: [job(1001)],
      tasks: [task('t', 1001, 'todo', '2026-11-01T10:00:00Z')],
      roadblocks: [open('r', 1001, '2026-11-02T10:00:00Z', 't')],
    })
    expect(home.jobs.map((j) => [j.job_number, j.openTasks, j.openRoadblocks])).toEqual([[1001, 1, 1]])
  })

  it('Needs a look: open roadblocks across active jobs only, oldest first', () => {
    const home = fieldHome({
      jobs: [job(1001), job(1002)],
      tasks: [],
      roadblocks: [
        open('new', 1002, '2026-11-14T10:00:00Z', 'Head end'),
        open('old', 1001, '2026-11-01T10:00:00Z'),
        open('gone', 1009, '2026-10-01T10:00:00Z'), // non-active job: not listed or counted
      ],
    })
    expect(home.roadblocks).toEqual([
      { id: 'old', jobId: 'job-1001', jobNumber: 1001, jobPhase: null, taskTitle: null, reason: 'reason old', who: 'Dev Tech', createdAt: '2026-11-01T10:00:00Z' },
      { id: 'new', jobId: 'job-1002', jobNumber: 1002, jobPhase: null, taskTitle: 'Head end', reason: 'reason new', who: 'Dev Tech', createdAt: '2026-11-14T10:00:00Z' },
    ])
    expect(startYourDay(home, home.crew).problems).toBe(2)
  })

  it('computes startYourDay counts and crew on-site status', () => {
    const now = new Date('2026-11-27T17:00:00Z')
    const home = fieldHome(
      {
        jobs: [job(1001), job(1002)],
        tasks: [
          task('t1', 1001, 'review', '2026-11-27T12:00:00Z'),
          task('t2', 1001, 'todo', '2026-11-27T13:00:00Z'),
          task('t3', 1002, 'todo', '2026-11-27T14:00:00Z'),
        ],
        roadblocks: [open('r1', 1001, '2026-11-27T11:00:00Z')],
        assignees: [{ task_id: 't1', user_id: 'u1' }],
        openEntries: [{ user_id: 'u1', job_id: 'job-1001', started_at: '2026-11-27T14:42:00Z', ended_at: null }],
        techs: [
          { id: 'u1', full_name: 'Dev Tech' },
          { id: 'u2', full_name: 'Maria R.' },
        ],
      },
      now,
    )
    expect(startYourDay(home, home.crew)).toEqual({
      problems: 1,
      review: 1,
      unassigned: 2,
      onSite: 1,
    })
    expect(home.crew[0]).toMatchObject({ name: 'Dev Tech', onSiteAt: 'Job 1001', openTasks: 1 })
    expect(home.crew[1]).toEqual({ userId: 'u2', name: 'Maria R.', onSiteAt: null, since: null, openTasks: 0 })
  })

  it('sorts field jobs by problems desc, then review desc, then unassigned desc, then job number desc', () => {
    const sorted = sortFieldJobs([
      { id: 'j1', job_number: 1001, phase_no: null, title: 'A', customer_name: 'C', openTasks: 1, openRoadblocks: 0, review: 0, unassigned: 1 },
      { id: 'j2', job_number: 1002, phase_no: null, title: 'B', customer_name: 'C', openTasks: 1, openRoadblocks: 0, review: 2, unassigned: 0 },
      { id: 'j3', job_number: 1003, phase_no: null, title: 'C', customer_name: 'C', openTasks: 1, openRoadblocks: 1, review: 0, unassigned: 0 },
      { id: 'j4', job_number: 1004, phase_no: null, title: 'D', customer_name: 'C', openTasks: 0, openRoadblocks: 0, review: 0, unassigned: 0 },
    ])
    expect(sorted.map((j) => j.job_number)).toEqual([1003, 1002, 1001, 1004])
  })
})

describe('fetchSupervisorBadges', () => {
  it('queries open problems and review tasks on active jobs only and ignores material_requests', async () => {
    expect(supervisorBadgesKey).toEqual(['roadblocks', 'supervisor-badges'])
    const queries: { table: string; select: string; opts: unknown; eqs: [string, unknown][] }[] = []
    const db = {
      from: (table: string) => {
        const rec = { table, select: '', opts: undefined as unknown, eqs: [] as [string, unknown][] }
        queries.push(rec)
        const chain = {
          select: (s: string, opts?: unknown) => { rec.select = s; rec.opts = opts; return chain },
          eq: (col: string, val: unknown) => { rec.eqs.push([col, val]); return chain },
          then: (resolve: (v: unknown) => void) => resolve({ count: table === 'roadblocks' ? 2 : 3, error: null }),
        }
        return chain
      },
    }

    const res = await fetchSupervisorBadges(db as never)
    expect(res).toEqual({ problems: 2, review: 3 })
    expect(queries.map((q) => q.table)).toEqual(['roadblocks', 'tasks'])
    expect(queries.every((q) => q.table !== 'material_requests')).toBe(true)
    expect(queries[0].opts).toEqual({ count: 'exact', head: true })
    expect(queries[0].eqs).toEqual([['kind', 'problem'], ['status', 'open'], ['job.status', 'active']])
    expect(queries[1].opts).toEqual({ count: 'exact', head: true })
    expect(queries[1].eqs).toEqual([['status', 'review'], ['job.status', 'active']])
  })
})
