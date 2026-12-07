'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { ResolveDialog } from '@/components/roadblock/resolve-dialog'
import { Button } from '@/components/ui/button'
import { TechSheet } from '@/components/tech/ui/sheet'
import { MonoId, StatusChip } from '@/components/ui/status-chip'
import type { Role } from '@/lib/auth'
import { JOB_FILES_BUCKET, jobFilesKey, LINK_SECONDS } from '@/lib/job-files'
import { signedWhen } from '@/lib/closeout'
import { profilesQuery } from '@/lib/job-common'
import { deletePin, fetchPinDetail, pinDetailKey, pinLabel, planPinsKey, pinStatusWord, pinTone, type PlanPin } from '@/lib/plans'
import { createClient } from '@/lib/supabase/client'
import { DeviceCard, DeviceDetails, deviceName, DeviceTitle } from './device-card'
import { KIND_WORD } from './pin-layer'

type PinProps = {
  pin: PlanPin; code: string; sheet?: string; jobId: string; role: Role | null; readOnly: boolean; canMove: boolean
  taskBody?: ReactNode; problemBody?: ReactNode; onMove: () => void; onClose: () => void
}

// An opened pin: what it points at, and Move / Delete for the office, the job's leads or its maker (`canMove`).
// `taskBody` is the caller's view of a task pin (the tech's own task card, or a button to the office task dialog);
// `problemBody` a problem pin's (the tech's: who, when, the reason, its photos and what became of it).
// A bottom sheet on phones, a centred panel from 768 px.
// A field user sees an RFI pin's number, subject and status only; the office gets a link to the RFI. A device pin opens
// the device card (as the takeoff's devices do), `sheet` its sheet number.
export function OpenPin(props: PinProps) {
  const { pin, code, onClose, sheet } = props
  const queryClient = useQueryClient()
  const [resolving, setResolving] = useState(false)
  if (pin.kind === 'device' && pin.device_type) {
    return <DeviceCard device={{ label: pin.label, device_type: pin.device_type, device_style: pin.device_style, note: pin.note }} sheet={sheet} onClose={onClose}><PinDetails {...props} /></DeviceCard>
  }
  if (resolving) return <ResolveDialog roadblock={{ id: pin.roadblock_id!, reason: pin.label }} onClose={() => { setResolving(false); void queryClient.invalidateQueries({ queryKey: planPinsKey(props.jobId) }) }} />
  return (
    <TechSheet open onOpenChange={(o) => { if (!o) onClose() }}
      title={<span className="flex items-center gap-2"><MonoId className="h-7 px-2.5 text-base">{code}</MonoId><span className="min-w-0 truncate">{pinLabel(pin)}</span></span>}>
      <PinDetails {...props} onResolve={() => setResolving(true)} />
    </TechSheet>
  )
}

// The body of an opened pin, without its dialog: in OpenPin, or (`panel`) in the office's Plans details panel, where it
// also shows its head, newest photo, who and when, and its history (fetchPinDetail). `onResolve` (the dialog) swaps the
// sheet for the Resolve dialog; without it the panel opens that dialog over itself. A device pin's dialog shows only the
// actions here (DeviceCard has the rows); the panel shows the rows too.
export function PinDetails({ pin, code, sheet, jobId, role, readOnly, canMove, taskBody, problemBody, onMove, onClose, onResolve, panel = false }: PinProps & {
  onResolve?: () => void; panel?: boolean
}) {
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  const [resolving, setResolving] = useState(false)
  const remove = useMutation({
    mutationFn: () => deletePin(createClient(), pin),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: planPinsKey(jobId) })
      void queryClient.invalidateQueries({ queryKey: jobFilesKey(jobId) })
      toast.success(`${code} deleted.`)
      onClose()
    },
  })
  const kept = { task: 'The task stays.', problem: 'The problem stays.', rfi: 'The RFI stays.', photo: 'The photo goes too.', device: 'Only the marker goes.' }[pin.kind]
  const btn = 'h-11 text-base'
  const actions = canMove && (
    confirming ? (
      <div role="alert" className="flex flex-col gap-2 border-t pt-3">
        <p>Delete {code}? {kept}</p>
        <div className="flex gap-2">
          <Button variant="destructive" className={`${btn} flex-1`} disabled={remove.isPending} onClick={() => remove.mutate()}>{remove.isPending ? 'Deleting…' : 'Delete pin'}</Button>
          <Button variant="outline" className={btn} onClick={() => setConfirming(false)}>Keep it</Button>
        </div>
        {remove.error && <p className="break-words text-destructive">{remove.error.message}</p>}
      </div>
    ) : (
      <div className="flex gap-2 border-t pt-3">
        <Button variant="outline" className={`${btn} flex-1`} onClick={onMove}>Move pin</Button>
        <Button variant="outline" className={`${btn} flex-1 text-destructive`} onClick={() => setConfirming(true)}>Delete pin</Button>
      </div>
    )
  )
  const resolve = onResolve ?? (() => setResolving(true))
  if (pin.kind === 'device' && pin.device_type) {
    if (!panel) return actions || null
    const device = { label: pin.label, device_type: pin.device_type, device_style: pin.device_style, note: pin.note }
    return (
      <section aria-label={deviceName(device)} className="flex flex-col gap-3 text-sm max-md:text-base">
        <h3 className="flex items-start gap-2.5 text-base font-semibold text-ink"><DeviceTitle device={device} /></h3>
        <DeviceDetails device={device} sheet={sheet} />
        {actions}
      </section>
    )
  }
  const body = (
    <>
      {pin.kind === 'task' && taskBody}
      {pin.kind === 'problem' && problemBody}
      {pin.kind === 'problem' && (role === 'office' || role === 'supervisor') && !readOnly && pin.status === 'open' && pin.roadblock_id && (
        <Button className={btn} onClick={resolve}>Resolve</Button>
      )}
      {pin.kind === 'photo' && <Photo fileId={pin.job_file_id} />}
      {pin.kind === 'rfi' && role === 'office' && pin.rfi_id && (
        <Button className={btn} render={<Link href={`/rfis/${pin.rfi_id}`} />}>Open the RFI</Button>
      )}
      {actions}
      {resolving && <ResolveDialog roadblock={{ id: pin.roadblock_id!, reason: pin.label }} onClose={() => { setResolving(false); void queryClient.invalidateQueries({ queryKey: planPinsKey(jobId) }) }} />}
    </>
  )
  if (!panel) {
    return (
      <div className="flex flex-col gap-3 text-base">
        <p className="flex items-center gap-2 text-ink-muted">{KIND_WORD[pin.kind]} <StatusChip tone={pinTone(pin)} className="h-7 px-2.5 text-base">{pinStatusWord(pin)}</StatusChip></p>
        {body}
      </div>
    )
  }
  return (
    <section aria-label={`${code} ${pinLabel(pin)}`} className="flex flex-col gap-3 text-sm max-md:text-base">
      <div className="flex items-center gap-2">
        <MonoId>{code}</MonoId><StatusChip tone={pinTone(pin)}>{pinStatusWord(pin)}</StatusChip>
        <span className="ml-auto text-xs text-ink-muted max-md:text-base">{KIND_WORD[pin.kind]}</span>
      </div>
      <h3 className="text-base font-semibold tracking-[-.01em] break-words text-ink">{pinLabel(pin)}</h3>
      <PinFacts pin={pin} sheet={sheet} />
      <div className="flex flex-col gap-2">{body}</div>
    </section>
  )
}

// The panel's photo (a problem's newest), who and when, and history. Office only; crew-safe tables.
function PinFacts({ pin, sheet }: { pin: PlanPin; sheet?: string }) {
  const { data: profiles } = useQuery(profilesQuery)
  const name = (id: string) => profiles?.find((p) => p.id === id)?.full_name ?? ''
  const detail = useQuery({ queryKey: pinDetailKey(pin.id), enabled: !!profiles, queryFn: () => fetchPinDetail(createClient(), pin, name) })
  const d = detail.data
  const who = pin.kind === 'task' ? 'Assignee' : pin.kind === 'problem' ? 'Raised by' : null
  return (
    <>
      {pin.kind === 'problem' && d?.photo && (
        <figure className="flex flex-col gap-1">
          <Photo fileId={d.photo.id} />
          <figcaption className="text-xs text-ink-muted max-md:text-base">{d.photo.caption}</figcaption>
        </figure>
      )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-3.5 gap-y-1.5 [&_dd]:text-right [&_dd]:font-medium [&_dd]:text-ink [&_dt]:text-ink-muted">
        {who && <><dt>{who}</dt><dd>{d ? d.assignees.join(', ') || 'Nobody yet' : '…'}</dd></>}
        {sheet && <><dt>Sheet</dt><dd className="font-mono">{sheet}</dd></>}
        <dt>Created</dt><dd>{signedWhen(pin.created_at)}</dd>
      </dl>
      {d && d.history.length > 0 && (
        <div className="flex flex-col gap-2">
          <h4 className="text-[11px] font-semibold tracking-[.06em] text-ink-muted uppercase max-md:text-base">History</h4>
          <ul className="flex flex-col gap-2 text-[12.5px] text-ink2 max-md:text-base">
            {d.history.map(([when, text], i) => (
              <li key={i} className="grid grid-cols-[96px_1fr] gap-2"><span className="text-ink-muted tabular-nums">{when}</span><span className="min-w-0 break-words">{text}</span></li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}

// The photo itself, from its signed link (it works for LINK_SECONDS; reopening the pin signs a new one).
function Photo({ fileId }: { fileId: string | null }) {
  const load = useQuery({
    queryKey: ['plan-photo', fileId], enabled: !!fileId, staleTime: (LINK_SECONDS - 60) * 1000,
    queryFn: async () => {
      const db = createClient()
      const { data, error } = await db.from('job_files').select('file_name, storage_path').eq('id', fileId!).maybeSingle()
      if (error) throw error
      if (!data) return null
      const signed = await db.storage.from(JOB_FILES_BUCKET).createSignedUrl(data.storage_path, LINK_SECONDS)
      if (signed.error) throw signed.error
      return { name: data.file_name, url: signed.data.signedUrl }
    },
  })
  if (load.isError) return <p className="text-destructive">The photo could not be loaded.</p>
  if (!load.data) return <p className="text-ink-muted">{load.data === null ? 'This photo is gone.' : 'Loading photo…'}</p>
  return (
    <a href={load.data.url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border">
      {/* eslint-disable-next-line @next/next/no-img-element -- a signed Storage link, not an asset the image loader may fetch */}
      <img src={load.data.url} alt={`Photo ${load.data.name}`} className="max-h-[60dvh] w-full object-contain" />
    </a>
  )
}
