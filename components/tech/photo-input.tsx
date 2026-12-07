'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Camera, ImagePlus, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { fieldLogKey, type PostResult } from '@/lib/field-log'
import { MAX_FILE_BYTES } from '@/lib/job-files'

// A 96 px slot: a picked photo's thumbnail, or a dashed Add tile (camera or library).
const slot = 'relative grid size-24 shrink-0 place-items-center overflow-hidden rounded-xl'
const add = `${slot} cursor-pointer content-center gap-1 border-2 border-dashed border-line2 bg-surface text-center text-base font-semibold text-ink2 hover:bg-sunken focus-within:ring-3 focus-within:ring-ring/50 has-disabled:cursor-not-allowed has-disabled:opacity-50`

export const tooBig = (file: File) => file.size > MAX_FILE_BYTES
export const photoCount = (n: number) => `${n} photo${n === 1 ? '' : 's'}`

// Photos from the phone: its camera, or its library, shown as thumbnails. No resizing in this stage.
export function PhotoInput({ files, onChange }: { files: File[]; onChange: (files: File[]) => void }) {
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    onChange([...files, ...(e.target.files ?? [])])
    e.target.value = ''   // so the same photo can be picked again after it is removed
  }
  const urls = useMemo(() => files.map((f) => (typeof URL.createObjectURL === 'function' ? URL.createObjectURL(f) : '')), [files])
  useEffect(() => () => urls.forEach((u) => u && URL.revokeObjectURL(u)), [urls])
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-wrap gap-2">
        {files.map((f, i) => (
          <li key={i} className={`${slot} border border-line bg-sunken`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, never fetched */}
            {urls[i] ? <img src={urls[i]} alt={f.name} className="size-full object-cover" /> : <span className="p-1 text-center break-all">{f.name}</span>}
            {tooBig(f) && <span className="absolute inset-x-0 bottom-0 bg-destructive px-1 text-center text-base text-white">Too big</span>}
            <button type="button" aria-label={`Remove ${f.name}`} onClick={() => onChange(files.filter((_, j) => j !== i))}
              className="absolute top-0 right-0 grid size-11 place-items-start justify-items-end p-1.5">
              <span aria-hidden className="grid size-6 place-items-center rounded-full bg-black/60 text-white"><X className="size-4" /></span>
            </button>
          </li>
        ))}
        <li>
          {/* `capture` opens the rear camera on a phone; a desktop opens the file picker. */}
          <label className={add}><Camera className="mx-auto size-6" aria-hidden />Take photo<input type="file" accept="image/*" capture="environment" className="sr-only" onChange={pick} /></label>
        </li>
        <li>
          <label className={add}><ImagePlus className="mx-auto size-6" aria-hidden />Library<input type="file" accept="image/*" multiple className="sr-only" onChange={pick} /></label>
        </li>
      </ul>
      {files.some(tooBig) && <p className="text-destructive">A photo over 50 MB won’t be sent.</p>}
    </div>
  )
}

// What the photo forms share. The save runs as a mutation (the header reads "Saving…"); a refusal or a failure
// clears nothing; photos that did not upload are kept, with the input they belong to, for a retry under the same id.
// `retrySave` sends a retry's photos; by default the whole save runs again under the same id.
// `mutationKey` lets a button outside the form (a sheet's footer) read whether it is sending or waiting for signal.
export function usePhotoPost<I extends { id: string; photos: File[] }>(jobId: string, save: (i: I) => Promise<PostResult>, onSaved: (i: I) => void,
  retrySave: (i: I) => Promise<PostResult> = save, mutationKey?: readonly unknown[]) {
  const queryClient = useQueryClient()
  const [retry, setRetry] = useState<I[]>([])
  const post = useMutation({
    mutationKey,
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
