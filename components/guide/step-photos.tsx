'use client'

// Crew-safe (no money import): Add photo on a step of a live guide, and the office's list of the ones waiting.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { toast } from 'sonner'
import { Thumb } from '@/components/job/field-log'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { addStepPhoto, approveStepPhoto, fetchPendingStepPhotos, GUIDE_FILES_BUCKET, pendingStepPhotosKey, rejectStepPhoto } from '@/lib/guides'
import { createClient } from '@/lib/supabase/client'

const pick = 'inline-flex h-11 cursor-pointer items-center justify-center rounded-lg border px-4 text-base font-medium hover:bg-muted focus-within:ring-3 focus-within:ring-ring/50 has-disabled:cursor-not-allowed has-disabled:opacity-50'

// One button: on a phone the picker offers the camera or the library (no `capture`, so both stay open).
export function AddStepPhoto({ guideId, stepKey, stepNo }: { guideId: string; stepKey: string; stepNo: number }) {
  const qc = useQueryClient()
  const add = useMutation({
    mutationFn: (file: File) => addStepPhoto(createClient(), { guideId, stepKey, file }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: pendingStepPhotosKey }),
  })
  return (
    <div className="flex flex-col gap-1">
      <label className={`${pick} self-start`}>
        {add.isPending ? 'Sending…' : 'Add photo'}
        <input type="file" accept="image/*" className="sr-only" aria-label={`Add photo to step ${stepNo}`} disabled={add.isPending}
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) add.mutate(f) }} />
      </label>
      {add.isSuccess && <p role="status" className="text-muted-foreground">Sent. It shows here once the office approves it.</p>}
      {add.isError && <p role="alert" className="break-words text-destructive">Could not add the photo: {add.error.message}</p>}
    </div>
  )
}

const day = (at: string) => new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })

// From the field: each step photo waiting, with Approve (it goes under the step on the live guide) and Reject.
export function StepPhotoQueue() {
  const qc = useQueryClient()
  const list = useQuery({ queryKey: pendingStepPhotosKey, queryFn: () => fetchPendingStepPhotos(createClient()) })
  const decide = useMutation({
    mutationFn: ({ id, ok }: { id: string; ok: boolean }) => (ok ? approveStepPhoto : rejectStepPhoto)(createClient(), id),
    onSuccess: (_r, { ok }) => toast.success(ok ? 'Photo added to the guide' : 'Photo rejected'),
    onSettled: () => { void qc.invalidateQueries({ queryKey: ['guides'] }) },   // the list, the guide and the From the field count
  })
  if (list.isError) return <LoadError phone what="the step photos" onRetry={() => list.refetch()} />
  if (!list.data) return <p className="text-muted-foreground">Loading…</p>
  if (!list.data.length) return <p className="text-muted-foreground">No step photos waiting.</p>
  return (
    <ul aria-label="Step photos waiting" className="flex flex-col">
      {list.data.map((p) => (
        <li key={p.id} className="flex flex-wrap items-start gap-3 border-b py-2">
          <Thumb photo={p} bucket={GUIDE_FILES_BUCKET} />
          <div className="flex min-w-0 flex-1 basis-48 flex-col gap-1">
            <Link href={`/guides/${p.guide_id}`} className="inline-flex min-h-11 items-center font-medium break-words underline">{p.title || 'A guide'}</Link>
            <p className="text-muted-foreground">{p.stepNo ? `Step ${p.stepNo}` : 'A step no longer in the guide'} · {p.added_by_name} · {day(p.created_at)}</p>
            <div className="flex flex-wrap gap-2">
              <Button className="h-11 px-4 text-base" disabled={decide.isPending || !p.stepNo} onClick={() => decide.mutate({ id: p.id, ok: true })}>Approve</Button>
              <Button variant="outline" className="h-11 px-4 text-base" disabled={decide.isPending} onClick={() => decide.mutate({ id: p.id, ok: false })}>Reject</Button>
            </div>
            {decide.isError && decide.variables?.id === p.id && <p role="alert" className="break-words text-destructive">{decide.error.message}</p>}
          </div>
        </li>
      ))}
    </ul>
  )
}
