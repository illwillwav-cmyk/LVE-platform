'use client'

import { useEffect, useId, useState } from 'react'
import { photoCount, PhotoInput, tooBig, usePhotoPost } from '@/components/tech/photo-input'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { fieldDraftKey, loadFieldDraft, saveFieldDraft } from '@/lib/field-draft'
import { postNote, type NoteInput } from '@/lib/field-log'
import { createClient } from '@/lib/supabase/client'

export function NoteForm({ jobId, userId }: { jobId: string; userId: string }) {
  const uid = useId()
  // Made once and replaced only after the note is saved, so Post after a timeout retries the same note.
  const [id, setId] = useState(() => crypto.randomUUID())
  // What was typed survives the sheet being closed or the app dropped; sending clears it (lib/field-draft.ts).
  const draftKey = fieldDraftKey('note', userId, jobId)
  const [body, setBody] = useState(() => loadFieldDraft(draftKey).body ?? '')
  useEffect(() => saveFieldDraft(draftKey, { body }), [draftKey, body])
  const [files, setFiles] = useState<File[]>([])
  const { post, problem, failedPhotos, retryPhotos } = usePhotoPost<NoteInput>(jobId, (i) => postNote(createClient(), userId, i), (i) => {
    if (i.id !== id) return   // a photo retry of an earlier note: what is being typed now stays
    setId(crypto.randomUUID())
    setBody('')
    setFiles([])
  })

  return (
    <form onSubmit={(e) => { e.preventDefault(); post.mutate({ id, jobId, body, photos: files.filter((f) => !tooBig(f)) }) }}>
      {/* Locked while a post is on its way: the save clears the form, so anything added meanwhile would be lost unsent. */}
      <fieldset disabled={post.isPending} className="flex min-w-0 flex-col gap-2">
      <label htmlFor={`${uid}note`} className="font-medium">Add a note</label>
      <Textarea id={`${uid}note`} value={body} onChange={(e) => setBody(e.target.value)} aria-describedby={`${uid}hint`} className="md:text-base" />
      <p id={`${uid}hint`} className="text-muted-foreground">Visible to the crew and the office</p>
      <PhotoInput files={files} onChange={setFiles} />
      <Button type="submit" className="h-11 text-base" disabled={post.isPending}>{post.isPending ? 'Posting…' : 'Post'}</Button>
      {problem && <p role="alert" className="break-words text-destructive">{problem}</p>}
      {failedPhotos > 0 && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
          <span>Note posted. {photoCount(failedPhotos)} didn’t upload.</span>
          <Button type="button" variant="outline" className="h-11 px-4 text-base" disabled={post.isPending} onClick={retryPhotos}>Retry photos</Button>
        </p>
      )}
      </fieldset>
    </form>
  )
}
