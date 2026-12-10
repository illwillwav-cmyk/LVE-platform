'use client'

// Crew-safe: a task's special instruction. The amber box on the task card, and the popup that stops the assignee once
// per Phoenix day per task (design 2026-12-09): OK is locked for 5 seconds; no X, no tap outside, no Esc.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { Button } from '@/components/ui/button'
import { phoenixToday } from '@/lib/az-clock'
import { createClient } from '@/lib/supabase/client'
import {
  addPending, addSeen, fetchInstructionReads, fetchMyInstructionReads, loadPending, myInstructionReadsKey, newlyDue, removePending, type PendingRead, instructionHash, instructionReadsKey, loadSeen, needsInstruction, OK_SECONDS, recordInstructionRead, seenKey,
} from '@/lib/task-instructions'
import type { TaskRow } from '@/lib/tasks'

type GateTask = Pick<TaskRow, 'id' | 'job_id' | 'title' | 'status' | 'special_instruction'>

export function SpecialInstructionBox({ text, className = '' }: { text: string; className?: string }) {
  if (!text.trim()) return null
  return (
    <div role="note" aria-label="Special instruction" className={`rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-amber-950 ${className}`}>
      <p className="flex items-center gap-1.5 font-semibold"><AlertTriangle className="size-4 shrink-0" aria-hidden />Special instruction</p>
      <p className="break-words whitespace-pre-wrap">{text}</p>
    </div>
  )
}

export const okLabel = (left: number) => (left > 0 ? `OK (${left})` : 'OK')

// The popup's content, apart from the dialog shell (so it renders in tests).
export function InstructionBody({ title, text, left, onOk }: { title: string; text: string; left: number; onOk: () => void }) {
  const okRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (left <= 0) okRef.current?.focus() }, [left])
  return (
    <div className="flex flex-col gap-3 text-base">
      <p className="flex items-center gap-2 text-lg font-bold text-amber-950">
        <AlertTriangle className="size-5 shrink-0" aria-hidden />
        <span id="special-instruction-title">Special instruction</span>
      </p>
      <p className="font-semibold break-words">{title}</p>
      <p id="special-instruction-text" className="max-h-[50dvh] overflow-y-auto break-words whitespace-pre-wrap">{text}</p>
      <p className="sr-only" aria-live="polite">{left > 0 ? `OK unlocks in ${OK_SECONDS} seconds` : 'OK is ready'}</p>
      <Button ref={okRef} className="h-12 w-full text-base font-bold" disabled={left > 0} onClick={onOk}>{okLabel(left)}</Button>
    </div>
  )
}

function InstructionModal({ title, text, onOk }: { title: string; text: string; onOk: () => void }) {
  const [left, setLeft] = useState(OK_SECONDS)
  useEffect(() => {
    if (left <= 0) return
    const t = setTimeout(() => setLeft((n) => n - 1), 1000)
    return () => clearTimeout(t)
  }, [left])
  // Always open; every close request (Esc, a tap outside) is ignored: only OK ends it.
  return (
    <DialogPrimitive.Root open onOpenChange={() => {}} disablePointerDismissal>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/40" />
        <DialogPrimitive.Popup role="alertdialog" aria-labelledby="special-instruction-title" aria-describedby="special-instruction-text"
          className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-2xl border-2 border-amber-400 bg-amber-50 p-5 text-amber-950 shadow-xl outline-none">
          <InstructionBody title={title} text={text} left={left} onOk={onOk} />
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

// On a job page: pops every open task of mine with an instruction I haven't read today, one after another, once the
// reads have loaded, and again whenever the tasks reload with a new or changed instruction (the office typed it while
// the job is open). `gate(task, start)` runs `start` at once, or after OK when the box is due; a task not in `tasks`
// (not mine) is never stopped. Off (`enabled` false) when there is no "me" to read it (View as).
// No jobId: a list across jobs (the field Tasks page, Today), with `pop` false: it stops Start only.
export function useInstructionGate({ jobId, tasks, me, enabled, pop = true }: {
  jobId?: string; tasks: GateTask[]; me: string | undefined; enabled: boolean; pop?: boolean
}) {
  const queryClient = useQueryClient()
  // A page left open overnight moves to the new day: checked each minute and on coming back to the app (a sleeping
  // phone's timers stop). The same day sets the same string, so nothing redraws.
  const [today, setToday] = useState(phoenixToday)
  useEffect(() => {
    const check = () => setToday(phoenixToday())
    const t = setInterval(check, 60_000)
    document.addEventListener('visibilitychange', check)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', check) }
  }, [])
  const [seenDay, setSeenDay] = useState(() => ({ day: today, keys: loadSeen(today) }))
  const seen = seenDay.day === today ? seenDay.keys : loadSeen(today)
  const setSeen = (f: (s: Set<string>) => Set<string>) => setSeenDay({ day: today, keys: f(seen) })
  // Starts waiting for an OK (a Start before the reads arrive waits too); the boxes due on their own come after them.
  const [queue, setQueue] = useState<{ taskId: string; then: () => void }[]>([])
  const on = enabled && !!me
  const readsKey = jobId ? instructionReadsKey(jobId) : myInstructionReadsKey
  const reads = useQuery({
    queryKey: readsKey, enabled: on,
    queryFn: () => (jobId ? fetchInstructionReads(createClient(), jobId) : fetchMyInstructionReads(createClient(), me!)),
  })
  // A dead zone with nothing saved (failed, or paused offline): pop anyway (an extra box beats a missed one).
  const offline = reads.isError || reads.fetchStatus === 'paused'
  const known = useMemo(() => reads.data ?? (offline ? [] : undefined), [reads.data, offline])
  // Start before the reads arrive counts as unread too.
  const due = useCallback((t: GateTask) => on && needsInstruction(t, known ?? [], me!, today, seen), [on, known, me, today, seen])
  // Default network mode: offline, the save waits and goes when the phone reconnects, with the time OK was pressed. It
  // is also kept on the phone until sent, and sent again on the next job page opened if the app was closed meanwhile.
  const record = useMutation({
    mutationFn: (row: PendingRead) => recordInstructionRead(createClient(), row),
    onSuccess: (_d, row) => removePending(row),
    // the database refused it (taken off the task, or a week old): it never will go, so drop it
    onError: (e, row) => { if ((e as { code?: string }).code) removePending(row) },
    onSettled: (_d, _e, row) => {
      void queryClient.invalidateQueries({ queryKey: instructionReadsKey(row.job_id) })
      void queryClient.invalidateQueries({ queryKey: myInstructionReadsKey })
    },
  })
  const resent = useRef(false)
  useEffect(() => {
    if (!on || resent.current) return
    resent.current = true
    for (const row of loadPending()) if (row.user_id === me) record.mutate(row)
  }, [on, record, me])

  // A task that left my list while waiting is skipped. Worked out on every render, so an instruction the office adds
  // or changes while the page is open pops as soon as the tasks reload (OK marks it seen: it doesn't come back).
  const waiting = queue.filter((q) => tasks.some((t) => t.id === q.taskId)).map((q) => q.taskId)
  const ids = [...waiting, ...(pop && known && on ? newlyDue(tasks, waiting, due).map((t) => t.id) : [])]
  const task = ids.length ? tasks.find((t) => t.id === ids[0]) : undefined

  const ok = () => {
    if (!task || !me) return
    const hash = instructionHash(task.special_instruction)
    const key = seenKey(me, task.id, hash, today)
    addSeen(key, today)
    setSeen((s) => new Set(s).add(key))
    const row = { task_id: task.id, job_id: task.job_id, user_id: me, instruction_hash: hash, read_at: new Date().toISOString() }
    addPending(row)
    record.mutate(row)
    setQueue((q) => q.filter((x) => x.taskId !== task.id))
    queue.find((q) => q.taskId === task.id)?.then()
  }

  const gate = (t: GateTask, then: () => void) => {
    if (!tasks.some((x) => x.id === t.id) || !due(t)) return then()
    setQueue((q) => q.some((x) => x.taskId === t.id)
      ? q.map((x) => (x.taskId === t.id ? { ...x, then } : x))
      : [...q, { taskId: t.id, then }])
  }

  const modal = task ? <InstructionModal key={`${task.id}:${task.special_instruction}`} title={task.title} text={task.special_instruction} onOk={ok} /> : null
  return { modal, gate }
}
