'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { CloseoutChecklist } from '@/components/closeout/closeout-checklist'
import { PunchItemForm } from '@/components/closeout/punch-item-form'
import { WalkthroughForm } from '@/components/closeout/walkthrough-form'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  arizonaDay, closeoutKey, closeoutReady, closeoutRows, completeJob, defaultWarrantyStart, fetchCloseout, formatDay, markNotNeeded,
  removeSignoff, signOff, signedWhen, warrantyEnds, type CloseoutRowKind, type Signoff,
} from '@/lib/closeout'
import { profilesQuery } from '@/lib/job-common'
import { jobFilesKey, uploadJobFile } from '@/lib/job-files'
import { officeHomeKey } from '@/lib/home'
import { jobKey } from '@/lib/jobs'
import { createClient } from '@/lib/supabase/client'
import { fetchTasks, TASK_STATUSES, tasksKey } from '@/lib/tasks'
import { localToday } from '@/lib/tech'

type Skippable = 'as_builts' | 'test_aim' | 'walkthrough'
const SKIP_LABEL: Record<Skippable, string> = { as_builts: 'As-builts', test_aim: 'Test and aim', walkthrough: 'Customer walkthrough' }

export function CloseoutTab({ jobId }: { jobId: string }) {
  const uid = useId()
  const queryClient = useQueryClient()
  const key = closeoutKey(jobId)
  // A signature link works for 10 minutes; re-read every 5, as the Files tab does.
  const load = useQuery({ queryKey: key, queryFn: () => fetchCloseout(createClient(), jobId), staleTime: 5 * 60_000, refetchInterval: 5 * 60_000 })
  const tasks = useQuery({ queryKey: tasksKey(jobId), queryFn: () => fetchTasks(createClient(), jobId) })
  const { data: profiles } = useQuery(profilesQuery)
  const { data: me } = useQuery({ queryKey: ['me'], staleTime: Infinity, queryFn: async () => (await createClient().auth.getClaims()).data?.claims.sub ?? '' })
  const upload = useRef<HTMLInputElement>(null)
  const punchInput = useRef<HTMLDivElement>(null)
  const [signing, setSigning] = useState<'test_aim' | 'walkthrough' | null>(null)
  const [skipping, setSkipping] = useState<Skippable | null>(null)
  const [reason, setReason] = useState('')
  const [removing, setRemoving] = useState<Signoff | null>(null)
  const [completing, setCompleting] = useState(false)
  const [start, setStart] = useState('')
  const [months, setMonths] = useState('12')

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: key })
    void queryClient.invalidateQueries({ queryKey: jobKey(jobId) })
  }
  const run = useMutation({
    mutationFn: (f: () => Promise<unknown>) => f(),
    onSuccess: () => { setSigning(null); setSkipping(null); setRemoving(null) },
    onError: (e) => void toast.error(`Couldn’t save — ${e.message}`),
    onSettled: refresh,
  })
  const uploadAsBuilts = useMutation({
    mutationFn: async (files: File[]) => { for (const file of files) await uploadJobFile(createClient(), { jobId, kind: 'print', file, asBuilt: true }) },
    onError: (e) => void toast.error(`Could not upload: ${e.message}`),
    onSettled: () => { refresh(); void queryClient.invalidateQueries({ queryKey: jobFilesKey(jobId) }) },
  })
  const complete = useMutation({
    mutationFn: () => completeJob(createClient(), jobId, { warrantyStart: start, warrantyMonths: Number(months) }),
    onSuccess: () => {
      setCompleting(false)
      void queryClient.invalidateQueries({ queryKey: jobKey(jobId) })
      void queryClient.invalidateQueries({ queryKey: ['jobs'] })
      void queryClient.invalidateQueries({ queryKey: officeHomeKey })
      void queryClient.invalidateQueries({ queryKey: ['estimate-job'] })
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: key }),
  })

  const data = load.data
  if (!data) return load.isError ? <LoadError what="the closeout" onRetry={() => load.refetch()} /> : <p className="text-sm text-muted-foreground">Loading…</p>
  const { job } = data
  const active = job.status === 'active'
  const removable = job.status !== 'cancelled'
  const ready = closeoutReady(data)
  const rows = closeoutRows(data)
  const signoff = (k: Signoff['kind']) => data.signoffs.find((s) => s.kind === k)
  const name = (id: string | null) => profiles?.find((p) => p.id === id)?.full_name ?? ''
  const punchTasks = (tasks.data ?? []).filter((t) => t.punch)
  const crewIds = [...new Set((tasks.data ?? []).flatMap((t) => t.assigneeIds))]
  const crew = crewIds.map((id) => ({ id, full_name: name(id) })).filter((p) => p.full_name)
  const monthsOk = /^\d+$/.test(months) && Number(months) >= 1 && Number(months) <= 120

  const act = (kind: CloseoutRowKind) => {
    if (kind === 'punch') punchInput.current?.querySelector('input')?.focus()
    else if (kind === 'as_builts') upload.current?.click()
    else setSigning(kind)
  }
  const skipButton = (k: Skippable) => active && !signoff(k) && !(k === 'as_builts' && data.asBuilts.length > 0) && (
    <Button variant="outline" size="sm" onClick={() => { setReason(''); setSkipping(k) }}>Not needed…</Button>
  )
  const removeButton = (s: Signoff | undefined) => s && removable && (
    <Button variant="ghost" size="sm" onClick={() => setRemoving(s)}>Remove sign-off</Button>
  )
  const skippedLine = (s: Signoff) => (
    <p className="text-sm break-words">Not needed: {s.note} · {s.author_name} · {signedWhen(s.created_at)}</p>
  )

  return (
    <div className="flex flex-col gap-6 text-sm">
      {job.status === 'complete' && job.completed_at && (
        <p role="status" className="rounded-md border bg-muted px-3 py-2">
          Completed {formatDay(arizonaDay(job.completed_at))} by {name(job.completed_by) || 'the office'}
          {job.warranty_start && <> · Warranty {formatDay(job.warranty_start)} to {formatDay(warrantyEnds(job.warranty_start, job.warranty_months))}</>}
        </p>
      )}

      <section aria-labelledby={`${uid}check`} className="flex flex-col gap-2">
        <h2 id={`${uid}check`} className="font-medium">Closeout</h2>
        <CloseoutChecklist data={data} onAction={active ? act : undefined} />
      </section>

      <section aria-labelledby={`${uid}punch`} className="flex flex-col gap-2">
        <h2 id={`${uid}punch`} className="font-medium">Punch list</h2>
        {active && <div ref={punchInput}><PunchItemForm jobId={jobId} crew={crew} /></div>}
        {punchTasks.length === 0
          ? <p className="text-muted-foreground">No punch items.</p>
          : (
            <ul className="flex flex-col">
              {punchTasks.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b py-1.5">
                  <Link href={`/jobs/${jobId}?tab=tasks`} className="min-w-0 flex-1 basis-40 break-words underline underline-offset-4">{t.title}</Link>
                  <span>{TASK_STATUSES.find((s) => s.id === t.status)?.label}</span>
                  <span className="text-muted-foreground">{t.assigneeIds.map(name).filter(Boolean).join(', ') || 'Nobody yet'}</span>
                </li>
              ))}
            </ul>
          )}
      </section>

      <section aria-labelledby={`${uid}asb`} className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id={`${uid}asb`} className="font-medium">As-builts</h2>
          {active && (
            <>
              <input ref={upload} type="file" multiple hidden aria-label="Upload as-builts"
                onChange={(e) => { uploadAsBuilts.mutate([...(e.target.files ?? [])]); e.target.value = '' }} />
              <Button size="sm" variant="outline" className="ml-auto" disabled={uploadAsBuilts.isPending} onClick={() => upload.current?.click()}>
                {uploadAsBuilts.isPending ? 'Uploading…' : 'Upload as-builts'}
              </Button>
            </>
          )}
          {skipButton('as_builts')}
        </div>
        {data.asBuilts.length > 0 && (
          <ul className="flex flex-col">
            {data.asBuilts.map((f) => (
              <li key={f.id} className="border-b py-1.5 break-words">
                <Link href={`/jobs/${jobId}?tab=files`} className="underline underline-offset-4">{f.file_name}</Link>
              </li>
            ))}
          </ul>
        )}
        {signoff('as_builts') && <div className="flex flex-wrap items-center gap-2">{skippedLine(signoff('as_builts')!)}{removeButton(signoff('as_builts'))}</div>}
        {data.asBuilts.length === 0 && !signoff('as_builts') && <p className="text-muted-foreground">No as-builts yet. They are crew-visible prints marked As-built.</p>}
      </section>

      <section aria-labelledby={`${uid}sign`} className="flex flex-col gap-3">
        <h2 id={`${uid}sign`} className="font-medium">Sign-offs</h2>
        <div className="flex flex-col gap-1">
          <h3 className="font-medium">Test and aim</h3>
          {(() => {
            const s = signoff('test_aim')
            if (s) return <div className="flex flex-wrap items-center gap-2">{s.not_needed ? skippedLine(s) : <p>{rows[2].detail}</p>}{removeButton(s)}</div>
            return (
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-muted-foreground">Not signed yet.</p>
                {active && <Button size="sm" variant="outline" onClick={() => setSigning('test_aim')}>Sign test and aim</Button>}
                {skipButton('test_aim')}
              </div>
            )
          })()}
        </div>
        <div className="flex flex-col gap-1">
          <h3 className="font-medium">Customer walkthrough</h3>
          {(() => {
            const s = signoff('walkthrough')
            if (s?.not_needed) return <div className="flex flex-wrap items-center gap-2">{skippedLine(s)}{removeButton(s)}</div>
            if (s) return (
              <div className="flex flex-col items-start gap-2">
                {s.url
                  // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link, not a static asset
                  ? <img src={s.url} alt={`Signature of ${s.signer_name}`} className="h-24 max-w-full rounded-md border bg-white object-contain" />
                  : <p className="text-destructive">Signature image missing. Remove the sign-off and ask the customer to sign again.</p>}
                <p>{rows[3].detail}</p>
                {removeButton(s)}
              </div>
            )
            return (
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-muted-foreground">Not signed yet.</p>
                {active && <Button size="sm" variant="outline" onClick={() => setSigning('walkthrough')}>Get customer signature</Button>}
                {skipButton('walkthrough')}
              </div>
            )
          })()}
        </div>
      </section>

      {job.status !== 'complete' && (
        <section className="flex flex-col items-start gap-1">
          <Button disabled={!active || !ready} onClick={() => { setStart(defaultWarrantyStart(data, localToday())); setMonths('12'); complete.reset(); setCompleting(true) }}>
            Complete job
          </Button>
          {active && !ready && <p className="text-muted-foreground">Finish the checklist first</p>}
        </section>
      )}

      <Dialog open={signing === 'test_aim'} onOpenChange={(o) => !o && setSigning(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Sign test and aim</DialogTitle></DialogHeader>
          <p>I tested every camera and aimed it as agreed.</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSigning(null)}>Not yet</Button>
            <Button disabled={run.isPending} onClick={() => run.mutate(() => signOff(createClient(), { jobId, kind: 'test_aim' }))}>Sign test and aim</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={signing === 'walkthrough'} onOpenChange={(o) => !o && setSigning(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>Get customer signature</DialogTitle></DialogHeader>
          {me && <WalkthroughForm jobId={jobId} userId={me} onSaved={() => { setSigning(null); refresh() }} />}
        </DialogContent>
      </Dialog>

      <Dialog open={skipping !== null} onOpenChange={(o) => !o && setSkipping(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{skipping && SKIP_LABEL[skipping]}: not needed</DialogTitle></DialogHeader>
          <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (skipping) run.mutate(() => markNotNeeded(createClient(), { jobId, kind: skipping, reason })) }}>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${uid}reason`} className="font-medium">Reason</label>
              <Textarea id={`${uid}reason`} required value={reason} onChange={(e) => setReason(e.target.value)} />
              <p className="text-muted-foreground">Stays on the job with your name.</p>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setSkipping(null)}>Keep the row</Button>
              <Button type="submit" disabled={!reason.trim() || run.isPending}>Mark not needed</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={removing !== null} onOpenChange={(o) => !o && setRemoving(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Remove this sign-off?</DialogTitle></DialogHeader>
          <p>The row opens again{removing?.signature_path ? ' and the signature image is deleted' : ''}. It can then be signed again.</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoving(null)}>Keep it</Button>
            <Button variant="destructive" disabled={run.isPending} onClick={() => removing && run.mutate(() => removeSignoff(createClient(), removing))}>Remove sign-off</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={completing} onOpenChange={setCompleting}>
        <DialogContent>
          <DialogHeader><DialogTitle>Complete job</DialogTitle></DialogHeader>
          <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); complete.mutate() }}>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${uid}start`} className="font-medium">Warranty starts</label>
              <Input id={`${uid}start`} type="date" required value={start} onChange={(e) => setStart(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${uid}months`} className="font-medium">Warranty length (months)</label>
              <Input id={`${uid}months`} type="number" min={1} max={120} step={1} required value={months} onChange={(e) => setMonths(e.target.value)} />
            </div>
            <p aria-live="polite">{start && monthsOk ? `Warranty ends ${formatDay(warrantyEnds(start, Number(months)))}` : 'Pick a start date and 1 to 120 months'}</p>
            {complete.error && <p role="alert" className="break-words text-destructive">Couldn’t complete — {complete.error.message}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCompleting(false)}>Not yet</Button>
              <Button type="submit" disabled={!start || !monthsOk || complete.isPending}>{complete.isPending ? 'Completing…' : 'Complete job'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
