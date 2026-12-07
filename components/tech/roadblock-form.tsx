'use client'

import { useMutationState, useQueryClient } from '@tanstack/react-query'
import { Send } from 'lucide-react'
import { useId, useState } from 'react'
import { MaterialRequestForm } from '@/components/tech/material-request-form'
import { photoCount, PhotoInput, tooBig, usePhotoPost } from '@/components/tech/photo-input'
import { applyPreset, ProblemPresets } from '@/components/tech/problem-presets'
import { Button } from '@/components/ui/button'
import { MonoId } from '@/components/ui/status-chip'
import { Textarea } from '@/components/ui/textarea'
import { reportRoadblock, roadblocksKey, type RoadblockInput } from '@/lib/roadblocks'
import { createClient } from '@/lib/supabase/client'
import type { TaskRow } from '@/lib/tasks'
import { myJobKey, myJobsKey, type MyJob } from '@/lib/tech'

// A problem's save, by job: the sheet's footer Send reads it (sending, or waiting for signal).
const problemKey = (jobId: string) => ['report-problem', jobId] as const

// A problem on site. With `taskId` it is the card's "What's blocking it?" for that task; without, the job's
// "Problem on site", where the tech picks which of their tasks it blocks, if any. While closed only a failed photo's
// Retry shows, so a photo that did not go is never lost with the form. `formId`: the Report a problem sheet, whose
// footer holds Send (<ProblemSend>); the form then shows its job tag and numbered steps and no buttons of its own.
export function RoadblockForm({ jobId, userId, taskId, tasks = [], open, onClose, onSent, formId, jobTag }: {
  jobId: string; userId: string; taskId?: string; tasks?: Pick<TaskRow, 'id' | 'title' | 'status'>[]; open: boolean; onClose: () => void
  onSent?: () => void   // only after a save; Cancel calls onClose alone
  formId?: string; jobTag?: string
}) {
  const uid = useId()
  const queryClient = useQueryClient()
  // Made once and replaced only after the roadblock is saved, so Send after a timeout retries the same roadblock.
  const [id, setId] = useState(() => crypto.randomUUID())
  const [reason, setReason] = useState('')
  const [kind, setKind] = useState<string | null>(null)
  const [blocks, setBlocks] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const { post, problem, failedPhotos, retryPhotos } = usePhotoPost<RoadblockInput>(jobId, (i) => reportRoadblock(createClient(), userId, i), (i) => {
    void queryClient.invalidateQueries({ queryKey: roadblocksKey })
    void queryClient.invalidateQueries({ queryKey: myJobKey(jobId) })   // the task now reads Blocked
    void queryClient.invalidateQueries({ queryKey: myJobsKey })
    if (i.id !== id) return   // a photo retry of an earlier roadblock: what is being typed now stays
    setId(crypto.randomUUID())
    setReason(''); setKind(null); setBlocks(''); setFiles([])
    onSent?.()
    onClose()
  }, undefined, formId ? problemKey(jobId) : undefined)
  const openTasks = tasks.filter((t) => t.status !== 'done')
  const sheet = !!formId
  const step = (n: number) => sheet ? <span aria-hidden className="mr-2 inline-grid size-6 place-items-center rounded-full bg-navy text-sm font-bold text-white">{n}</span> : null

  return (
    <>
      {open && (
        <form id={formId} onSubmit={(e) => { e.preventDefault()
          post.mutate({ id, jobId, taskId: taskId ?? (blocks || null), reason, materialRequestId: null, photos: files.filter((f) => !tooBig(f)) }) }}>
          {/* Locked while a roadblock is on its way: the save clears the form, so anything added meanwhile would be lost unsent. */}
          <fieldset disabled={post.isPending} className="flex min-w-0 flex-col gap-2.5">
            {sheet && jobTag && <MonoId className="h-7 self-start px-2.5 text-base">{jobTag}</MonoId>}
            {sheet && (
              <div aria-hidden className="grid grid-cols-3 gap-1.5 text-base font-semibold text-ink-muted">
                {[['What', !!reason.trim()], ['Photo', files.length > 0], ['Blocks?', !!blocks]].map(([w, ok]) => (
                  <div key={String(w)} className={`flex flex-col gap-1 ${ok ? 'text-ink' : ''}`}>
                    <i className={`h-1 rounded-sm ${ok ? 'bg-navy' : 'bg-line2'}`} />{w}
                  </div>
                ))}
              </div>
            )}
            <label htmlFor={`${uid}why`} className="flex items-center font-semibold">{step(1)}{taskId ? 'What’s blocking it?' : 'What’s wrong?'}</label>
            <ProblemPresets value={kind} onChange={(k) => { setKind(k); setReason((r) => applyPreset(r, k)) }} />
            <Textarea id={`${uid}why`} rows={2} placeholder="Add detail (optional)" value={reason} onChange={(e) => setReason(e.target.value)}
              aria-describedby={`${uid}hint`} className="text-base md:text-base" />
            <p id={`${uid}hint`} className="text-ink-muted">Visible to the crew and the office</p>
            {sheet && <p className="mt-1 flex items-center font-semibold">{step(2)}Photo</p>}
            <PhotoInput files={files} onChange={setFiles} />
            {!taskId && openTasks.length > 0 && (
              <>
                <label htmlFor={`${uid}task`} className="mt-1 flex items-center font-semibold">{step(3)}Which of my tasks does it block?</label>
                <select id={`${uid}task`} className="h-[52px] w-full rounded-xl border bg-background px-3 text-base" value={blocks} onChange={(e) => setBlocks(e.target.value)}>
                  <option value="">No, I can work around it</option>
                  {openTasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
                </select>
              </>
            )}
            {sheet ? <p className="text-ink-muted">Your supervisor and the office see it right away.</p> : (
              <div className="flex gap-2">
                <Button type="submit" className="h-11 flex-1 text-base" disabled={post.isPending}>
                  {post.isPending ? 'Sending…' : taskId ? 'Block task' : 'Send'}
                </Button>
                <Button type="button" variant="outline" className="h-11 px-4 text-base" onClick={onClose}>Cancel</Button>
              </div>
            )}
            {problem && <p role="alert" className="break-words text-destructive">{problem}</p>}
          </fieldset>
        </form>
      )}
      {failedPhotos > 0 && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
          <span>Roadblock sent. {photoCount(failedPhotos)} didn’t upload.</span>
          <Button type="button" variant="outline" className="h-11 px-4 text-base" disabled={post.isPending} onClick={retryPhotos}>Retry photos</Button>
        </p>
      )}
    </>
  )
}

// The Report a problem sheet's footer Send: submits the form by id (the footer sits outside it). Offline the save waits,
// paused, and this says so.
export function ProblemSend({ formId, jobId }: { formId: string; jobId: string }) {
  const pending = useMutationState({ filters: { mutationKey: problemKey(jobId), status: 'pending' }, select: (m) => m.state.isPaused })
  const busy = pending.length > 0
  return (
    <Button type="submit" form={formId} disabled={busy}
      className="h-[54px] w-full gap-2 rounded-xl bg-brand-red text-base font-semibold text-white hover:bg-brand-red/90">
      <Send className="size-5" aria-hidden />
      {!busy ? 'Send' : pending.some(Boolean) ? 'Waiting for signal…' : 'Sending…'}
    </Button>
  )
}

// The job's one "Report a roadblock" button: Material needed (the request, which can block one of my tasks) or
// Problem on site. Both forms stay mounted while closed, so a "Requested." or a failed photo's Retry stays on screen.
export function ReportRoadblock({ jobId, userId, tasks, materials }: {
  jobId: string; userId: string; tasks: Pick<TaskRow, 'id' | 'title' | 'status'>[]; materials: MyJob['materials']
}) {
  const [mode, setMode] = useState<'closed' | 'choose' | 'material' | 'problem'>('closed')
  const close = () => setMode('closed')
  return (
    <>
      {mode === 'closed' && <Button className="h-11 w-full text-base" onClick={() => setMode('choose')}>Report a roadblock</Button>}
      {mode === 'choose' && (
        <div className="flex flex-wrap gap-2">
          <Button className="h-11 flex-1 px-3 text-base" onClick={() => setMode('material')}>Material needed</Button>
          <Button className="h-11 flex-1 px-3 text-base" onClick={() => setMode('problem')}>Problem on site</Button>
          <Button variant="outline" className="h-11 px-4 text-base" onClick={close}>Cancel</Button>
        </div>
      )}
      <MaterialRequestForm jobId={jobId} userId={userId} materials={materials} tasks={tasks} open={mode === 'material'} onClose={close} />
      <RoadblockForm jobId={jobId} userId={userId} tasks={tasks} open={mode === 'problem'} onClose={close} />
    </>
  )
}
