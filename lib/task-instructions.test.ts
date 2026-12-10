import { beforeEach, describe, expect, it } from 'vitest'
import { phoenixTime } from '@/lib/az-clock'
import { addPending, addSeen, gatedTask, loadPending, newlyDue, removePending, instructionHash, latestReadsByPerson, loadSeen, needsInstruction, readByLine, seenKey, startsTask, type InstructionRead } from '@/lib/task-instructions'
import type { Task } from '@/lib/tasks'

const text = 'Demo the OpenEye server:\nback up the config first'
const hash = instructionHash(text)
const task = { id: 'k', status: 'in_progress' as const, special_instruction: text }
const today = '2026-12-09'
const read = (over: Partial<InstructionRead> = {}): InstructionRead =>
  ({ task_id: 'k', user_id: 'me', read_at: phoenixTime(today, 8, 2).toISOString(), instruction_hash: hash, ...over })

describe('instructionHash', () => {
  it('is short lowercase hex, the same every time, and changes with the text', () => {
    expect(hash).toMatch(/^[0-9a-f]{1,16}$/)
    expect(instructionHash(text)).toBe(hash)
    expect(instructionHash(`${text}.`)).not.toBe(hash)
  })
})

describe('needsInstruction (once per Phoenix day per person per task)', () => {
  const none = new Set<string>()
  it('pops when I have not read it', () => expect(needsInstruction(task, [], 'me', today, none)).toBe(true))
  it('not for a task with no instruction (blank counts as none)', () =>
    expect(needsInstruction({ ...task, special_instruction: '  \n ' }, [], 'me', today, none)).toBe(false))
  it('not for a done task', () => expect(needsInstruction({ ...task, status: 'done' }, [], 'me', today, none)).toBe(false))
  it('not once I read this text today', () => expect(needsInstruction(task, [read()], 'me', today, none)).toBe(false))
  it('again when the office changed the text', () =>
    expect(needsInstruction(task, [read({ instruction_hash: instructionHash('old text') })], 'me', today, none)).toBe(true))
  it('again on another day', () =>
    expect(needsInstruction(task, [read({ read_at: phoenixTime('2026-12-08', 9).toISOString() })], 'me', today, none)).toBe(true))
  it('a read at 11:59 pm Phoenix is yesterday, even though it is the next day in UTC', () =>
    expect(needsInstruction(task, [read({ read_at: phoenixTime('2026-12-08', 23, 59).toISOString() })], 'me', today, none)).toBe(true))
  it('someone else reading it does not count for me', () => expect(needsInstruction(task, [read({ user_id: 'you' })], 'me', today, none)).toBe(true))
  it('another task\'s read does not count', () => expect(needsInstruction(task, [read({ task_id: 'other' })], 'me', today, none)).toBe(true))
  it('not when OK was pressed here today and the read is still waiting to upload', () =>
    expect(needsInstruction(task, [], 'me', today, new Set([seenKey('me', 'k', hash, today)]))).toBe(false))
})

describe('seen on this phone', () => {
  // the tests run in node: a Map stands in for the phone's localStorage
  beforeEach(() => {
    const store = new Map<string, string>()
    ;(globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k),
    }
  })
  it('keeps today\'s keys and drops older days', () => {
    addSeen(seenKey('me', 'a', hash, '2026-12-08'), today)
    addSeen(seenKey('me', 'k', hash, today), today)
    expect([...loadSeen(today)]).toEqual([seenKey('me', 'k', hash, today)])
  })
  it('keeps OKs waiting to upload until they are sent', () => {
    const row = { task_id: 'k', job_id: 'j', user_id: 'me', instruction_hash: hash, read_at: '2026-12-09T15:02:00.000Z' }
    addPending(row)
    addPending(row)
    expect(loadPending()).toEqual([row])
    removePending(row)
    expect(loadPending()).toEqual([])
  })
  it('survives a broken store', () => {
    localStorage.setItem('lve-instruction-seen', '{oops')
    expect(loadSeen(today).size).toBe(0)
  })
})

describe('Read by', () => {
  const names = new Map([['me', 'Sam Hall'], ['you', 'Ana Ruiz']])
  it('the latest read per person, newest first, marking reads of an older text', () => {
    const rows = latestReadsByPerson([
      read(),
      read({ read_at: phoenixTime(today, 9, 30).toISOString() }),
      read({ user_id: 'you', read_at: phoenixTime(today, 7).toISOString(), instruction_hash: 'abc' }),
    ], names, hash)
    expect(rows.map((r) => [r.name, r.current])).toEqual([['Sam Hall', true], ['Ana Ruiz', false]])
    expect(readByLine(rows[0])).toBe('Read by Sam · Dec 9, 9:30am')
    expect(readByLine(rows[1])).toBe('Read by Ana · Dec 9, 7:00am · earlier text')
  })
  it('a person the reader cannot name is "Someone"', () =>
    expect(latestReadsByPerson([read({ user_id: 'x' })], names, hash)[0].name).toBe('Someone'))
})

describe('startsTask (a status change the popup must clear first)', () => {
  it('Start, and any move out of To do or Scheduled', () => {
    expect(startsTask('todo', 'in_progress')).toBe(true)
    expect(startsTask('todo', 'review')).toBe(true)      // Due today's tick: straight to Finished
    expect(startsTask('todo', 'blocked')).toBe(true)
    expect(startsTask('scheduled', 'done')).toBe(true)
    expect(startsTask('blocked', 'in_progress')).toBe(true)   // back to work
  })
  it('not a move that is not a start', () => {
    expect(startsTask('todo', 'todo')).toBe(false)
    expect(startsTask('todo', 'scheduled')).toBe(false)   // planning it, not starting it
    expect(startsTask('scheduled', 'todo')).toBe(false)
    expect(startsTask('in_progress', 'review')).toBe(false)
    expect(startsTask('in_progress', 'blocked')).toBe(false)
    expect(startsTask('review', 'done')).toBe(false)     // a lead closing a reviewed task
  })
})

describe('gatedTask (the shared task list, board and dialog)', () => {
  const t = (over: Partial<Task> = {}) => ({ id: 'k', status: 'todo', assigneeIds: ['me'], special_instruction: text, ...over }) as Task
  const status = (s: Task['status']) => ({ type: 'task.update' as const, id: 'k', patch: { status: s } })
  it('gates my task moving out of To do (status menu, board drop, dialog)', () => {
    expect(gatedTask(status('in_progress'), [t()], 'me')?.id).toBe('k')
    expect(gatedTask({ type: 'task.update', id: 'k', patch: { status: 'done', sort_order: 3 } }, [t()], 'me')?.id).toBe('k')
  })
  it('not someone else’s task: the office (or a lead) moving a task it is not on', () =>
    expect(gatedTask(status('in_progress'), [t({ assigneeIds: ['you'] })], 'me')).toBeUndefined())
  it('not an edit that is not a start', () => {
    expect(gatedTask(status('blocked'), [t({ status: 'in_progress' })], 'me')).toBeUndefined()
    expect(gatedTask({ type: 'task.update', id: 'k', patch: { title: 'x' } }, [t()], 'me')).toBeUndefined()
    expect(gatedTask({ type: 'task.assign', id: 'k', userId: 'me' }, [t()], 'me')).toBeUndefined()
  })
})

describe('newlyDue (an instruction added while the job is open)', () => {
  const k = { id: 'k', status: 'todo' as const, special_instruction: '' }
  const due = (x: typeof k) => needsInstruction(x, [], 'me', today, new Set())
  it('queues a task once the office gives it an instruction, and only once', () => {
    expect(newlyDue([k], [], due)).toEqual([])
    const changed = { ...k, special_instruction: 'Call the GC first' }
    expect(newlyDue([changed], [], due)).toEqual([changed])
    expect(newlyDue([changed], ['k'], due)).toEqual([])
  })
})
