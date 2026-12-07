// The field app's home: supervisors, and office in field mode (no read here is scoped to the viewer). Crew-safe: zero money/pricing imports.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { jobLabel } from '@/lib/job-common'
import { fetchAll } from '@/lib/paging'
import type { TaskRow, TaskStatus } from '@/lib/tasks'
import { isStale } from '@/lib/time'

type JobRow = Database['public']['Tables']['jobs']['Row']

export interface HomeTask {
  id: string
  title: string
  status: TaskStatus
  due_date: string | null
  jobId: string
  jobNumber: number
  jobPhase: number | null
  created_at: string
}

export interface FieldJobCard {
  id: string
  job_number: number
  phase_no: number | null
  title: string
  customer_name: string
  openTasks: number
  openRoadblocks: number
  review: number
  unassigned: number
}

export interface NeedsLook {
  id: string
  jobId: string
  jobNumber: number
  jobPhase: number | null
  taskTitle: string | null
  reason: string
  who: string
  createdAt: string
}

export interface StartYourDay {
  problems: number
  review: number
  unassigned: number
  onSite: number
}

export interface CrewRow {
  userId: string
  name: string
  onSiteAt: string | null
  since: string | null
  openTasks: number
}

export interface FieldHome {
  roadblocks: NeedsLook[]
  review: HomeTask[]
  jobs: FieldJobCard[]
  crew: CrewRow[]
}

type OpenRoadblock = {
  id: string
  job_id: string
  reason: string
  author_name: string
  created_at: string
  task: { title: string } | null
}

type TaskAssigneeRef = { task_id: string; user_id: string }
type OpenTimeRef = { user_id: string; job_id: string; started_at: string; ended_at: string | null }
type TechProfileRef = { id: string; full_name: string }

export const fieldHomeKey = ['field', 'home'] as const
export const supervisorBadgesKey = ['roadblocks', 'supervisor-badges'] as const

export async function fetchSupervisorBadges(db: SupabaseClient<Database>): Promise<{ problems: number; review: number }> {
  const [problemsRes, reviewRes] = await Promise.all([
    db
      .from('roadblocks')
      .select('id, job:jobs!inner(status)', { count: 'exact', head: true })
      .eq('kind', 'problem')
      .eq('status', 'open')
      .eq('job.status', 'active'),
    db
      .from('tasks')
      .select('id, job:jobs!inner(status)', { count: 'exact', head: true })
      .eq('status', 'review')
      .eq('job.status', 'active'),
  ])
  if (problemsRes.error) throw problemsRes.error
  if (reviewRes.error) throw reviewRes.error
  return { problems: problemsRes.count ?? 0, review: reviewRes.count ?? 0 }
}

const phoenixClockFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Phoenix',
  hour: 'numeric',
  minute: '2-digit',
})

// Row-level security already limits a supervisor to active jobs; office gets all active jobs, whoever leads them.
export async function fetchFieldHome(db: SupabaseClient<Database>): Promise<FieldHome> {
  const [jobs, tasks, roadblocks, assignees, openEntries, techs] = await Promise.all([
    fetchAll((from, to) =>
      db.from('jobs').select('id, job_number, phase_no, title, customer_name').eq('status', 'active').order('id').range(from, to),
    ),
    fetchAll((from, to) =>
      db
        .from('tasks')
        .select('id, job_id, title, status, due_date, created_at, job:jobs!inner(status)')
        .eq('job.status', 'active')
        .neq('status', 'done')
        .order('id')
        .range(from, to),
    ),
    fetchAll((from, to) =>
      db
        .from('roadblocks')
        .select('id, job_id, reason, author_name, created_at, task:tasks(title)')
        .eq('kind', 'problem')   // material requests are the office's to order, not a supervisor's problem to clear
        .eq('status', 'open')
        .order('id')
        .range(from, to),
    ),
    fetchAll((from, to) =>
      db.from('task_assignees').select('task_id, user_id').order('task_id').order('user_id').range(from, to),
    ),
    fetchAll((from, to) =>
      db.from('time_entries').select('user_id, job_id, started_at, ended_at').is('ended_at', null).order('started_at').range(from, to),
    ),
    fetchAll((from, to) =>
      db.from('profiles').select('id, full_name').eq('role', 'tech').order('full_name').order('id').range(from, to),
    ),
  ])
  return fieldHome({ jobs, tasks, roadblocks, assignees, openEntries, techs }, new Date())
}

// Needs a look (open roadblocks) and Ready for review: oldest first. Jobs: newest number first by default; use sortFieldJobs for priority order.
export function fieldHome(
  rows: {
    jobs: Pick<JobRow, 'id' | 'job_number' | 'phase_no' | 'title' | 'customer_name'>[]
    tasks: Pick<TaskRow, 'id' | 'job_id' | 'title' | 'status' | 'due_date' | 'created_at'>[]
    roadblocks: OpenRoadblock[] // open ones only
    assignees?: TaskAssigneeRef[]
    openEntries?: OpenTimeRef[]
    techs?: TechProfileRef[]
  },
  now = new Date(),
): FieldHome {
  const number = new Map(rows.jobs.map((j) => [j.id, j]))
  const count = (list: { job_id: string }[], id: string) => list.filter((r) => r.job_id === id).length
  const open = rows.tasks.filter((t) => t.status !== 'done' && number.has(t.job_id))
  const assignedTaskIds = new Set((rows.assignees ?? []).map((a) => a.task_id))
  const openTasksByUser = new Map<string, number>()
  const openTaskIds = new Set(open.map((t) => t.id))
  for (const a of rows.assignees ?? []) {
    if (openTaskIds.has(a.task_id)) {
      openTasksByUser.set(a.user_id, (openTasksByUser.get(a.user_id) ?? 0) + 1)
    }
  }

  const liveEntryByUser = new Map<string, OpenTimeRef>()
  for (const e of rows.openEntries ?? []) {
    if (e.ended_at === null && !isStale(e, now)) {
      liveEntryByUser.set(e.user_id, e)
    }
  }

  const crew: CrewRow[] = (rows.techs ?? []).map((tech) => {
    const entry = liveEntryByUser.get(tech.id)
    const job = entry ? number.get(entry.job_id) : undefined
    return {
      userId: tech.id,
      name: tech.full_name,
      onSiteAt: entry ? (job ? job.title || jobLabel(job.job_number, job.phase_no) : 'On site') : null,
      since: entry ? phoenixClockFmt.format(new Date(entry.started_at)) : null,
      openTasks: openTasksByUser.get(tech.id) ?? 0,
    }
  })

  return {
    roadblocks: rows.roadblocks
      .filter((r) => number.has(r.job_id))
      .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
      .map((r) => ({
        id: r.id,
        jobId: r.job_id,
        jobNumber: number.get(r.job_id)!.job_number,
        jobPhase: number.get(r.job_id)!.phase_no,
        taskTitle: r.task?.title ?? null,
        reason: r.reason,
        who: r.author_name,
        createdAt: r.created_at,
      })),
    review: open
      .filter((t) => t.status === 'review')
      .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
      .map(({ id, title, status, due_date, created_at, job_id }) => ({
        id,
        title,
        status,
        due_date,
        created_at,
        jobId: job_id,
        jobNumber: number.get(job_id)!.job_number,
        jobPhase: number.get(job_id)!.phase_no,
      })),
    jobs: [...rows.jobs]
      .sort((a, b) => b.job_number - a.job_number || (a.phase_no ?? 0) - (b.phase_no ?? 0))
      .map(({ id, job_number, phase_no, title, customer_name }) => {
        const jobOpen = open.filter((t) => t.job_id === id)
        return {
          id,
          job_number,
          phase_no,
          title,
          customer_name,
          openTasks: jobOpen.length,
          openRoadblocks: count(rows.roadblocks, id),
          review: jobOpen.filter((t) => t.status === 'review').length,
          unassigned: jobOpen.filter((t) => !assignedTaskIds.has(t.id)).length,
        }
      }),
    crew,
  }
}

export function startYourDay(home: FieldHome, crew: CrewRow[]): StartYourDay {
  return {
    problems: home.roadblocks.length,
    review: home.review.length,
    unassigned: home.jobs.reduce((sum, j) => sum + j.unassigned, 0),
    onSite: crew.filter((c) => c.onSiteAt !== null).length,
  }
}

export function sortFieldJobs(jobs: FieldJobCard[]): FieldJobCard[] {
  return [...jobs].sort(
    (a, b) =>
      b.openRoadblocks - a.openRoadblocks ||
      b.review - a.review ||
      b.unassigned - a.unassigned ||
      b.job_number - a.job_number ||
      (a.phase_no ?? 0) - (b.phase_no ?? 0),
  )
}
