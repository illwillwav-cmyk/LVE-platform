import { describe, expect, it } from 'vitest'
import { SETUP_KEYS, setupLines, setupProgress, STARTER_TASK_NAMES, type SetupInput } from './job-setup'

const emptyInput = (): SetupInput => ({
  job: { site_address: '', site_contact: '', scope_of_work: '', setup_hidden: [] },
  tasks: [{ title: 'General', status: 'todo', assigneeCount: 0 }],
  printCount: 0,
  unordered: 3,
  hasVisit: false,
})

const fullInput = (): SetupInput => ({
  job: { site_address: '123 Main St', site_contact: 'Sam 555-0100', scope_of_work: 'Install 8 cameras', setup_hidden: [] },
  tasks: [{ title: 'Rough-in', status: 'todo', assigneeCount: 1 }],
  printCount: 2,
  unordered: 0,
  hasVisit: true,
})

describe('job-setup', () => {
  it('lists the eight setup keys in order and reports done vs not done', () => {
    expect(SETUP_KEYS).toEqual(['site_address', 'site_contact', 'scope', 'material', 'visit', 'tasks', 'crew', 'prints'])
    expect(STARTER_TASK_NAMES).toEqual(['general'])

    const none = setupLines(emptyInput())
    expect(none.map((l) => l.key)).toEqual(SETUP_KEYS)
    expect(none.every((l) => !l.done && !l.hidden)).toBe(true)
    expect(setupProgress(emptyInput())).toEqual({ ready: 0, total: 8, complete: false })

    const all = setupLines(fullInput())
    expect(all.every((l) => l.done && !l.hidden)).toBe(true)
    expect(setupProgress(fullInput())).toEqual({ ready: 8, total: 8, complete: true })
  })

  it('ignores a done General task when checking Tasks', () => {
    const input = fullInput()
    input.tasks.push({ title: '  General  ', status: 'done', assigneeCount: 0 })
    const tasksLine = setupLines(input).find((l) => l.key === 'tasks')!
    expect(tasksLine.done).toBe(true)
  })

  it('requires an open (not done) task with an assignee to tick Crew', () => {
    const input = emptyInput()
    input.tasks = [{ title: 'Rough-in', status: 'done', assigneeCount: 2 }]
    const crewLine = setupLines(input).find((l) => l.key === 'crew')!
    expect(crewLine.done).toBe(false)
  })

  it('counts a hidden key as ready', () => {
    const input = emptyInput()
    input.job.setup_hidden = ['prints', 'site_contact']
    const lines = setupLines(input)
    expect(lines.find((l) => l.key === 'prints')!.hidden).toBe(true)
    expect(lines.find((l) => l.key === 'site_contact')!.hidden).toBe(true)
    expect(setupProgress(input)).toEqual({ ready: 2, total: 8, complete: false })
  })

  it('marks setup complete when setup_hidden includes all', () => {
    const input = emptyInput()
    input.job.setup_hidden = ['all']
    expect(setupProgress(input)).toEqual({ ready: 0, total: 8, complete: true })
  })

  it('Material and First visit say why, and turn ready by ordering and scheduling', () => {
    const lines = setupLines(emptyInput())
    expect(lines.find((l) => l.key === 'material')).toMatchObject({ done: false, hint: '3 items not ordered.', action: 'Order material' })
    expect(lines.find((l) => l.key === 'visit')).toMatchObject({ done: false, hint: 'Nothing is on the schedule yet.', action: 'Schedule first visit' })
    const one = { ...emptyInput(), unordered: 1, hasVisit: true }
    expect(setupLines(one).find((l) => l.key === 'material')!.hint).toBe('1 item not ordered.')
    expect(setupLines(one).find((l) => l.key === 'visit')!.done).toBe(true)
  })
})

describe('Material and First visit never trap a job', () => {
  const line = (i: SetupInput, key: string) => setupLines(i).find((l) => l.key === key)!
  it('can be marked Not needed for this job', () => {
    const i = emptyInput()
    i.job.setup_hidden = ['material', 'visit']
    expect(line(i, 'material').hidden).toBe(true)
    expect(line(i, 'visit').hidden).toBe(true)
  })
  it('a visit or a check-in readies First visit, but Material stays open until ordered or Not needed', () => {
    const checkedIn = { ...emptyInput(), hasCheckin: true }
    expect(line(checkedIn, 'material').done).toBe(false)
    expect(line(checkedIn, 'visit').done).toBe(true)
    expect(line({ ...emptyInput(), hasVisit: true }, 'material').done).toBe(false)
    expect(line({ ...emptyInput(), hasVisit: true, unordered: 0 }, 'material').done).toBe(true)
    const before = { ...fullInput(), unordered: 5, hasVisit: false, hasCheckin: true }
    expect(setupProgress(before).complete).toBe(false)
    expect(setupProgress({ ...before, job: { ...before.job, setup_hidden: ['material'] } }).complete).toBe(true)
  })
})
