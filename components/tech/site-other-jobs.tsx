'use client'

import { useQuery } from '@tanstack/react-query'
import { LogEntry } from '@/components/job/field-log'
import { LoadError } from '@/components/load-error'
import { fieldLogQuery } from '@/lib/field-log'
import { jobLabel } from '@/lib/job-common'
import { fetchJobFiles } from '@/lib/job-files'
import { createClient } from '@/lib/supabase/client'

// Read only: the prints, notes and daily reports of the other jobs at this job's site (active and done, never
// cancelled), for anyone on this job. The database decides who may read them (private.shares_site).
type OtherJob = { id: string; job_number: number; phase_no: number | null; title: string; status: string }

export function SiteOtherJobs({ jobId, text = 'text-base' }: { jobId: string; text?: string }) {
  const load = useQuery({
    queryKey: ['site-other-jobs', jobId],
    queryFn: async (): Promise<OtherJob[]> => {
      const { data, error } = await createClient().rpc('site_other_jobs', { p_job_id: jobId })
      if (error) throw error
      return data
    },
    staleTime: 5 * 60_000,
  })
  if (!load.data) return load.isError ? <LoadError phone what="the other jobs at this site" onRetry={() => load.refetch()} />
    : <p className="text-muted-foreground">Loading…</p>
  if (load.data.length === 0) return <p className="text-muted-foreground">No other jobs at this site.</p>
  return (
    <ul className={`flex flex-col gap-2 ${text}`}>
      {load.data.map((j) => <OtherJobItem key={j.id} job={j} />)}
    </ul>
  )
}

function OtherJobItem({ job }: { job: OtherJob }) {
  return (
    <li className="rounded-md border">
      {/* Closed until opened, so a site with many old jobs stays short; the content loads only then. */}
      <details className="group">
        <summary className="flex min-h-11 cursor-pointer items-center gap-2 px-3">
          <span className="font-mono text-muted-foreground">{jobLabel(job.job_number, job.phase_no)}</span>
          <span className="min-w-0 flex-1 break-words">{job.title}</span>
          {job.status !== 'active' && <span className="text-muted-foreground capitalize">{job.status}</span>}
        </summary>
        <OtherJobBody jobId={job.id} />
      </details>
    </li>
  )
}

function OtherJobBody({ jobId }: { jobId: string }) {
  const log = useQuery(fieldLogQuery(jobId))
  const prints = useQuery({ queryKey: ['job-prints', jobId], queryFn: () => fetchJobFiles(createClient(), jobId, ['print']), staleTime: 5 * 60_000 })
  if (!log.data || !prints.data) {
    return log.isError || prints.isError ? <LoadError phone what="this job" onRetry={() => { log.refetch(); prints.refetch() }} />
      : <p className="px-3 pb-3 text-muted-foreground">Loading…</p>
  }
  const { notes, reports } = log.data
  return (
    <div className="flex flex-col gap-3 px-3 pb-3">
      {prints.data.length > 0 && (
        <div>
          <h3 className="font-medium">Prints</h3>
          <ul>
            {prints.data.map((f) => (
              <li key={f.id}>
                {f.url ? <a href={f.url} target="_blank" rel="noreferrer" className="flex min-h-11 items-center break-all underline">{f.file_name}</a>
                  : <span className="flex min-h-11 items-center break-all text-muted-foreground">{f.file_name} (not available)</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {notes.length > 0 && (
        <div>
          <h3 className="font-medium">Notes</h3>
          <ul>{notes.map((n) => <LogEntry key={n.id} who={n.author_name} when={n.created_at} text={n.body} photos={n.photos} />)}</ul>
        </div>
      )}
      {reports.length > 0 && (
        <div>
          <h3 className="font-medium">Daily reports</h3>
          <ul>
            {reports.map((r) => (
              <LogEntry key={r.id} who={r.author_name} when={r.created_at} tag={`${r.report_date} · ${Number(r.hours)} h`}
                text={r.work_done} teamNote={r.team_note || undefined} photos={r.photos} />
            ))}
          </ul>
        </div>
      )}
      {prints.data.length + notes.length + reports.length === 0 && <p className="text-muted-foreground">Nothing written on this job yet.</p>}
    </div>
  )
}
