'use client'

import { useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { MaterialRequestForm } from '@/components/tech/material-request-form'
import { photoCount, PhotoInput, tooBig, usePhotoPost } from '@/components/tech/photo-input'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { reportRoadblock, roadblocksKey, type RoadblockInput } from '@/lib/roadblocks'
import { createClient } from '@/lib/supabase/client'
import type { TaskRow } from '@/lib/tasks'
import { myJobKey, myJobsKey, type MyJob } from '@/lib/tech'

// A problem on site. With `taskId` it is the card's "What's blocking it?" for that task; without, the job's
// "Problem on site", where the tech picks which of their tasks it blocks, if any. While closed only a failed photo's
// Retry shows, so a photo that did not go is never lost with the form.
export function RoadblockForm({ jobId, userId, taskId, tasks = [], open, onClose, onSent }: {
  jobId: string; userId: string; taskId?: string; tasks?: Pick<TaskRow, 'id' | 'title' | 'status'>[]; open: boolean; onClose: () => void
  onSent?: () => void   // only after a save; Cancel calls onClose alone
}) {
  const uid = useId()
  const queryClient = useQueryClient()
  // Made once and replaced only after the roadblock is saved, so Send after a timeout retries the same roadblock.
  const [id, setId] = useState(() => crypto.randomUUID())
  const [reason, setReason] = useState('')
  const [blocks, setBlocks] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const { post, problem, failedPhotos, retryPhotos } = usePhotoPost<RoadblockInput>(jobId, (i) => reportRoadblock(createClient(), userId, i), (i) => {
    void queryClient.invalidateQueries({ queryKey: roadblocksKey })
    void queryClient.invalidateQueries({ queryKey: myJobKey(jobId) })   // the task now reads Blocked
    void queryClient.invalidateQueries({ queryKey: myJobsKey })
    if (i.id !== id) return   // a photo retry of an earlier roadblock: what is being typed now stays
    setId(crypto.randomUUID())
    setReason(''); setBlocks(''); setFiles([])
    onSent?.()
    onClose()
  })

  return (
    <>
      {open && (
        <form onSubmit={(e) => { e.preventDefault()
          post.mutate({ id, jobId, taskId: taskId ?? (blocks || null), reason, materialRequestId: null, photos: files.filter((f) => !tooBig(f)) }) }}>
          {/* Locked while a roadblock is on its way: the save clears the form, so anything added meanwhile would be lost unsent. */}
          <fieldset disabled={post.isPending} className="flex min-w-0 flex-col gap-2">
            <label htmlFor={`${uid}why`} className="font-medium">{taskId ? 'What’s blocking it?' : 'What’s wrong?'}</label>
            <Textarea id={`${uid}why`} value={reason} onChange={(e) => setReason(e.target.value)} aria-describedby={`${uid}hint`} className="md:text-base" />
            <p id={`${uid}hint`} className="text-muted-foreground">Visible to the crew and the office</p>
            {!taskId && (
              <>
                <label htmlFor={`${uid}task`} className="font-medium">Which of my tasks does it block?</label>
                <select id={`${uid}task`} className="h-11 w-full rounded-lg border bg-background px-2" value={blocks} onChange={(e) => setBlocks(e.target.value)}>
                  <option value="">None, just tell the office</option>
                  {tasks.filter((t) => t.status !== 'done').map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
                </select>
              </>
            )}
            <PhotoInput files={files} onChange={setFiles} />
            <div className="flex gap-2">
              <Button type="submit" className="h-11 flex-1 text-base" disabled={post.isPending}>
                {post.isPending ? 'Sending…' : taskId ? 'Block task' : 'Send'}
              </Button>
              <Button type="button" variant="outline" className="h-11 px-4 text-base" onClick={onClose}>Cancel</Button>
            </div>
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
