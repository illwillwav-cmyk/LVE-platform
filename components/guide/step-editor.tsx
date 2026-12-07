'use client'

// Crew-safe: one step of a guide being written, and the pieces the editor shares with it: a text box that saves on
// blur and refuses a price on screen, and the file upload that keeps a failed file for Retry.
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { Thumb } from '@/components/job/field-log'
import { photoCount, PhotoInput, tooBig } from '@/components/tech/photo-input'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Uploading } from '@/components/upload-progress'
import { hasPrice, PRICE_MESSAGE } from '@/lib/guide-text'
import { GUIDE_FILES_BUCKET, guideDraftKey, removeGuideFile, uploadGuideFiles, type GuideFile, type GuideStep } from '@/lib/guides'
import { createClient } from '@/lib/supabase/client'

export const TOO_BIG = 'Over 5 GB: put a link to the video in a step instead'
const box = 'text-base md:text-base'

// Saved when the box is left. A failed save changes `value` back, and the box is redrawn with it (its key); a price is
// refused here and stays in the box, unsent, to be fixed.
export function TextBox({ label, value, onSave, multiline, hint = 'Visible to every tech. No prices.' }: {
  label: string; value: string; onSave: (v: string) => void; multiline?: boolean; hint?: string
}) {
  const id = useId()
  const [refused, setRefused] = useState(false)
  const blur = (v: string) => {
    if (v === value) return setRefused(false)
    setRefused(hasPrice(v))
    if (!hasPrice(v)) onSave(v)
  }
  const props = { id, defaultValue: value, 'aria-describedby': `${id}hint`, className: box,
    onBlur: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => blur(e.currentTarget.value) }
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-medium">{label}</label>
      {multiline ? <Textarea key={value} {...props} /> : <Input key={value} {...props} className={`h-11 ${box}`} />}
      <p id={`${id}hint`} className="text-muted-foreground">{hint}</p>
      {refused && <p role="alert" className="text-destructive">{PRICE_MESSAGE}</p>}
    </div>
  )
}

// Files go up as soon as they are picked, in the editor's save queue (after the step they belong to is saved).
export function useGuideUpload(a: { guideId: string; revisionId: string; stepId: string | null; kind: 'photo' | 'attachment'; scope: string }) {
  const queryClient = useQueryClient()
  const [failed, setFailed] = useState<File[]>([])
  const [big, setBig] = useState(false)
  const [percent, setPercent] = useState<number | null>(null)   // of the file going up now
  const upload = useMutation({
    scope: { id: a.scope },
    mutationFn: (files: File[]) => { setPercent(null); return uploadGuideFiles(createClient(), { ...a, files, onProgress: (_, p) => setPercent(p) }) },
    onSuccess: (left) => setFailed(left),
    onError: (_error, files) => setFailed(files),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: guideDraftKey(a.revisionId) }),
  })
  const remove = useMutation({
    scope: { id: a.scope },
    mutationFn: (id: string) => removeGuideFile(createClient(), id),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: guideDraftKey(a.revisionId) }),
  })
  const add = (files: File[]) => {
    setBig(files.some(tooBig))
    const ok = files.filter((f) => !tooBig(f))
    if (ok.length) upload.mutate(ok)
  }
  const problems = (
    <>
      {big && <p role="alert" className="text-destructive">{TOO_BIG}</p>}
      {failed.length > 0 && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
          <span>{a.kind === 'photo' ? photoCount(failed.length) : `${failed.length} file${failed.length === 1 ? '' : 's'}`} didn’t upload.</span>
          <Button type="button" variant="outline" className="h-11 px-4 text-base" disabled={upload.isPending} onClick={() => upload.mutate(failed)}>Retry</Button>
        </p>
      )}
      {remove.isError && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
          <span className="min-w-0 break-words">Not removed: {remove.error.message}</span>
          <Button type="button" variant="outline" className="h-11 px-4 text-base" onClick={() => remove.mutate(remove.variables)}>Retry</Button>
        </p>
      )}
    </>
  )
  const uploading = upload.isPending && <p className="text-muted-foreground"><Uploading percent={percent} className="" /></p>
  return { add, uploading, remove: (id: string) => remove.mutate(id), problems }
}

export function StepEditor({ step, n, last, photos, guideId, scope, editable, onBody, onMove, onRemove }: {
  step: GuideStep; n: number; last: boolean; photos: GuideFile[]; guideId: string; scope: string; editable: boolean
  onBody: (body: string) => void; onMove: (delta: 1 | -1) => void; onRemove: () => void
}) {
  const files = useGuideUpload({ guideId, revisionId: step.revision_id, stepId: step.id, kind: 'photo', scope })
  return (
    <li className="flex flex-col gap-2 rounded-lg border p-3">
      <TextBox label={`Step ${n}`} value={step.body} onSave={onBody} multiline />
      {photos.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {photos.map((p) => (
            <li key={p.id} className="flex flex-col items-start">
              <Thumb photo={p} bucket={GUIDE_FILES_BUCKET} />
              {editable && <Button type="button" variant="ghost" className="h-11 px-3 text-base" aria-label={`Remove ${p.file_name}`} onClick={() => files.remove(p.id)}>Remove</Button>}
            </li>
          ))}
        </ul>
      )}
      {editable && <PhotoInput files={[]} onChange={files.add} />}
      {files.uploading}
      {files.problems}
      {editable && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" className="h-11 flex-1 px-3 text-base" disabled={n === 1} onClick={() => onMove(-1)}>Up</Button>
          <Button type="button" variant="outline" className="h-11 flex-1 px-3 text-base" disabled={last} onClick={() => onMove(1)}>Down</Button>
          <Button type="button" variant="outline" className="h-11 flex-1 px-3 text-base" onClick={onRemove}>Remove step</Button>
        </div>
      )}
    </li>
  )
}
