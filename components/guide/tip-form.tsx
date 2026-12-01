'use client'

// Crew-safe: a tip (optionally pinned to a step) or a reply, with photos. Everything typed and every photo stays until it is sent.
import { useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { photoCount, PhotoInput, tooBig, usePhotoPost } from '@/components/tech/photo-input'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { guideTipsKey, postTip } from '@/lib/guides'
import { createClient } from '@/lib/supabase/client'

type Input = { id: string; guideId: string; parentId: string | null; stepKey: string | null; body: string; photos: File[] }

// `steps`: the live version's step keys in order, for "Pin to a step"; a reply (`parentId`) is not pinned. A posted reply
// clears the box and stays open (so a photo that did not upload keeps its Retry); `onClose` closes it.
export function TipForm({ guideId, userId, parentId = null, steps = [], onClose }: {
  guideId: string; userId: string; parentId?: string | null; steps?: string[]; onClose?: () => void
}) {
  const uid = useId()
  const queryClient = useQueryClient()
  // Made once and replaced only after the tip is saved, so Post after a timeout retries the same tip.
  const [id, setId] = useState(() => crypto.randomUUID())
  const [body, setBody] = useState('')
  const [stepKey, setStepKey] = useState('')
  const [files, setFiles] = useState<File[]>([])
  // usePhotoPost's key is a job's field log; a guide has none, so that refresh is a no-op here.
  const { post, problem, failedPhotos, retryPhotos } = usePhotoPost<Input>(guideId, (i) => postTip(createClient(), userId, i), (i) => {
    void queryClient.invalidateQueries({ queryKey: guideTipsKey(guideId) })
    if (i.id !== id) return   // a photo retry of an earlier tip: what is being typed now stays
    setId(crypto.randomUUID())
    setBody(''); setStepKey(''); setFiles([])
  })
  const what = parentId ? 'reply' : 'tip'

  return (
    <>
      <form onSubmit={(e) => { e.preventDefault(); post.mutate({ id, guideId, parentId, stepKey: stepKey || null, body, photos: files.filter((f) => !tooBig(f)) }) }}>
        <fieldset disabled={post.isPending} className="flex min-w-0 flex-col gap-2">
          <label htmlFor={`${uid}body`} className="font-medium">Your {what}</label>
          <Textarea id={`${uid}body`} value={body} onChange={(e) => setBody(e.target.value)} aria-describedby={`${uid}hint`} className="text-base md:text-base" />
          <p id={`${uid}hint`} className="text-muted-foreground">Every tech reads tips. No prices.</p>
          {!parentId && steps.length > 0 && (
            <>
              <label htmlFor={`${uid}step`} className="font-medium">Pin to a step</label>
              <select id={`${uid}step`} className="h-11 w-full rounded-lg border bg-background px-2" value={stepKey} onChange={(e) => setStepKey(e.target.value)}>
                <option value="">The whole guide</option>
                {steps.map((k, i) => <option key={k} value={k}>Step {i + 1}</option>)}
              </select>
            </>
          )}
          <PhotoInput files={files} onChange={setFiles} />
          <div className="flex gap-2">
            <Button type="submit" className="h-11 flex-1 text-base" disabled={post.isPending}>{post.isPending ? 'Posting…' : `Post ${what}`}</Button>
            {onClose && <Button type="button" variant="outline" className="h-11 px-4 text-base" onClick={onClose}>Close</Button>}
          </div>
          {problem && (
            <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
              <span className="min-w-0 break-words">{problem}</span>
              <Button type="submit" variant="outline" className="h-11 px-4 text-base">Retry</Button>
            </p>
          )}
        </fieldset>
      </form>
      {failedPhotos > 0 && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
          <span>Posted. {photoCount(failedPhotos)} didn&rsquo;t upload.</span>
          <Button type="button" variant="outline" className="h-11 px-4 text-base" disabled={post.isPending} onClick={retryPhotos}>Retry photos</Button>
        </p>
      )}
    </>
  )
}
