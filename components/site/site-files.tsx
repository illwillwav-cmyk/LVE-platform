'use client'

// Crew-safe: drawn on the tech's job page too, so it imports lib/sites and UI pieces only.
import { useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { saveProblem, useSiteInfo } from '@/components/site/site-notes'
import { meQuery } from '@/components/tech/check-in-card'
import { PhotoInput } from '@/components/tech/photo-input'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { Uploading, useUploadProgress } from '@/components/upload-progress'
import { CARD_BAR, CARD_FRAME, CARD_HEAD, CARD_PILL, CARD_ROWS } from '@/components/ui/studio-page'
import { PHOENIX } from '@/lib/az-clock'
import { profilesQuery } from '@/lib/job-common'
import { createClient } from '@/lib/supabase/client'
import { deleteSiteFile, siteInfoKey, uploadSiteFile, uploadSitePhoto, type SiteFile } from '@/lib/sites'

type Kind = 'crew' | 'office'
const SECTIONS: { kind: Kind; title: string; hint: string }[] = [
  { kind: 'crew', title: 'Crew files', hint: 'As-builts, rack elevations, panel schedules, photos. Visible to techs on a job at this site.' },
  { kind: 'office', title: 'Office files', hint: 'Office only.' },
]
const size = (bytes: number) => (bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`)

// The office (canEdit) gets both sections with Upload and Delete; a tech gets the crew files and Add site photo.
export function SiteFiles({ propertyId, canEdit, customerId }: { propertyId: string; canEdit: boolean; customerId: string | null }) {
  const info = useSiteInfo(propertyId, canEdit, customerId)
  // The office reads every profile; a tech only their own, so only their own photos carry a name.
  const { data: profiles } = useQuery(profilesQuery)
  const who = (id: string) => profiles?.find((p) => p.id === id)?.full_name ?? ''
  if (!info.data) {
    return info.isError ? <LoadError phone={!canEdit} what="the site files" onRetry={() => info.refetch()} /> : <p className="text-ink-muted">Loading…</p>
  }
  return canEdit ? <OfficeFiles propertyId={propertyId} files={info.data.files} who={who} /> : <CrewFiles propertyId={propertyId} files={info.data.files} who={who} />
}

function OfficeFiles({ propertyId, files, who }: { propertyId: string; files: SiteFile[]; who: (id: string) => string }) {
  const queryClient = useQueryClient()
  const uploadKey = useMemo(() => ['site-file-upload', propertyId], [propertyId])
  const refresh = () => queryClient.invalidateQueries({ queryKey: siteInfoKey(propertyId) })
  const progress = useUploadProgress()
  const upload = useMutation({
    mutationKey: uploadKey,
    mutationFn: async (u: { kind: Kind; file: File }) => {
      const row = await uploadSiteFile(createClient(), { propertyId, ...u, onProgress: progress.track(u.file) })
      // the server reads the words in a PDF or document once, for site search; the upload never waits on it
      void fetch(`/api/site-files/${row.id}/text`, { method: 'POST' }).catch(() => {})
      return row
    },
    onError: (error, u) => void toast.error(`Could not upload ${u.file.name}: ${error.message}`),
    onSettled: refresh,
  })
  const remove = useMutation({
    mutationFn: (f: SiteFile) => deleteSiteFile(createClient(), f),
    onError: (error, f) => void toast.error(`Could not delete ${f.file_name}: ${error.message}`),
    onSettled: refresh,
  })
  const uploading = useMutationState({ filters: { mutationKey: uploadKey, status: 'pending' }, select: (m) => m.state.variables as { kind: Kind; file: File } })
  return (
    <div className="flex flex-col gap-4">
      {SECTIONS.map((s) => (
        <OfficeSection key={s.kind} {...s} files={files.filter((f) => f.kind === s.kind)} who={who}
          uploading={uploading.filter((u) => u.kind === s.kind).map((u) => ({ name: u.file.name, percent: progress.percent(u.file) }))}
          onUpload={(picked) => picked.forEach((file) => upload.mutate({ kind: s.kind, file }))}
          onDelete={(f) => confirm(`Delete “${f.file_name}”?`) && remove.mutate(f)} />
      ))}
    </div>
  )
}

function OfficeSection({ kind, title, hint, files, uploading, who, onUpload, onDelete }: {
  kind: Kind; title: string; hint: string; files: SiteFile[]; uploading: { name: string; percent?: number }[]
  who: (id: string) => string; onUpload: (files: File[]) => void; onDelete: (f: SiteFile) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    // An office-only Studio card: the title bar holds Upload, the files are hairline rows.
    <section className={CARD_FRAME} aria-labelledby={`site-files-${kind}`}>
      <div className={CARD_BAR}>
        <h2 id={`site-files-${kind}`} className={CARD_HEAD}>{title}</h2>
        <span className={CARD_PILL}>{files.length}</span>
        <input ref={input} type="file" multiple hidden aria-label={`Upload to ${title}`}
          onChange={(e) => { onUpload([...(e.target.files ?? [])]); e.target.value = '' }} />
        <Button size="sm" variant="outline" className="ml-auto" onClick={() => input.current?.click()}>Upload</Button>
      </div>
      <p className="px-4 pt-3 text-sm text-ink-muted max-sm:text-base">{hint}</p>
      {files.length + uploading.length === 0 && <p className="px-4 pt-2 text-sm text-ink2 max-sm:text-base">No files yet.</p>}
      <ul className={`${CARD_ROWS} pb-1 text-sm max-sm:text-base`}>
        {uploading.map((u, i) => (
          <li key={`uploading-${i}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 pr-4 pl-[18px] text-ink-muted">
            <span className="min-w-0 flex-1 break-words">{u.name}</span><Uploading percent={u.percent} className="" />
          </li>
        ))}
        {files.map((f) => (
          <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1 pr-4 pl-[18px]">
            <FileLink file={f} />
            <span className="whitespace-nowrap text-ink-muted tabular-nums">{size(f.size_bytes)}</span>
            <span className="text-ink-muted">{who(f.uploaded_by)}</span>
            <span className="whitespace-nowrap text-ink-muted">{new Date(f.created_at).toLocaleDateString([], { timeZone: PHOENIX })}</span>
            <Button size="sm" variant="ghost" aria-label={`Delete ${f.file_name}`} onClick={() => onDelete(f)}>Delete</Button>
          </li>
        ))}
      </ul>
    </section>
  )
}

// A plain link: one opened from code after an await is blocked as a pop-up on iPhone.
function FileLink({ file }: { file: SiteFile }) {
  return file.url
    ? <a href={file.url} target="_blank" rel="noreferrer" className="flex min-h-11 min-w-0 flex-1 basis-40 items-center break-all underline underline-offset-4">{file.file_name}</a>
    : <span className="flex min-h-11 min-w-0 flex-1 basis-40 items-center break-all text-ink-muted">{file.file_name} (not available)</span>
}

type Pending = { id: string; file: File; problem?: string }

function CrewFiles({ propertyId, files, who }: { propertyId: string; files: SiteFile[]; who: (id: string) => string }) {
  const queryClient = useQueryClient()
  const { data: me } = useQuery(meQuery)
  // Each photo keeps the id it was given until it is saved, so Retry uploads the same photo, not a second one.
  const [pending, setPending] = useState<Pending[]>([])
  const upload = useMutation({
    mutationFn: (p: Pending) => uploadSitePhoto(createClient(), me!, { propertyId, file: p.file, fileId: p.id }),
    onMutate: (p) => setPending((old) => old.map((o) => (o.id === p.id ? { ...o, problem: undefined } : o))),
    onSuccess: (_, p) => { setPending((old) => old.filter((o) => o.id !== p.id)); void queryClient.invalidateQueries({ queryKey: siteInfoKey(propertyId) }) },
    onError: (error, p) => setPending((old) => old.map((o) => (o.id === p.id ? { ...o, problem: error.message === 'File is over 5 GB' ? 'Too big (over 5 GB)' : saveProblem(error) } : o))),
  })
  const send = (picked: File[]) => {
    const added = picked.map((file) => ({ id: crypto.randomUUID(), file }))
    setPending((old) => [...old, ...added])
    added.forEach((p) => upload.mutate(p))
  }

  return (
    <div className="flex flex-col gap-2">
      <h3 className="font-medium">Site files</h3>
      {me && <PhotoInput files={[]} onChange={send} />}
      <ul className="flex flex-col">
        {pending.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-x-3">
            <span className="min-w-0 flex-1 basis-32 break-all">{p.file.name}</span>
            {p.problem ? (
              <>
                <span role="alert" className="text-destructive">Didn’t upload. {p.problem}</span>
                <Button variant="outline" className="h-11 px-4 text-base" onClick={() => upload.mutate(p)}>Retry</Button>
                <Button variant="ghost" className="h-11 px-3 text-base" aria-label={`Remove ${p.file.name}`}
                  onClick={() => setPending((old) => old.filter((o) => o.id !== p.id))}>Remove</Button>
              </>
            ) : <span className="text-ink-muted">Uploading…</span>}
          </li>
        ))}
        {files.map((f) => (
          <li key={f.id} className="flex flex-wrap items-center gap-x-3">
            <FileLink file={f} />
            {who(f.uploaded_by) && <span className="text-ink-muted">Added by {who(f.uploaded_by)}</span>}
          </li>
        ))}
      </ul>
      {files.length + pending.length === 0 && <p className="text-ink-muted">No site files yet.</p>}
    </div>
  )
}
