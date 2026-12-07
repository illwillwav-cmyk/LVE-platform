'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { Zap } from 'lucide-react'
import { useId, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { CloseoutChecklist } from '@/components/closeout/closeout-checklist'
import { PunchItemForm } from '@/components/closeout/punch-item-form'
import { WalkthroughForm } from '@/components/closeout/walkthrough-form'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Bar } from '@/components/ui/bar'
import { Ring } from '@/components/ui/ring'
import { ROW_EDGE } from '@/components/ui/status-chip'
import { CARD, CARD_BODY, CARD_ROW, CARD_ROWS, StudioCard, TOUCH } from '@/components/ui/studio-page'
import { Textarea } from '@/components/ui/textarea'
import {
  arizonaDay, closeoutKey, closeoutReadiness, closeoutReady, closeoutRows, completeJob, defaultWarrantyStart, fetchCloseout, formatDay, markNotNeeded,
  removeSignoff, signOff, signedWhen, warrantyEnds, type CloseoutRowKind, type Signoff,
} from '@/lib/closeout'
import { deviceKeys, expectedDevices, fetchJobDevices } from '@/lib/devices'
import { profilesQuery } from '@/lib/job-common'
import type { PinTone } from '@/lib/plans'
import { jobFilesKey, uploadJobFile } from '@/lib/job-files'
import { officeHomeKey } from '@/lib/home'
import { jobKey } from '@/lib/jobs'
import { createClient } from '@/lib/supabase/client'
import { fetchTasks, TASK_STATUSES, tasksKey } from '@/lib/tasks'
import { localToday } from '@/lib/tech'

type Skippable = 'as_builts' | 'test_aim' | 'walkthrough'
const SKIP_LABEL: Record<Skippable, string> = { as_builts: 'As-builts', test_aim: 'Test and aim', walkthrough: 'Customer walkthrough' }

// The office's Closeout: Readiness (ring, bars, open problems, Complete job), the checklist and sign-offs, the turnover
// package (as-builts, device schedule) and the punch list. `propertyId` (the job's site) feeds the devices bar and the
// schedule link; `openProblems` the alert.
export function CloseoutTab({ jobId, propertyId = null, openProblems = 0 }: { jobId: string; propertyId?: string | null; openProblems?: number }) {
  const uid = useId()
  const queryClient = useQueryClient()
  const key = closeoutKey(jobId)
  // A signature link works for 10 minutes; re-read every 5, as the Files tab does.
  const load = useQuery({ queryKey: key, queryFn: () => fetchCloseout(createClient(), jobId), staleTime: 5 * 60_000, refetchInterval: 5 * 60_000 })
  const tasks = useQuery({ queryKey: tasksKey(jobId), queryFn: () => fetchTasks(createClient(), jobId) })
  const { data: profiles } = useQuery(profilesQuery)
  const { data: me } = useQuery({ queryKey: ['me'], staleTime: Infinity, queryFn: async () => (await createClient().auth.getClaims()).data?.claims.sub ?? '' })
  const devices = useQuery({ queryKey: deviceKeys.job(jobId), enabled: !!propertyId, queryFn: () => fetchJobDevices(createClient(), jobId, propertyId!) })
  const [adding, setAdding] = useState(false)   // phones: the punch form opens from + Add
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
  if (!data) return load.isError ? <LoadError what="the closeout" onRetry={() => load.refetch()} /> : <p className="text-sm text-ink-muted">Loading…</p>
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
    if (kind === 'punch') { setAdding(true); setTimeout(() => punchInput.current?.querySelector('input')?.focus()) }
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

  const exp = devices.data ? expectedDevices(devices.data.materials, devices.data.slots, devices.data.devices, jobId) : null
  const readiness = closeoutReadiness(data, exp)
  const tone = (status: string): PinTone => ({ todo: 'todo', scheduled: 'scheduled', in_progress: 'prog', blocked: 'block', review: 'review', done: 'done' } as const)[status as 'todo'] ?? 'todo'
  const doc = (kind: string, title: ReactNode, sub: ReactNode) => (
    <>
      <span aria-hidden className="grid h-[34px] w-7 shrink-0 place-items-center rounded-[4px] border border-line bg-sunken font-mono text-[10px] font-semibold text-ink2">{kind}</span>
      <span className="flex min-w-0 flex-1 flex-col break-words">{title}<small className="text-xs text-ink-muted max-md:text-base">{sub}</small></span>
    </>
  )
  const bar = (label: string, value: string, n: number, of: number, colour: string, words: string) => (
    <div>
      <div className="flex justify-between gap-2"><span>{label}</span><b className="font-semibold tabular-nums">{value}</b></div>
      <Bar className="mt-1" value={n} max={of} colour={colour} label={words} />
    </div>
  )

  return (
    <div className="@container flex flex-col gap-4 text-sm">
      {job.status === 'complete' && job.completed_at && (
        <p role="status" className={`${CARD} border-l-[3px] border-l-status-done py-3`}>
          Completed {formatDay(arizonaDay(job.completed_at))} by {name(job.completed_by) || 'the office'}
          {job.warranty_start && <> · Warranty {formatDay(job.warranty_start)} to {formatDay(warrantyEnds(job.warranty_start, job.warranty_months))}</>}
        </p>
      )}
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-lg font-semibold tracking-[-.01em] text-ink">Closeout</h2>
        {job.warranty_months && <span className="text-xs font-semibold tracking-[.06em] text-ink-muted uppercase max-md:text-base">Warranty {job.warranty_months} months</span>}
      </div>

      {/* Three columns from 1100 px of content (a Surface), two from 672 (the right column's cards go under both), else one. */}
      <div className="grid items-start gap-4 @2xl:grid-cols-[260px_minmax(0,1fr)] @min-[1100px]:grid-cols-[280px_minmax(0,1fr)_300px]">
        <StudioCard as="div" title="Readiness">
          <div className="flex flex-col items-center gap-3.5 px-4 py-5">
            <Ring size={150} pct={readiness.pct} value={`${readiness.pct}%`} caption={`${readiness.done} of ${readiness.total} ready`} label={`Closeout ${readiness.done} of ${readiness.total} ready`} />
            <div className="flex w-full flex-col gap-2.5 text-[13px] max-md:text-base">
              {readiness.devices && bar('Devices recorded', `${readiness.devices.recorded} / ${readiness.devices.expected}`, readiness.devices.recorded, readiness.devices.expected,
                'var(--status-done)', `${readiness.devices.recorded} of ${readiness.devices.expected} devices recorded`)}
              {bar('Punch items', readiness.punch.total ? `${readiness.punch.open} open` : 'None', readiness.punch.total - readiness.punch.open, readiness.punch.total,
                readiness.punch.open ? 'var(--status-prog)' : 'var(--status-done)', `${readiness.punch.total - readiness.punch.open} of ${readiness.punch.total} punch items done`)}
            </div>
            {openProblems > 0 && (
              <div role="note" className="flex w-full items-start gap-2.5 rounded-[10px] border border-[#f6c4cb] bg-red-50 px-3.5 py-2.5 text-[13px] text-[#7d1220] max-md:text-base">
                <Zap aria-hidden className="mt-0.5 size-4 shrink-0 text-brand-red" />
                <Link href={`/jobs/${jobId}?tab=roadblocks`} className="underline underline-offset-4 pointer-coarse:min-h-11">{openProblems} open problem{openProblems === 1 ? '' : 's'} on this job</Link>
              </div>
            )}
            {job.status !== 'complete' && (
              <div className="flex w-full flex-col gap-1">
                <Button className={`w-full ${TOUCH}`} disabled={!active || !ready} onClick={() => { setStart(defaultWarrantyStart(data, localToday())); setMonths('12'); complete.reset(); setCompleting(true) }}>
                  Complete job
                </Button>
                {active && !ready && <p className="text-center text-ink-muted max-md:text-base">Finish the checklist first</p>}
              </div>
            )}
          </div>
        </StudioCard>

        <div className="flex min-w-0 flex-col gap-4">
          <StudioCard as="div" title="Checklist" actions={<span className="text-ink-muted tabular-nums">{readiness.done} of {readiness.total}</span>}>
            <CloseoutChecklist data={data} onAction={active ? act : undefined} className="rounded-none border-0 divide-line2" />
          </StudioCard>

          <StudioCard title="Sign-offs">
            <div className={CARD_ROWS}>
              <div className={`${CARD_ROW} flex-col items-start gap-1`}>
                <h3 className="font-semibold text-ink">Test and aim</h3>
                {(() => {
                  const s = signoff('test_aim')
                  if (s) return <div className="flex flex-wrap items-center gap-2">{s.not_needed ? skippedLine(s) : <p>{rows[2].detail}</p>}{removeButton(s)}</div>
                  return (
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-ink-muted">Not signed yet.</p>
                      {active && <Button size="sm" variant="outline" onClick={() => setSigning('test_aim')}>Sign test and aim</Button>}
                      {skipButton('test_aim')}
                    </div>
                  )
                })()}
              </div>
              <div className={`${CARD_ROW} flex-col items-start gap-1`}>
                <h3 className="font-semibold text-ink">Customer walkthrough</h3>
                {(() => {
                  const s = signoff('walkthrough')
                  if (s?.not_needed) return <div className="flex flex-wrap items-center gap-2">{skippedLine(s)}{removeButton(s)}</div>
                  if (s) return (
                    <div className="flex flex-col items-start gap-2">
                      {s.url
                        // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link, not a static asset
                        ? <img src={s.url} alt={`Signature of ${s.signer_name}`} className="h-24 max-w-full rounded-md border border-line bg-white object-contain" />
                        : <p className="text-destructive">Signature image missing. Remove the sign-off and ask the customer to sign again.</p>}
                      <p>{rows[3].detail}</p>
                      {removeButton(s)}
                    </div>
                  )
                  return (
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-ink-muted">Not signed yet.</p>
                      {active && <Button size="sm" variant="outline" onClick={() => setSigning('walkthrough')}>Get customer signature</Button>}
                      {skipButton('walkthrough')}
                    </div>
                  )
                })()}
              </div>
            </div>
          </StudioCard>
        </div>

        <div className="flex min-w-0 flex-col gap-4 @2xl:col-span-2 @min-[1100px]:col-span-1">
          <StudioCard as="div" title="Turnover package" count="auto">
            <section aria-labelledby={`${uid}asb`} className="flex flex-col">
              <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-2">
                <h3 id={`${uid}asb`} className="mr-auto text-[13px] font-semibold text-ink max-md:text-base">As-builts</h3>
                {active && (
                  <>
                    <input ref={upload} type="file" multiple hidden aria-label="Upload as-builts"
                      onChange={(e) => { uploadAsBuilts.mutate([...(e.target.files ?? [])]); e.target.value = '' }} />
                    <Button size="sm" variant="outline" disabled={uploadAsBuilts.isPending} onClick={() => upload.current?.click()}>
                      {uploadAsBuilts.isPending ? 'Uploading…' : 'Upload as-builts'}
                    </Button>
                  </>
                )}
                {skipButton('as_builts')}
              </div>
              {data.asBuilts.length > 0 && (
                <ul className={CARD_ROWS}>
                  {data.asBuilts.map((f) => (
                    <li key={f.id} className="flex items-center gap-2.5 px-4 py-2.5">
                      {doc('PDF', <Link href={`/jobs/${jobId}?tab=files`} className="min-w-0 break-words text-ink underline decoration-line underline-offset-4 hover:decoration-current">{f.file_name}</Link>,
                        `uploaded ${formatDay(arizonaDay(f.created_at))}`)}
                    </li>
                  ))}
                </ul>
              )}
              {signoff('as_builts') && <div className={`${CARD_BODY} flex flex-wrap items-center gap-2 pt-0`}>{skippedLine(signoff('as_builts')!)}{removeButton(signoff('as_builts'))}</div>}
              {data.asBuilts.length === 0 && !signoff('as_builts') && <p className={`${CARD_BODY} pt-0 text-ink-muted`}>No as-builts yet. They are crew-visible prints marked As-built.</p>}
            </section>
            {propertyId && (
              <a href={`/sites/${propertyId}/device-schedule?format=xlsx&job=${jobId}`} className="flex items-center gap-2.5 border-t border-line2 px-4 py-2.5 hover:bg-sunken">
                {doc('XLSX', <span className="font-medium text-ink underline decoration-line underline-offset-4">Device schedule</span>, 'MAC · IP · serial · location')}
              </a>
            )}
          </StudioCard>

          <StudioCard title="Punch list" count={`${punchTasks.filter((t) => t.status !== 'done').length} open`}
            actions={active && !adding && <Button size="sm" variant="outline" className="md:hidden" onClick={() => setAdding(true)}>+ Add</Button>}>
            {active && <div ref={punchInput} className={`${CARD_BODY} border-b border-line2 ${adding ? '' : 'max-md:hidden'}`}><PunchItemForm jobId={jobId} crew={crew} /></div>}
            {punchTasks.length === 0
              ? <p className={`${CARD_BODY} text-ink-muted`}>No punch items.</p>
              : (
                <ul className={CARD_ROWS}>
                  {punchTasks.map((t) => (
                    <li key={t.id} className={`${CARD_ROW} ${ROW_EDGE[tone(t.status)]} flex-col items-start gap-0.5`}>
                      <Link href={`/jobs/${jobId}?tab=tasks`} className="min-w-0 font-semibold break-words text-ink underline decoration-line underline-offset-4 hover:decoration-current">{t.title}</Link>
                      <span className="text-xs text-ink-muted max-md:text-base">
                        {t.assigneeIds.map(name).filter(Boolean).join(', ') || 'Nobody yet'} · {TASK_STATUSES.find((s) => s.id === t.status)?.label}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
          </StudioCard>
        </div>
      </div>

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
              <p className="text-ink-muted">Stays on the job with your name.</p>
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
