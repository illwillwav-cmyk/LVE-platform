'use client'

import { useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { Uploading, useUploadProgress } from '@/components/upload-progress'
import { PHOENIX } from '@/lib/az-clock'
import { closeoutKey } from '@/lib/closeout'
import { profilesQuery } from '@/lib/job-common'
import { deleteJobFile, fetchJobFiles, jobFilesKey, uploadJobFile, type JobFile } from '@/lib/job-files'
import { createClient } from '@/lib/supabase/client'

type Kind = 'print' | 'office'
type Upload = { kind: Kind; file: File; asBuilt?: boolean }

const SECTIONS: { kind: Kind; title: string; hint: string }[] = [
  { kind: 'print', title: 'Prints and crew files', hint: 'Visible to the crew: techs assigned to this job can open these. Never put prices here.' },
  { kind: 'office', title: 'Office files', hint: 'Office only. Put contracts, quotes, POs, proposals and anything with prices here.' },
]

const size = (bytes: number) => (bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`)

export function FilesTab({ jobId, readOnly }: { jobId: string; readOnly: boolean }) {
  const queryClient = useQueryClient()
  const key = jobFilesKey(jobId)
  const uploadKey = useMemo(() => ['job-file-upload', jobId], [jobId])
  // A link works for 10 minutes and the list is re-read every 5, so a link on screen always has 5 minutes left.
  const files = useQuery({
    queryKey: key, queryFn: () => fetchJobFiles(createClient(), jobId, ['print', 'office']),
    staleTime: 5 * 60_000, refetchInterval: 5 * 60_000,
  })
  const { data: profiles } = useQuery(profilesQuery)
  const progress = useUploadProgress()
  const upload = useMutation({
    mutationKey: uploadKey,
    mutationFn: (u: Upload) => uploadJobFile(createClient(), { jobId, ...u, onProgress: progress.track(u.file) }),
    onError: (error, u) => void toast.error(`Could not upload ${u.file.name}: ${error.message}`),
    onSettled: () => { void queryClient.invalidateQueries({ queryKey: key }); void queryClient.invalidateQueries({ queryKey: closeoutKey(jobId) }) },
  })
  const remove = useMutation({
    mutationFn: (f: JobFile) => deleteJobFile(createClient(), f),
    onError: (error, f) => void toast.error(`Could not delete ${f.file_name}: ${error.message}`),
    onSettled: () => { void queryClient.invalidateQueries({ queryKey: key }); void queryClient.invalidateQueries({ queryKey: closeoutKey(jobId) }) },
  })
  // Uploads on their way are shown as rows at once; a failed one drops out of this list by itself.
  const uploading = useMutationState({ filters: { mutationKey: uploadKey, status: 'pending' }, select: (m) => m.state.variables as Upload })

  if (!files.data) {
    return files.isError ? <LoadError what="the files" onRetry={() => files.refetch()} /> : <p className="text-sm text-ink-muted">Loading…</p>
  }
  return (
    <div className="flex flex-col gap-6">
      {SECTIONS.map((s) => (
        <Section key={s.kind} {...s} readOnly={readOnly}
          files={files.data.filter((f) => f.kind === s.kind)}
          uploading={uploading.filter((u) => u.kind === s.kind).map((u) => ({ name: u.file.name, percent: progress.percent(u.file) }))}
          uploaderName={(id) => profiles?.find((p) => p.id === id)?.full_name ?? ''}
          onUpload={(picked, asBuilt) => picked.forEach((file) => upload.mutate({ kind: s.kind, file, asBuilt }))}
          onDelete={(f) => confirm(`Delete “${f.file_name}”?`) && remove.mutate(f)} />
      ))}
    </div>
  )
}

function Section({ kind, title, hint, files, uploading, readOnly, uploaderName, onUpload, onDelete }: {
  kind: Kind; title: string; hint: string; files: JobFile[]; uploading: { name: string; percent?: number }[]; readOnly: boolean
  uploaderName: (id: string) => string; onUpload: (files: File[], asBuilt: boolean) => void; onDelete: (f: JobFile) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const uid = useId()
  const [asBuilt, setAsBuilt] = useState(false)   // prints only: the next upload counts toward closeout
  return (
    <section className="flex flex-col gap-2" aria-labelledby={`files-${kind}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 id={`files-${kind}`} className="font-medium">{title}</h2>
        {!readOnly && (
          <>
            <input ref={input} type="file" multiple hidden aria-label={`Upload to ${title}`}
              onChange={(e) => { onUpload([...(e.target.files ?? [])], kind === 'print' && asBuilt); e.target.value = '' }} />
            {kind === 'print' && (
              <label htmlFor={`${uid}as-built`} className="ml-auto flex items-center gap-1.5 text-sm">
                <input id={`${uid}as-built`} type="checkbox" checked={asBuilt} onChange={(e) => setAsBuilt(e.target.checked)} />
                As-built
              </label>
            )}
            <Button size="sm" variant="outline" className={kind === 'print' ? '' : 'ml-auto'} onClick={() => input.current?.click()}>Upload</Button>
          </>
        )}
      </div>
      <p className="text-sm text-ink-muted">{hint}</p>
      {files.length + uploading.length === 0 && <p className="text-sm text-ink-muted">No files yet.</p>}
      <ul className="flex flex-col text-sm">
        {uploading.map((u, i) => (
          <li key={`uploading-${i}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b py-1.5 text-ink-muted">
            <span className="min-w-0 flex-1 break-words">{u.name}</span>
            <Uploading percent={u.percent} className="" />
          </li>
        ))}
        {files.map((f) => (
          <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b py-1.5">
            {/* A plain link: one opened from code after an await is blocked as a pop-up on iPhone. */}
            {f.url
              ? <a href={f.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 basis-40 break-words underline underline-offset-4">{f.file_name}</a>
              : <span className="min-w-0 flex-1 basis-40 break-words">{f.file_name} <span className="text-ink-muted">(no link; the file is missing from storage)</span></span>}
            {f.as_built && <span className="rounded-full border px-2 text-xs">As-built</span>}
            <span className="whitespace-nowrap text-ink-muted tabular-nums">{size(f.size_bytes)}</span>
            <span className="text-ink-muted">{uploaderName(f.uploaded_by)}</span>
            <span className="whitespace-nowrap text-ink-muted">{new Date(f.created_at).toLocaleDateString([], { timeZone: PHOENIX })}</span>
            {!readOnly && <Button size="sm" variant="ghost" aria-label={`Delete ${f.file_name}`} onClick={() => onDelete(f)}>Delete</Button>}
          </li>
        ))}
      </ul>
    </section>
  )
}
