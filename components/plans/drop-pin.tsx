'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { CrewTextWarning } from '@/components/crew-text-warning'
import { DeviceIcon } from '@/components/device-icon'
import { photoCount, PhotoInput, tooBig } from '@/components/tech/photo-input'
import { applyPreset, ProblemPresets } from '@/components/tech/problem-presets'
import { Button } from '@/components/ui/button'
import { TechSheet } from '@/components/tech/ui/sheet'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import type { Role } from '@/lib/auth'
import { nextLabel } from '@/lib/devices'
import { jobFilesKey } from '@/lib/job-files'
import { fetchAll } from '@/lib/paging'
import { deviceWord } from '@/lib/plan-devices'
import { dropDevicePin, dropPhotoPin, dropProblemPin, dropTaskPin, planPinsKey, type JobPlansData, type PinAt, type TaskPinInput } from '@/lib/plans'
import { roadblocksKey } from '@/lib/roadblocks'
import { createClient } from '@/lib/supabase/client'
import { TASK_PRIORITIES } from '@/lib/tasks'
import type { DropAt, DropDevice } from './plans-view'

const field = 'h-11 w-full rounded-md border bg-background px-2.5 text-base'

// After a spot is tapped: what the pin points at, saved with the pin in one RPC. Task: the new-task dialog's fields the
// RPC takes (a tech who drops one is assigned to it). Problem: the raise-problem fields, never Material (that comes from
// its request). Photo: the camera or a picture. Device: its type and style were picked before the tap; here its label
// (the next free one suggested) and a note. RFI pins are the office page's (`DropRfi`), so the field never loads RFIs.
export function DropPin({ at, jobId, userId, role, onClose }: {
  at: DropAt & { kind: 'task' | 'problem' | 'photo' | 'device' }; jobId: string; userId: string; role: Role | null; onClose: () => void
}) {
  const queryClient = useQueryClient()
  const where: PinAt = { jobId, sheetId: at.sheet.id, x: at.x, y: at.y }
  const done = (what: string) => {
    void queryClient.invalidateQueries({ queryKey: planPinsKey(jobId) })
    void queryClient.invalidateQueries({ queryKey: ['tasks'] })
    void queryClient.invalidateQueries({ queryKey: ['my'] })   // /my's job and its task list
    void queryClient.invalidateQueries({ queryKey: roadblocksKey })
    void queryClient.invalidateQueries({ queryKey: jobFilesKey(jobId) })
    toast.success(`${what} pinned on ${at.sheet.sheet_number || `page ${at.sheet.page_no}`}.`)
    onClose()
  }
  const title = { task: 'New task pin', problem: 'Report a problem', photo: 'Photo pin', device: 'New device' }[at.kind]
  return (
    <TechSheet open onOpenChange={(o) => { if (!o) onClose() }} title={title}
      subtitle={`On ${at.sheet.sheet_number || `page ${at.sheet.page_no}`}${at.sheet.title ? ` · ${at.sheet.title}` : ''}. Everyone on the job sees it.`}>
      {at.kind === 'task' && <TaskForm where={where} onDone={() => done('Task')} onCancel={onClose} />}
      {at.kind === 'problem' && <ProblemForm where={where} userId={userId} role={role} onDone={() => done('Problem')} onCancel={onClose} />}
      {at.kind === 'photo' && <PhotoForm where={where} userId={userId} onDone={() => done('Photo')} onCancel={onClose} />}
      {at.kind === 'device' && at.device && <DeviceForm where={where} device={at.device} onDone={done} onCancel={onClose} />}
    </TechSheet>
  )
}

function Actions({ busy, label, disabled, onCancel, error }: { busy: boolean; label: string; disabled?: boolean; onCancel: () => void; error?: Error | null }) {
  return (
    <>
      <div className="flex gap-2 pt-1">
        <Button type="submit" className="h-11 flex-1 text-base" disabled={busy || disabled}>{busy ? 'Saving…' : label}</Button>
        <Button type="button" variant="outline" className="h-11 px-4 text-base" onClick={onCancel}>Cancel</Button>
      </div>
      {error && <p role="alert" className="break-words text-destructive">{error.message}</p>}
    </>
  )
}

function Label({ htmlFor, children }: { htmlFor: string; children: ReactNode }) {
  return <label htmlFor={htmlFor} className="font-medium">{children}</label>
}

function TaskForm({ where, onDone, onCancel }: { where: PinAt; onDone: () => void; onCancel: () => void }) {
  const uid = useId()
  const [t, setT] = useState<TaskPinInput>({ title: '', description: '', priority: 'normal', due: '' })
  const save = useMutation({ mutationFn: () => dropTaskPin(createClient(), where, t), onSuccess: onDone })
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <fieldset disabled={save.isPending} className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${uid}title`}>Title</Label>
          <Input id={`${uid}title`} autoFocus className="h-11 md:text-base" value={t.title} placeholder="e.g., Mount & aim 2x dome cameras on Barn 1"
            onChange={(e) => setT({ ...t, title: e.target.value })} />
          <CrewTextWarning text={t.title} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${uid}desc`}>Instructions for tech</Label>
          <Textarea id={`${uid}desc`} rows={3} className="md:text-base" value={t.description} placeholder="Location details, mounting notes, cable labels…"
            onChange={(e) => setT({ ...t, description: e.target.value })} />
          <CrewTextWarning text={t.description} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${uid}prio`}>Priority</Label>
            <select id={`${uid}prio`} className={field} value={t.priority} onChange={(e) => setT({ ...t, priority: e.target.value as TaskPinInput['priority'] })}>
              {TASK_PRIORITIES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${uid}due`}>Due date</Label>
            <input id={`${uid}due`} type="date" className={field} value={t.due} onChange={(e) => setT({ ...t, due: e.target.value })} />
          </div>
        </div>
        <Actions busy={save.isPending} label="Create task" disabled={!t.title.trim()} onCancel={onCancel} error={save.error} />
      </fieldset>
    </form>
  )
}

function ProblemForm({ where, userId, role, onDone, onCancel }: { where: PinAt; userId: string; role: Role | null; onDone: () => void; onCancel: () => void }) {
  const uid = useId()
  const [reason, setReason] = useState('')
  const [kind, setKind] = useState<string | null>(null)
  const [blocks, setBlocks] = useState('')
  const [files, setFiles] = useState<File[]>([])
  // A tech blocks only their own tasks (create_pinned_problem asks); the office and leads any open task on the job.
  const tasks = useQuery({
    queryKey: ['tasks', where.jobId, 'blockable'],
    queryFn: async () => {
      const { data, error } = await createClient().from('tasks').select('id, title, status, task_assignees(user_id)').eq('job_id', where.jobId).neq('status', 'done').order('sort_order')
      if (error) throw error
      return data.filter((t) => role === 'office' || role === 'supervisor' || t.task_assignees.some((a) => a.user_id === userId))
    },
  })
  const save = useMutation({
    mutationFn: () => dropProblemPin(createClient(), userId, where, { reason, taskId: blocks || null, photos: files.filter((f) => !tooBig(f)) }),
    onSuccess: ({ failedPhotos }) => {
      if (failedPhotos.length) toast.error(`Problem sent. ${photoCount(failedPhotos.length)} didn’t upload.`)
      onDone()
    },
  })
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <fieldset disabled={save.isPending} className="flex min-w-0 flex-col gap-2">
        <Label htmlFor={`${uid}why`}>What’s wrong?</Label>
        <ProblemPresets value={kind} onChange={(k) => { setKind(k); setReason((r) => applyPreset(r, k)) }} />
        <Textarea id={`${uid}why`} rows={2} placeholder="Add detail (optional)" value={reason} onChange={(e) => setReason(e.target.value)} aria-describedby={`${uid}hint`} className="md:text-base" />
        <p id={`${uid}hint`} className="text-ink-muted">Visible to the crew and the office</p>
        <CrewTextWarning text={reason} />
        <Label htmlFor={`${uid}task`}>Which task does it block?</Label>
        <select id={`${uid}task`} className={field} value={blocks} onChange={(e) => setBlocks(e.target.value)}>
          <option value="">None, just tell the office</option>
          {(tasks.data ?? []).map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
        </select>
        <PhotoInput files={files} onChange={setFiles} />
        <Actions busy={save.isPending} label="Send" disabled={!reason.trim()} onCancel={onCancel} error={save.error} />
      </fieldset>
    </form>
  )
}

const pick = 'flex h-11 flex-1 cursor-pointer items-center justify-center rounded-lg border px-3 font-medium whitespace-nowrap hover:bg-muted focus-within:ring-3 focus-within:ring-ring/50'

function PhotoForm({ where, userId, onDone, onCancel }: { where: PinAt; userId: string; onDone: () => void; onCancel: () => void }) {
  const [file, setFile] = useState<File | null>(null)
  const save = useMutation({ mutationFn: () => dropPhotoPin(createClient(), userId, where, file!), onSuccess: onDone })
  const take = (e: React.ChangeEvent<HTMLInputElement>) => { setFile(e.target.files?.[0] ?? null); e.target.value = '' }
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <fieldset disabled={save.isPending} className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          {/* `capture` opens the rear camera on a phone; a desktop opens the file picker. */}
          <label className={pick}>Take photo<input type="file" accept="image/*" capture="environment" className="sr-only" onChange={take} /></label>
          <label className={pick}>Choose a picture<input type="file" accept="image/*" className="sr-only" onChange={take} /></label>
        </div>
        {file && <p className="break-all">{file.name}{tooBig(file) && <span className="text-destructive"> · Too big (over 50 MB)</span>}</p>}
        <Actions busy={save.isPending} label="Save photo" disabled={!file || tooBig(file)} onCancel={onCancel} error={save.error} />
      </fieldset>
    </form>
  )
}

// The labels a dropped device must not reuse: the job's registry slots, the takeoff's devices on Plans and its dropped devices.
export function usedDeviceLabels(slots: string[], plans: Pick<JobPlansData, 'pins' | 'devices'> | undefined): string[] {
  return [...slots, ...(plans?.devices ?? []).map((d) => d.label), ...(plans?.pins ?? []).filter((p) => p.kind === 'device').map((p) => p.label)]
}

function DeviceForm({ where, device, onDone, onCancel }: { where: PinAt; device: DropDevice; onDone: (label: string) => void; onCancel: () => void }) {
  const uid = useId()
  const queryClient = useQueryClient()
  const slots = useQuery({
    queryKey: ['device-slot-labels', where.jobId],
    queryFn: () => fetchAll((from, to) => createClient().from('device_slots').select('label').eq('job_id', where.jobId).order('id').range(from, to)),
  })
  const used = usedDeviceLabels((slots.data ?? []).map((r) => r.label), queryClient.getQueryData<JobPlansData>(planPinsKey(where.jobId)))
  const suggested = nextLabel(device.type, used)
  const [label, setLabel] = useState<string | null>(null)   // null: the suggestion
  const [note, setNote] = useState('')
  const input = { ...device, label: label ?? suggested, note }
  const taken = label !== null && used.includes(label.trim().toUpperCase())
  const save = useMutation({ mutationFn: () => dropDevicePin(createClient(), where, input, suggested), onSuccess: () => onDone(input.label.trim().toUpperCase() || suggested) })
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <fieldset disabled={save.isPending} className="flex min-w-0 flex-col gap-3">
        <p className="flex items-center gap-2.5 font-semibold">
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-navy text-white">
            <DeviceIcon type={device.type} style={device.style} size={20} />
          </span>
          {deviceWord({ device_type: device.type, device_style: device.style })}
        </p>
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${uid}label`}>Label</Label>
          <Input id={`${uid}label`} autoFocus autoComplete="off" spellCheck={false} className="h-11 font-mono md:text-base" value={input.label}
            aria-describedby={`${uid}sug`} onChange={(e) => setLabel(e.target.value)} />
          <p id={`${uid}sug`} className="text-sm text-ink-muted">Suggested: {suggested}, the next free one</p>
          {taken && <p role="status" className="text-sm font-medium text-status-block-ink">{label!.trim().toUpperCase()} is already on this job</p>}
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${uid}note`}>Note <span className="font-normal text-ink-muted">(optional)</span></Label>
          <Input id={`${uid}note`} autoComplete="off" className="h-11 md:text-base" value={note} placeholder="e.g., added on site per GC" onChange={(e) => setNote(e.target.value)} />
          <CrewTextWarning text={note} />
        </div>
        <Actions busy={save.isPending} label="Save device" disabled={slots.isPending} onCancel={onCancel} error={save.error} />
      </fieldset>
    </form>
  )
}
