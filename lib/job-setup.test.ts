import { describe, expect, it } from 'vitest'
import { SETUP_KEYS, setupLines, setupProgress, STARTER_TASK_NAMES, type SetupInput } from './job-setup'

const emptyInput = (): SetupInput => ({
  job: { site_address: '', site_contact: '', scope_of_work: '', setup_hidden: [] },
  tasks: [{ title: 'General', status: 'todo', assigneeCount: 0 }],
  printCount: 0,
})

const fullInput = (): SetupInput => ({
  job: { site_address: '123 Main St', site_contact: 'Sam 555-0100', scope_of_work: 'Install 8 cameras', setup_hidden: [] },
  tasks: [{ title: 'Rough-in', status: 'todo', assigneeCount: 1 }],
  printCount: 2,
})

describe('job-setup', () => {
  it('lists the six setup keys in order and reports done vs not done', () => {
    expect(SETUP_KEYS).toEqual(['site_address', 'site_contact', 'scope', 'tasks', 'crew', 'prints'])
    expect(STARTER_TASK_NAMES).toEqual(['general'])

    const none = setupLines(emptyInput())
    expect(none.map((l) => l.key)).toEqual(SETUP_KEYS)
    expect(none.every((l) => !l.done && !l.hidden)).toBe(true)
    expect(setupProgress(emptyInput())).toEqual({ ready: 0, total: 6, complete: false })

    const all = setupLines(fullInput())
    expect(all.every((l) => l.done && !l.hidden)).toBe(true)
    expect(setupProgress(fullInput())).toEqual({ ready: 6, total: 6, complete: true })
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
    expect(setupProgress(input)).toEqual({ ready: 2, total: 6, complete: false })
  })

  it('marks setup complete when setup_hidden includes all', () => {
    const input = emptyInput()
    input.job.setup_hidden = ['all']
    expect(setupProgress(input)).toEqual({ ready: 0, total: 6, complete: true })
  })
})
