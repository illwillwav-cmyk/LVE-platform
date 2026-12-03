'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useState } from 'react'
import { PhotoInput, tooBig, usePhotoPost } from '@/components/tech/photo-input'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { fieldDraftKey, loadFieldDraft, saveFieldDraft } from '@/lib/field-draft'
import { fromMaterial, myRequestsKey, requestsKey, retryRequestPhotos, submitRequest, type RequestInput } from '@/lib/material-requests'
import { materialReason, reportRoadblock, roadblocksKey, type RoadblockInput } from '@/lib/roadblocks'
import { createClient } from '@/lib/supabase/client'
import type { TaskRow } from '@/lib/tasks'
import { localToday, myJobKey, myJobsKey, type MyJob } from '@/lib/tech'

// Asking the office for material: a description and a quantity, never a price. With `tasks` the tech can say it
// blocks one of them: once the request is saved, a material roadblock marks that task Blocked. Opened by its own
// button, or, with `open` and `onClose`, by the page (the tech's Report a roadblock).
export function MaterialRequestForm({ jobId, userId, materials, tasks, open: shown, onClose, onSent }: {
  jobId: string; userId: string; materials: MyJob['materials']; tasks?: Pick<TaskRow, 'id' | 'title' | 'status'>[]; open?: boolean; onClose?: () => void
  onSent?: () => void   // only after a save; Cancel calls onClose alone
}) {
  const uid = useId()
  const queryClient = useQueryClient()
  const [ownOpen, setOwnOpen] = useState(false)
  const open = shown ?? ownOpen
  const setOpen = (o: boolean) => (o || !onClose ? setOwnOpen(o) : onClose())
  // Made once and replaced only after the request is saved, so Send after a timeout retries the same request.
  const [id, setId] = useState(() => crypto.randomUUID())
  // What was typed survives the sheet being closed or the app dropped; sending clears it (lib/field-draft.ts).
  const draftKey = fieldDraftKey('request', userId, jobId)
  const [draft] = useState(() => loadFieldDraft(draftKey))
  const [blocks, setBlocks] = useState(draft.blocks ?? '')
  // The second save: the task's roadblock. Retry resends the same roadblock id.
  const block = useMutation({
    mutationFn: async (i: RoadblockInput) => {
      const r = await reportRoadblock(createClient(), userId, i)
      if (!r.ok) throw new Error(r.message)
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: roadblocksKey })
      void queryClient.invalidateQueries({ queryKey: myJobKey(jobId) })
      void queryClient.invalidateQueries({ queryKey: myJobsKey })
    },
  })
  const [jobMaterialId, setJobMaterialId] = useState<string | null>(draft.jobMaterialId ?? null)
  const [description, setDescription] = useState(draft.description ?? '')
  const [unit, setUnit] = useState(draft.unit ?? '')
  const [quantity, setQuantity] = useState(draft.quantity ?? '')
  const [neededBy, setNeededBy] = useState(draft.neededBy ?? '')
  const [note, setNote] = useState(draft.note ?? '')
  useEffect(() => saveFieldDraft(draftKey, { jobMaterialId, description, unit, quantity, neededBy, note, blocks }),
    [draftKey, jobMaterialId, description, unit, quantity, neededBy, note, blocks])
  const [files, setFiles] = useState<File[]>([])
  const { post, saved, problem, failedPhotos, retryPhotos } = usePhotoPost<RequestInput & { blocks: string | null }>(jobId, (i) => submitRequest(createClient(), userId, i), (i) => {
    void queryClient.invalidateQueries({ queryKey: myRequestsKey(jobId) })
    void queryClient.invalidateQueries({ queryKey: requestsKey })   // the field app's list of the job's requests
    if (i.id !== id) return   // a photo retry of an earlier request: what is being typed now stays
    if (i.blocks) block.mutate({ id: crypto.randomUUID(), jobId, taskId: i.blocks, reason: materialReason({ quantity: i.quantity, unit: i.unit.trim(), description: i.description.trim() }), materialRequestId: i.id, photos: [] })
    onSent?.()
    setOpen(false)
    setId(crypto.randomUUID())
    setJobMaterialId(null); setDescription(''); setUnit(''); setQuantity(''); setNeededBy(''); setNote(''); setFiles([]); setBlocks('')
  }, (i) => retryRequestPhotos(createClient(), userId, i))
  const pick = (materialId: string) => {
    const row = materials.find((m) => m.id === materialId)
    const filled = row ? fromMaterial(row) : { jobMaterialId: null, description: '', unit: '' }
    setJobMaterialId(filled.jobMaterialId); setDescription(filled.description); setUnit(filled.unit)
  }

  return (
    <>
      {open ? (
        <form onSubmit={(e) => { e.preventDefault()
          post.mutate({ id, jobId, jobMaterialId, description, unit, quantity: Number(quantity), neededBy: neededBy || null, note, photos: files.filter((f) => !tooBig(f)),
            blocks: blocks || null }) }}>
          {/* Locked while a request is on its way: the save clears the form, so anything added meanwhile would be lost unsent. */}
          <fieldset disabled={post.isPending} className="flex min-w-0 flex-col gap-2">
            {materials.length > 0 && (
              <>
                <label htmlFor={`${uid}row`} className="font-medium">From the material list</label>
                <select id={`${uid}row`} className="h-11 w-full rounded-lg border bg-background px-2" value={jobMaterialId ?? ''} onChange={(e) => pick(e.target.value)}>
                  <option value="">Something else</option>
                  {materials.map((m) => <option key={m.id} value={m.id}>{m.description}{m.part_number && ` (${m.part_number})`}</option>)}
                </select>
              </>
            )}
            <label htmlFor={`${uid}what`} className="font-medium">What do you need?</label>
            <Input id={`${uid}what`} value={description} onChange={(e) => setDescription(e.target.value)} className="h-11 md:text-base" />
            <div className="grid grid-cols-2 gap-2">
              <label htmlFor={`${uid}qty`} className="font-medium">How many</label>
              <label htmlFor={`${uid}unit`} className="font-medium">Unit</label>
              <Input id={`${uid}qty`} type="number" inputMode="decimal" min="0" step="any" value={quantity} onChange={(e) => setQuantity(e.target.value)} className="h-11 md:text-base" />
              <Input id={`${uid}unit`} value={unit} onChange={(e) => setUnit(e.target.value)} className="h-11 md:text-base" />
            </div>
            <label htmlFor={`${uid}by`} className="font-medium">Needed by</label>
            <Input id={`${uid}by`} type="date" min={localToday()} value={neededBy} onChange={(e) => setNeededBy(e.target.value)} aria-describedby={`${uid}byhint`} className="h-11 md:text-base" />
            <p id={`${uid}byhint`} className="text-muted-foreground">Leave empty for as soon as possible</p>
            <label htmlFor={`${uid}note`} className="font-medium">Note</label>
            <Textarea id={`${uid}note`} value={note} onChange={(e) => setNote(e.target.value)} aria-describedby={`${uid}notehint`} className="md:text-base" />
            <p id={`${uid}notehint`} className="text-muted-foreground">The office reads this</p>
            {tasks && (
              <>
                <label htmlFor={`${uid}blocks`} className="font-medium">It blocks my task</label>
                <select id={`${uid}blocks`} className="h-11 w-full rounded-lg border bg-background px-2" value={blocks} onChange={(e) => setBlocks(e.target.value)}>
                  <option value="">No</option>
                  {tasks.filter((t) => t.status !== 'done').map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
                </select>
              </>
            )}
            <PhotoInput files={files} onChange={setFiles} />
            <div className="flex gap-2">
              <Button type="submit" className="h-11 flex-1 text-base" disabled={post.isPending}>{post.isPending ? 'Sending…' : 'Send request'}</Button>
              <Button type="button" variant="outline" className="h-11 px-4 text-base" onClick={() => setOpen(false)}>Cancel</Button>
            </div>
            {problem && <p role="alert" className="break-words text-destructive">{problem}</p>}
          </fieldset>
        </form>
      ) : shown === undefined && (
        <Button className="h-11 w-full text-base" onClick={() => setOpen(true)}>Request material</Button>
      )}
      {block.isError && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
          <span className="min-w-0 break-words">Your request was sent, but the task was not marked Blocked. {block.error.message}</span>
          <Button type="button" variant="outline" className="h-11 px-4 text-base" disabled={block.isPending}
            onClick={() => block.mutate(block.variables)}>Retry</Button>
        </p>
      )}
      {failedPhotos > 0 ? (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
          <span>Requested. The photo didn’t upload.</span>
          <Button type="button" variant="outline" className="h-11 px-4 text-base" disabled={post.isPending} onClick={retryPhotos}>Retry photo</Button>
        </p>
      ) : saved && !open && <p role="status">Requested.</p>}
    </>
  )
}
