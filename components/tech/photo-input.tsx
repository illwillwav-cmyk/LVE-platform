'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { fieldLogKey, type PostResult } from '@/lib/field-log'
import { MAX_FILE_BYTES } from '@/lib/job-files'

const pick = 'flex h-11 flex-1 cursor-pointer items-center justify-center rounded-lg border px-3 font-medium whitespace-nowrap hover:bg-muted focus-within:ring-3 focus-within:ring-ring/50 has-disabled:cursor-not-allowed has-disabled:opacity-50'

export const tooBig = (file: File) => file.size > MAX_FILE_BYTES
export const photoCount = (n: number) => `${n} photo${n === 1 ? '' : 's'}`

// Photos from the phone: its camera, or its library. No resizing in this stage.
export function PhotoInput({ files, onChange }: { files: File[]; onChange: (files: File[]) => void }) {
  const add = (e: React.ChangeEvent<HTMLInputElement>) => {
    onChange([...files, ...(e.target.files ?? [])])
    e.target.value = ''   // so the same photo can be picked again after it is removed
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {/* `capture` opens the rear camera on a phone; a desktop opens the file picker. */}
        <label className={pick}>Take photo<input type="file" accept="image/*" capture="environment" className="sr-only" onChange={add} /></label>
        <label className={pick}>Choose from library<input type="file" accept="image/*" multiple className="sr-only" onChange={add} /></label>
      </div>
      {files.length > 0 && (
        <ul className="flex flex-col">
          {files.map((f, i) => (
            <li key={i} className="flex flex-wrap items-center gap-x-3">
              <span className="min-w-0 flex-1 basis-32 break-all">{f.name}</span>
              {tooBig(f)
                ? <span className="text-destructive">Too big (over 50 MB)</span>
                : <span className="whitespace-nowrap text-muted-foreground">{f.size < 1048576 ? `${Math.max(1, Math.round(f.size / 1024))} KB` : `${(f.size / 1048576).toFixed(1)} MB`}</span>}
              <Button variant="ghost" className="h-11 px-3 text-base" aria-label={`Remove ${f.name}`}
                onClick={() => onChange(files.filter((_, j) => j !== i))}>Remove</Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// What the photo forms share. The save runs as a mutation (the header reads "Saving…"); a refusal or a failure
// clears nothing; photos that did not upload are kept, with the input they belong to, for a retry under the same id.
// `retrySave` sends a retry's photos; by default the whole save runs again under the same id.
export function usePhotoPost<I extends { id: string; photos: File[] }>(jobId: string, save: (i: I) => Promise<PostResult>, onSaved: (i: I) => void,
  retrySave: (i: I) => Promise<PostResult> = save) {
  const queryClient = useQueryClient()
  const [retry, setRetry] = useState<I[]>([])
  const post = useMutation({
    mutationFn: (i: I & { retry?: true }) => (i.retry ? retrySave(i) : save(i)),
    onSuccess: (r, i) => {
      if (!r.ok) return
      setRetry((old) => [...old.filter((o) => o.id !== i.id), ...(r.failedPhotos.length ? [{ ...i, photos: r.failedPhotos }] : [])])
      onSaved(i)
      void queryClient.invalidateQueries({ queryKey: fieldLogKey(jobId) })
    },
  })
  return {
    post, saved: !!post.data?.ok,
    problem: post.isError ? 'Not saved. Check your connection and try again.' : post.data && !post.data.ok ? post.data.message : null,
    failedPhotos: retry.reduce((n, i) => n + i.photos.length, 0),
    retryPhotos: () => retry.forEach((i) => post.mutate({ ...i, retry: true })),
  }
}
