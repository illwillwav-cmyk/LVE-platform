'use client'

// Crew-safe: "Request review" on a guide: a reason, words, a photo. Everything typed and every photo stays until it is sent.
import { useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { photoCount, PhotoInput, tooBig, usePhotoPost } from '@/components/tech/photo-input'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { guideCardsKey, guideReviewsKey, REVIEW_REASONS, requestReview, type GuideReviewReason } from '@/lib/guides'
import { createClient } from '@/lib/supabase/client'

type Input = { id: string; guideId: string; reason: GuideReviewReason; body: string; photos: File[] }

// `reason` opens the form with that reason chosen (This was wrong opens it with A step is wrong).
export function ReviewRequestForm({ guideId, userId, open, reason: initial = 'out_of_date', onClose }: {
  guideId: string; userId: string; open: boolean; reason?: GuideReviewReason; onClose: () => void
}) {
  const uid = useId()
  const queryClient = useQueryClient()
  // Made once and replaced only after the request is saved, so Send after a timeout retries the same request.
  const [id, setId] = useState(() => crypto.randomUUID())
  const [reason, setReason] = useState<GuideReviewReason>(initial)
  const [shownFor, setShownFor] = useState(initial)
  if (shownFor !== initial) { setShownFor(initial); setReason(initial) }
  const [body, setBody] = useState('')
  const [files, setFiles] = useState<File[]>([])
  // usePhotoPost's key is a job's field log; a guide has none, so that refresh is a no-op here.
  const { post, problem, failedPhotos, retryPhotos } = usePhotoPost<Input>(guideId, (i) => requestReview(createClient(), userId, i), (i) => {
    void queryClient.invalidateQueries({ queryKey: guideReviewsKey(guideId) })
    void queryClient.invalidateQueries({ queryKey: guideCardsKey })
    if (i.id !== id) return   // a photo retry of an earlier request: what is being typed now stays
    setId(crypto.randomUUID())
    setBody(''); setFiles([])
    onClose()
  })

  return (
    <>
      {open && (
        <form onSubmit={(e) => { e.preventDefault(); post.mutate({ id, guideId, reason, body, photos: files.filter((f) => !tooBig(f)) }) }}>
          <fieldset disabled={post.isPending} className="flex min-w-0 flex-col gap-2 rounded-md border p-3">
            <legend className="px-1 font-semibold">Request review</legend>
            <label htmlFor={`${uid}reason`} className="font-medium">What&rsquo;s wrong with it?</label>
            <select id={`${uid}reason`} className="h-11 w-full rounded-lg border bg-background px-2" value={reason}
              onChange={(e) => setReason(e.target.value as GuideReviewReason)}>
              {REVIEW_REASONS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
            </select>
            <label htmlFor={`${uid}body`} className="font-medium">Tell us more{reason === 'other' ? '' : ' (optional)'}</label>
            <Textarea id={`${uid}body`} value={body} onChange={(e) => setBody(e.target.value)} aria-describedby={`${uid}hint`} className="text-base md:text-base" />
            <p id={`${uid}hint`} className="text-muted-foreground">Visible to the crew. No prices.</p>
            <PhotoInput files={files} onChange={setFiles} />
            <div className="flex gap-2">
              <Button type="submit" className="h-11 flex-1 text-base" disabled={post.isPending}>{post.isPending ? 'Sending…' : 'Send'}</Button>
              <Button type="button" variant="outline" className="h-11 px-4 text-base" onClick={onClose}>Cancel</Button>
            </div>
            {problem && (
              <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
                <span className="min-w-0 break-words">{problem}</span>
                <Button type="submit" variant="outline" className="h-11 px-4 text-base">Retry</Button>
              </p>
            )}
          </fieldset>
        </form>
      )}
      {failedPhotos > 0 && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
          <span>Review requested. {photoCount(failedPhotos)} didn&rsquo;t upload.</span>
          <Button type="button" variant="outline" className="h-11 px-4 text-base" disabled={post.isPending} onClick={retryPhotos}>Retry photos</Button>
        </p>
      )}
    </>
  )
}
