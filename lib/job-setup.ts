// Crew-safe job setup checklist helpers. Zero money, pricing, or cost imports.
import type { Database } from './database.types'

export type TaskStatus = Database['public']['Enums']['task_status']

export type SetupKey = 'site_address' | 'site_contact' | 'scope' | 'material' | 'visit' | 'tasks' | 'crew' | 'prints'
export const SETUP_KEYS: SetupKey[] = ['site_address', 'site_contact', 'scope', 'material', 'visit', 'tasks', 'crew', 'prints']
export const STARTER_TASK_NAMES = ['general']

export interface SetupInput {
  job: { site_address: string; site_contact: string; scope_of_work: string; setup_hidden: string[] }
  tasks: { title: string; status: TaskStatus; assigneeCount: number }[]
  printCount: number
  unordered: number   // job_flow_counts.unordered_count
  hasVisit: boolean   // a visit (not cancelled) on the schedule
  hasCheckin?: boolean   // someone has checked in: work has started, so First visit is past (Material waits for its orders)
}

export interface SetupLine {
  key: SetupKey
  done: boolean
  hidden: boolean
  label: string
  hint: string
  action: string
}

export function setupLines(i: SetupInput): SetupLine[] {
  const hiddenSet = new Set(i.job.setup_hidden)
  const openTasks = i.tasks.filter((t) => t.status !== 'done')
  const starterCount = openTasks.filter((t) => STARTER_TASK_NAMES.includes(t.title.trim().toLowerCase())).length
  const assignedCount = openTasks.filter((t) => t.assigneeCount > 0).length
  const started = i.hasVisit || !!i.hasCheckin

  return [
    {
      key: 'site_address',
      label: 'Site address',
      done: i.job.site_address.trim().length > 0,
      hidden: hiddenSet.has('site_address'),
      hint: 'Where is the job?',
      action: 'Add address',
    },
    {
      key: 'site_contact',
      label: 'Site contact',
      done: i.job.site_contact.trim().length > 0,
      hidden: hiddenSet.has('site_contact'),
      hint: 'Who does the crew ask for, and their phone?',
      action: 'Add contact',
    },
    {
      key: 'scope',
      label: 'Scope of work',
      done: i.job.scope_of_work.trim().length > 0,
      hidden: hiddenSet.has('scope'),
      hint: 'What the crew reads first. Never put prices here.',
      action: 'Write scope',
    },
    {
      key: 'material',
      label: 'Material',
      done: i.unordered === 0,   // a booked visit is not an order: open until all ordered or marked Not needed
      hidden: hiddenSet.has('material'),
      hint: i.unordered === 1 ? '1 item not ordered.' : `${i.unordered} items not ordered.`,
      action: 'Order material',
    },
    {
      key: 'visit',
      label: 'First visit',
      done: started,
      hidden: hiddenSet.has('visit'),
      hint: 'Nothing is on the schedule yet.',
      action: 'Schedule first visit',
    },
    {
      key: 'tasks',
      label: 'Tasks',
      done: starterCount === 0,
      hidden: hiddenSet.has('tasks'),
      hint: starterCount === 1
        ? '1 starter task is still called "General".'
        : `${starterCount} starter tasks are still called "General".`,
      action: 'Name tasks',
    },
    {
      key: 'crew',
      label: 'Crew',
      done: assignedCount > 0,
      hidden: hiddenSet.has('crew'),
      hint: "No one is assigned yet. Techs can't see this job.",
      action: 'Assign crew',
    },
    {
      key: 'prints',
      label: 'Prints',
      done: i.printCount > 0,
      hidden: hiddenSet.has('prints'),
      hint: 'No prints for the crew yet.',
      action: 'Add prints',
    },
  ]
}

export function setupProgress(i: SetupInput): { ready: number; total: number; complete: boolean } {
  const lines = setupLines(i)
  const ready = lines.filter((l) => l.done || l.hidden).length
  const complete = ready === lines.length || i.job.setup_hidden.includes('all')
  return { ready, total: lines.length, complete }
}
