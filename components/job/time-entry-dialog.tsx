'use client'

// Office only: add, correct or delete a time entry. Reached from the job's Field log (which the tech's screens share a
// file with), so nothing here may import a money module: the jobs list below is read directly, not through lib/jobs.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { jobLabel, profilesQuery } from '@/lib/job-common'
import { fetchAll } from '@/lib/paging'
import { createClient } from '@/lib/supabase/client'
import { addEntry, clock, dayName, deleteEntry, describeChange, entryProblem, fetchEntryChanges, localDay, saveEntry, type EntryEdit, type TimeEntry } from '@/lib/time'

// An entry to change, or a new one (on that job when opened from a job).
export type EntryTarget = { entry?: TimeEntry; jobId?: string }

export const jobTaskTitlesQuery = (jobId: string) => ({
  queryKey: ['time', 'tasks', jobId] as const,
  queryFn: async () => {
    const { data, error } = await createClient().from('tasks').select('id, title').eq('job_id', jobId).order('sort_order').order('id')
    if (error) throw error
    return data
  },
})

const fieldClass = 'h-8 w-full min-w-0 rounded-md border bg-background px-2 text-sm disabled:opacity-60'
const pad = (n: number) => String(n).padStart(2, '0')
// what <input type="datetime-local"> reads and writes: local time to the minute
const localInput = (d: Date) => `${localDay(d.toISOString())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
// The box holds minutes only: a time left as it was keeps its seconds, so an untouched time is not a change.
const typed = (value: string, was?: string | null) => (!value ? null : was && localInput(new Date(was)) === value ? new Date(was) : new Date(value))

export function TimeEntryDialog({ target, onClose }: { target: EntryTarget | null; onClose: () => void }) {
  return (
    <Dialog open={!!target} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{target?.entry ? 'Edit time' : 'Add time'}</DialogTitle>
        </DialogHeader>
        {target && <EntryForm key={target.entry?.id ?? 'new'} target={target} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function EntryForm({ target, onClose }: { target: EntryTarget; onClose: () => void }) {
  const uid = useId()
  const queryClient = useQueryClient()
  const before = target.entry ?? null
  const [userId, setUserId] = useState(before?.user_id ?? '')
  const [jobId, setJobId] = useState(before?.job_id ?? target.jobId ?? '')
  const [inAt, setInAt] = useState(before ? localInput(new Date(before.started_at)) : '')
  const [outAt, setOutAt] = useState(before?.ended_at ? localInput(new Date(before.ended_at)) : '')
  const [taskId, setTaskId] = useState(before?.task_id ?? '')
  const [reason, setReason] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  // Read again at every change (set, below), so "has not happened yet" is judged against the clock, not against when the dialog opened.
  const [now, setNow] = useState(() => new Date())
  // A Save retried unchanged sends the same id (one entry); any change after it gets a new one, so an earlier Save that
  // landed is never mistaken for this one.
  const [newId, setNewId] = useState(() => crypto.randomUUID())

  const { data: profiles } = useQuery(profilesQuery)
  const { data: jobs } = useQuery({
    queryKey: ['time', 'jobs'],
    queryFn: () => { const db = createClient(); return fetchAll((from, to) => db.from('jobs').select('id, job_number, phase_no, title, status').order('job_number', { ascending: false }).range(from, to)) },
  })
  const { data: tasks } = useQuery({ ...jobTaskTitlesQuery(jobId), enabled: !!jobId })
  const history = useQuery({ queryKey: ['time', 'changes', before?.id], queryFn: () => fetchEntryChanges(createClient(), before!.id), enabled: !!before })

  const start = typed(inAt, before?.started_at)
  const edit: EntryEdit | null = userId && jobId && start
    ? { jobId, userId, start, end: typed(outAt, before?.ended_at), taskId: taskId || null, reason } : null
  const problem = edit && entryProblem(edit, before, now)

  const done = () => { void queryClient.invalidateQueries({ queryKey: ['time'] }); onClose() }
  const save = useMutation({ mutationFn: (e: EntryEdit) => (before ? saveEntry(createClient(), before.id, e, before) : addEntry(createClient(), newId, e)), onSuccess: done })
  const remove = useMutation({ mutationFn: () => deleteEntry(createClient(), before!.id), onSuccess: done })
  const busy = save.isPending || remove.isPending
  // a refusal belongs to what was sent: it goes when the fields change
  const set = <V,>(setter: (v: V) => void) => (v: V) => { setter(v); setNow(new Date()); setNewId(crypto.randomUUID()); save.reset(); remove.reset() }
  const failed = (save.error ?? remove.error)?.message
  const max = localInput(now)

  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (edit && !entryProblem(edit, before, new Date())) save.mutate(edit); else setNow(new Date()) }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${uid}tech`} className="text-sm font-medium">Tech</label>
          {/* an entry never moves to another person */}
          <select id={`${uid}tech`} className={fieldClass} required disabled={!!before} value={userId} onChange={(e) => set(setUserId)(e.target.value)}>
            <option value="">{before ? before.user_name : 'Choose…'}</option>
            {profiles?.map((p) => <option key={p.id} value={p.id}>{p.full_name || 'No name'}</option>)}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${uid}job`} className="text-sm font-medium">Job</label>
          <select id={`${uid}job`} className={fieldClass} required value={jobId} onChange={(e) => { set(setJobId)(e.target.value); setTaskId('') }}>
            <option value="">Choose…</option>
            {/* cancelled jobs take no new time; an entry already on one keeps it */}
            {jobs?.filter((j) => j.status !== 'cancelled' || j.id === before?.job_id)
              .map((j) => <option key={j.id} value={j.id}>{jobLabel(j.job_number, j.phase_no)} {j.title}</option>)}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${uid}in`} className="text-sm font-medium">In</label>
          <input id={`${uid}in`} type="datetime-local" className={fieldClass} required max={max} value={inAt} onChange={(e) => set(setInAt)(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${uid}out`} className="text-sm font-medium">Out</label>
          <input id={`${uid}out`} type="datetime-local" className={fieldClass} max={max} value={outAt} onChange={(e) => set(setOutAt)(e.target.value)} aria-describedby={`${uid}out-hint`} />
          <p id={`${uid}out-hint`} className="text-xs text-muted-foreground">Empty = still on site</p>
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${uid}task`} className="text-sm font-medium">Task</label>
        <select id={`${uid}task`} className={fieldClass} value={taskId} onChange={(e) => set(setTaskId)(e.target.value)}>
          <option value="">No task</option>
          {tasks?.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
        </select>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${uid}reason`} className="text-sm font-medium">Reason</label>
        <Textarea id={`${uid}reason`} value={reason} onChange={(e) => set(setReason)(e.target.value)} aria-describedby={`${uid}reason-hint`} />
        <p id={`${uid}reason-hint`} className="text-xs text-muted-foreground">Visible to the crew. The tech sees this on the entry.</p>
      </div>
      {problem && <p role="alert" className="text-destructive">{problem}</p>}
      {failed && <p role="alert" className="break-words text-destructive">Not saved. {failed}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={busy || !edit || !!problem}>{save.isPending ? 'Saving…' : 'Save'}</Button>
        {before && (confirmDelete ? (
          <>
            <span>Delete this time entry? It stays in the history.</span>
            <Button type="button" variant="destructive" size="sm" disabled={busy} onClick={() => remove.mutate()}>Delete the entry</Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setConfirmDelete(false)}>Keep it</Button>
          </>
        ) : (
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setConfirmDelete(true)}>Delete</Button>
        ))}
      </div>
      {before && (
        <section className="flex flex-col gap-1 border-t pt-2">
          <h3 className="font-medium">History</h3>
          {history.isError ? <p className="text-muted-foreground">Could not load the history.</p>
            : !history.data ? <p className="text-muted-foreground">Loading…</p>
            : history.data.length === 0 ? <p className="text-muted-foreground">The office has not changed this entry.</p> : (
              <ul className="flex flex-col gap-1">
                {history.data.map((c) => (
                  <li key={c.id} className="break-words">
                    {describeChange(c)} <span className="text-muted-foreground">· {dayName(c.created_at)} {clock(c.created_at)}</span>
                  </li>
                ))}
              </ul>
            )}
        </section>
      )}
    </form>
  )
}
