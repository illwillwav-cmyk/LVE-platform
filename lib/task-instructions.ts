// Crew-safe: special-instruction popups on tasks (design 2026-12-09). The box pops for an assignee once per Phoenix day
// per task, and again when the office changes the text; each OK is a task_instruction_reads row. Never imports money.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { phoenixDay, PHOENIX } from '@/lib/az-clock'
import type { Task, TaskEdit, TaskRow, TaskStatus } from '@/lib/tasks'

export type InstructionRead = Pick<Database['public']['Tables']['task_instruction_reads']['Row'], 'task_id' | 'user_id' | 'read_at' | 'instruction_hash'>

export const OK_SECONDS = 5

// cyrb53: a 53-bit hash, synchronous and the same on every phone and PC, as hex (≤ 14 characters). It only tells one
// text from another; nothing secret rides on it.
export function instructionHash(text: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16)
}

export const hasInstruction = (t: Pick<TaskRow, 'special_instruction'>) => (t.special_instruction ?? '').trim() !== ''

export const seenKey = (me: string, taskId: string, hash: string, day: string) => `${me}|${taskId}|${hash}|${day}`

// Whether the box must pop for me on this task today: an open task with an instruction that I have not read, in this
// text, on this Phoenix day (on the server, or here with the read still waiting to upload).
export function needsInstruction(
  task: Pick<TaskRow, 'id' | 'status' | 'special_instruction'>, reads: InstructionRead[], me: string, today: string, seen: Set<string>,
): boolean {
  if (task.status === 'done' || !hasInstruction(task)) return false
  const hash = instructionHash(task.special_instruction)
  if (seen.has(seenKey(me, task.id, hash, today))) return false
  return !reads.some((r) => r.task_id === task.id && r.user_id === me && r.instruction_hash === hash && phoenixDay(new Date(r.read_at)) === today)
}

// A status change that starts the task: Start, or any move out of To do / Scheduled (straight to Finished too), but
// not between those two (planning, not starting).
const NOT_STARTED: TaskStatus[] = ['todo', 'scheduled']
export const startsTask = (from: TaskStatus, to: TaskStatus) =>
  from !== to && (to === 'in_progress' || (NOT_STARTED.includes(from) && !NOT_STARTED.includes(to)))

// In the shared task list, board and dialog: the task of mine an edit starts (the popup must clear it first). Someone
// not on the task (the office, a lead) is never stopped.
export function gatedTask(e: TaskEdit, tasks: Task[], me: string): Task | undefined {
  if (e.type !== 'task.update' || !e.patch.status) return undefined
  const t = tasks.find((x) => x.id === e.id)
  return t && t.assigneeIds.includes(me) && startsTask(t.status, e.patch.status) ? t : undefined
}

// The tasks to pop now that aren't already waiting: on opening the job, and whenever the office adds or changes an
// instruction while it is open (the tasks reload).
export const newlyDue = <T extends { id: string }>(tasks: T[], queued: string[], due: (t: T) => boolean) =>
  tasks.filter((t) => due(t) && !queued.includes(t.id))

// ---- This phone's OKs, so a read queued offline doesn't pop again on reload. Only today's are kept.
const SEEN = 'lve-instruction-seen'
const store = (): Storage | null => (typeof globalThis.localStorage === 'undefined' ? null : globalThis.localStorage)

export function loadSeen(today: string): Set<string> {
  try {
    const list: unknown = JSON.parse(store()?.getItem(SEEN) ?? '[]')
    return new Set(Array.isArray(list) ? list.filter((k): k is string => typeof k === 'string' && k.endsWith(`|${today}`)) : [])
  } catch {
    return new Set()
  }
}

export function addSeen(key: string, today: string): void {
  try {
    store()?.setItem(SEEN, JSON.stringify([...loadSeen(today), key]))
  } catch { /* storage full or off: the server's read still counts once it uploads */ }
}

// ---- OKs not yet on the server, kept on the phone so a read given offline still uploads after the app is closed.
// user_id rides along: another person signing in on this phone can never send it as theirs (RLS refuses, it is dropped)
export type PendingRead = { task_id: string; job_id: string; user_id: string; instruction_hash: string; read_at: string }
const PENDING = 'lve-instruction-pending'
export function loadPending(): PendingRead[] {
  try {
    const list: unknown = JSON.parse(store()?.getItem(PENDING) ?? '[]')
    return Array.isArray(list) ? list.filter((r): r is PendingRead => !!r && typeof r === 'object' && typeof r.task_id === 'string' && typeof r.read_at === 'string') : []
  } catch {
    return []
  }
}
const samePending = (a: PendingRead, b: PendingRead) => a.task_id === b.task_id && a.read_at === b.read_at
export function addPending(row: PendingRead): void {
  try { store()?.setItem(PENDING, JSON.stringify([...loadPending().filter((r) => !samePending(r, row)), row])) } catch { /* storage off */ }
}
export function removePending(row: PendingRead): void {
  try { store()?.setItem(PENDING, JSON.stringify(loadPending().filter((r) => !samePending(r, row)))) } catch { /* storage off */ }
}

// ---- Reads on the server. RLS: mine only for a tech; every read for the office and the job's leads.
export const instructionReadsKey = (jobId: string) => ['my-job', jobId, 'instruction-reads'] as const

export async function fetchInstructionReads(db: SupabaseClient<Database>, jobId: string): Promise<InstructionRead[]> {
  const { data, error } = await db.from('task_instruction_reads').select('task_id, user_id, read_at, instruction_hash')
    .eq('job_id', jobId).order('read_at', { ascending: false }).limit(1000)
  if (error) throw error
  return data
}

// My reads of the last two days on every job (a cross-job list: the field Tasks page, Today): enough for "read today".
export const myInstructionReadsKey = ['my', 'instruction-reads'] as const
export async function fetchMyInstructionReads(db: SupabaseClient<Database>, me: string): Promise<InstructionRead[]> {
  const { data, error } = await db.from('task_instruction_reads').select('task_id, user_id, read_at, instruction_hash')
    .eq('user_id', me).gte('read_at', new Date(Date.now() - 2 * 86_400_000).toISOString()).order('read_at', { ascending: false }).limit(1000)
  if (error) throw error
  return data
}

export async function recordInstructionRead(db: SupabaseClient<Database>, row: PendingRead): Promise<void> {
  const { error } = await db.from('task_instruction_reads').insert(row)
  if (error) throw error
}

// ---- "Read by Sam · Dec 9, 8:02am": the latest read per person, newest first; `current` = of the text as it is now.
export type ReadBy = { name: string; at: string; current: boolean }

export function latestReadsByPerson(reads: InstructionRead[], names: Map<string, string>, hash: string): ReadBy[] {
  const latest = new Map<string, InstructionRead>()
  for (const r of reads) if (!latest.has(r.user_id) || latest.get(r.user_id)!.read_at < r.read_at) latest.set(r.user_id, r)
  return [...latest.values()].sort((a, b) => b.read_at.localeCompare(a.read_at))
    .map((r) => ({ name: names.get(r.user_id)?.trim() || 'Someone', at: r.read_at, current: r.instruction_hash === hash }))
}

const dayFmt = new Intl.DateTimeFormat('en-US', { timeZone: PHOENIX, month: 'short', day: 'numeric' })
const timeFmt = new Intl.DateTimeFormat('en-US', { timeZone: PHOENIX, hour: 'numeric', minute: '2-digit' })
export const readByLine = (r: ReadBy) => {
  const d = new Date(r.at)
  return `Read by ${r.name.split(/\s+/)[0]} · ${dayFmt.format(d)}, ${timeFmt.format(d).replace(/\s/g, '').toLowerCase()}${r.current ? '' : ' · earlier text'}`
}
