'use client'

// Crew-safe: the tech's screens draw their notes and reports with LogEntry, so nothing here may import a money module.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState, type ReactNode } from 'react'
import { CrewTextWarning } from '@/components/crew-text-warning'
import { SourceActions } from '@/components/guide/field-queue'
import { TimeOnSite } from '@/components/job/time-on-site'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { fieldLogKey, fieldLogQuery, postNote } from '@/lib/field-log'
import { JOB_FILES_BUCKET, signThumb, type JobFile } from '@/lib/job-files'
import { createClient } from '@/lib/supabase/client'

// The thumbnail link; undefined while it is being signed (draw a placeholder, not the full photo), null when there is none.
export function useThumbUrl(bucket: string, path: string | undefined, width: number, height?: number): string | null | undefined {
  const { data, isError } = useQuery({
    queryKey: ['thumb', bucket, path, width, height ?? 0],
    enabled: !!path,
    staleTime: 540_000,
    gcTime: 540_000,
    retry: false,
    queryFn: () => signThumb(createClient(), bucket, path!, width, height),
  })
  if (!path || isError) return null
  return data
}

export function Thumb({ photo, bucket = JOB_FILES_BUCKET }: { photo: Pick<JobFile, 'url' | 'file_name'> & { storage_path?: string }; bucket?: string }) {
  // The picture keeps the link it was first drawn with: every re-read signs a new link, and following it would load
  // the picture again. If that first link has run out before the picture was scrolled into view, the newest is used.
  const [src, setSrc] = useState(photo.url)
  const [thumbFailed, setThumbFailed] = useState(false)
  const thumb = useThumbUrl(bucket, photo.storage_path, 160, 160)
  if (!photo.url) return <span className="text-muted-foreground">{photo.file_name} (not available)</span>
  const shown = !thumbFailed && thumb ? thumb : (src ?? photo.url)
  if (thumb === undefined && !thumbFailed) return <span aria-label={`Photo ${photo.file_name}`} role="img" className="block size-20 animate-pulse rounded-md border bg-muted" />
  return (
    <a href={photo.url} target="_blank" rel="noreferrer" className="block size-20 overflow-hidden rounded-md border">
      {/* eslint-disable-next-line @next/next/no-img-element -- a signed Storage link, not an asset the image loader may fetch */}
      <img src={shown} alt={`Photo ${photo.file_name}`} loading="lazy" className="size-full object-cover"
        onError={() => {
          if (!thumbFailed && thumb) setThumbFailed(true)
          else if (src !== photo.url) setSrc(photo.url)
        }} />
    </a>
  )
}

// One note or one daily report: who, when, the words, and its photos, each opening the full image.
// `teamNote`: a daily report's "Anything the team should know?"; `actions`: the leads' buttons under it.
export function LogEntry({ who, when, tag, text, teamNote, photos, actions }: {
  who?: string; when: string; tag?: string; text: string; teamNote?: string; photos: JobFile[]; actions?: ReactNode
}) {
  return (
    <li className="flex flex-col gap-1 border-b py-2">
      <p className="flex flex-wrap gap-x-3 text-muted-foreground">
        {who && <span className="font-medium text-foreground">{who}</span>}
        {tag && <span>{tag}</span>}
        <span>{new Date(when).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</span>
      </p>
      <p className="break-words whitespace-pre-wrap">{text}</p>
      {teamNote && <p className="break-words whitespace-pre-wrap"><span className="font-medium">For the team:</span> {teamNote}</p>}
      {photos.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {photos.map((p) => <li key={p.id}><Thumb photo={p} /></li>)}
        </ul>
      )}
      {actions}
    </li>
  )
}

// The office's view of a job's field log: time on site, then every note and every daily report in one feed, newest first.
// Nothing here is edited or deleted; a mistake is corrected with a note.
// time: false leaves time on site out (the field app draws it in its own section).
export function FieldLog({ jobId, readOnly, time = true }: { jobId: string; readOnly: boolean; time?: boolean }) {
  const uid = useId()
  const queryClient = useQueryClient()
  const log = useQuery({ ...fieldLogQuery(jobId), staleTime: 0, refetchInterval: 15_000 })
  const { data: me } = useQuery({
    queryKey: ['me'], staleTime: Infinity,
    queryFn: async () => (await createClient().auth.getClaims()).data?.claims.sub ?? '',
  })
  // Made once and replaced only after the note is saved, so Post after a timeout retries the same note.
  const [id, setId] = useState(() => crypto.randomUUID())
  const [body, setBody] = useState('')
  const post = useMutation({
    mutationFn: () => postNote(createClient(), me!, { id, jobId, body, photos: [] }),
    onSuccess: (r) => {
      if (!r.ok) return
      setId(crypto.randomUUID())
      setBody('')
      void queryClient.invalidateQueries({ queryKey: fieldLogKey(jobId) })
    },
  })
  const problem = post.isError ? 'Couldn’t post. Check your connection and try again.' : post.data && !post.data.ok ? post.data.message : null

  if (!log.data) {
    return log.isError ? <LoadError what="the field log" onRetry={() => log.refetch()} /> : <p className="text-sm text-muted-foreground">Loading…</p>
  }
  const { notes, reports } = log.data
  const feed = [
    ...notes.map((n) => ({ id: n.id, who: n.author_name, when: n.created_at, tag: undefined as string | undefined, text: n.body, photos: n.photos,
      actions: <SourceActions kind="note" id={n.id} /> })),
    ...reports.map((r) => ({ id: r.id, who: r.author_name, when: r.created_at, tag: `Daily report for ${r.report_date} · ${r.hours} h`, text: r.work_done,
      teamNote: r.team_note, photos: r.photos, actions: <SourceActions kind="report" id={r.id} /> })),
  ].sort((a, b) => b.when.localeCompare(a.when))

  return (
    <div className="flex max-w-2xl flex-col gap-3 text-sm">
      {time && <TimeOnSite jobId={jobId} reports={reports} readOnly={readOnly} />}
      {!readOnly && (
        <form className="flex flex-col gap-1" onSubmit={(e) => { e.preventDefault(); post.mutate() }}>
          <label htmlFor={`${uid}note`} className="font-medium">Add a note</label>
          <Textarea id={`${uid}note`} value={body} onChange={(e) => setBody(e.target.value)} aria-describedby={`${uid}hint`} />
          <p id={`${uid}hint`} className="text-xs text-muted-foreground">Visible to the crew. Never put prices here. Files go on the Files tab.</p>
          <CrewTextWarning text={body} />
          <Button type="submit" size="sm" className="self-start" disabled={post.isPending || !me}>{post.isPending ? 'Posting…' : 'Post'}</Button>
          {problem && <p role="alert" className="break-words text-destructive">{problem}</p>}
        </form>
      )}
      {feed.length === 0 ? <p className="text-muted-foreground">No notes or daily reports yet.</p> : (
        <ul className="flex flex-col">
          {feed.map((entry) => <LogEntry key={entry.id} {...entry} />)}
        </ul>
      )}
    </div>
  )
}
