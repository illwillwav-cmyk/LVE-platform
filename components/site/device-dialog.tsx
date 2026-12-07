'use client'

// The office's device dialog on the site Devices tab: every field, its photos and config files, and its history.
import { useMutation, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useSiteInfo } from '@/components/site/site-notes'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Uploading, useUploadProgress } from '@/components/upload-progress'
import { blankDeviceForm, deviceForm, formToInput, type DeviceForm, type DeviceTextField } from '@/lib/device-form'
import { DEVICE_TYPES, type DeviceType } from '@/lib/device-types'
import { addDeviceEvent, markRemoved, nextLabel, saveDevice, switchDefaults, type Device, type DeviceEvent } from '@/lib/devices'
import { normalizeMac } from '@/lib/scan'
import { siteInfoKey, uploadSiteFile } from '@/lib/sites'
import { createClient } from '@/lib/supabase/client'
import { CANCELLED } from '@/lib/upload'

export const EVENT_KINDS: { id: DeviceEvent['kind']; label: string }[] = [
  { id: 'serviced', label: 'Serviced' }, { id: 'config_changed', label: 'Config changed' }, { id: 'rma_sent', label: 'RMA sent' },
  { id: 'rma_back', label: 'RMA back' }, { id: 'replaced', label: 'Replaced' }, { id: 'removed', label: 'Removed' }, { id: 'note', label: 'Note' },
]
const STATUSES: { id: Device['status']; label: string }[] = [{ id: 'active', label: 'Active' }, { id: 'replaced', label: 'Replaced' }, { id: 'removed', label: 'Removed' }]
const select = 'h-8 w-full rounded-lg border border-input bg-transparent px-2 text-sm'
// Copied onto a replacement: where it is and how it is connected, never what makes it unique (serial, MAC).
const KEEP_ON_REPLACE: (keyof DeviceForm)[] = ['device_type', 'label', 'location', 'manufacturer', 'model', 'ip', 'closet', 'switch_id',
  'switch_port', 'patch_panel', 'panel_port', 'cable_id', 'vlan', 'hostname', 'gateway', 'poe', 'nvr_id', 'nvr_channel', 'mount_height',
  'lens', 'door', 'controller_id', 'reader_port']

export type DeviceDialogOpen = { device?: Device; replaces?: Device }

export function DeviceDialog({ open, onClose, ...rest }: {
  open: DeviceDialogOpen | null
  onClose: () => void
  onOpen: (o: DeviceDialogOpen) => void
  propertyId: string
  customerId: string
  siteDevices: Device[]
  events: DeviceEvent[]
  jobLabel: (jobId: string | null) => string
  personName: (id: string) => string
}) {
  const [saving, setSaving] = useState(false)
  return (
    <Dialog open={!!open} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="top-0 right-0 left-auto h-dvh max-h-dvh w-full max-w-full translate-x-0 translate-y-0 content-start overflow-y-auto rounded-none sm:max-w-full md:w-[44rem] md:max-w-[44rem]">
        {/* Keyed so each opening starts from its own form and id. */}
        {open && <Body key={open.device?.id ?? `new:${open.replaces?.id ?? ''}`} {...open} {...rest} onClose={onClose} onSaving={setSaving} />}
      </DialogContent>
    </Dialog>
  )
}

function Body({ device, replaces, propertyId, customerId, siteDevices, events, jobLabel, personName, onClose, onOpen, onSaving }: DeviceDialogOpen & {
  propertyId: string; customerId: string; siteDevices: Device[]; events: DeviceEvent[]
  jobLabel: (jobId: string | null) => string; personName: (id: string) => string
  onClose: () => void; onOpen: (o: DeviceDialogOpen) => void; onSaving: (s: boolean) => void
}) {
  const uid = useId()
  const queryClient = useQueryClient()
  // Made once per opening, kept across failed saves: a retry is one device and one history entry.
  const [id] = useState(() => device?.id ?? crypto.randomUUID())
  const [eventId] = useState(() => crypto.randomUUID())
  const [f, setF] = useState<DeviceForm>(() => {
    if (device) return deviceForm(device)
    if (replaces) {
      const old = deviceForm(replaces)
      return { ...blankDeviceForm(), ...Object.fromEntries(KEEP_ON_REPLACE.map((k) => [k, old[k]])) }
    }
    return blankDeviceForm()
  })
  const [office, setOffice] = useState({ status: device?.status ?? 'active', warranty_ends: device?.warranty_ends ?? '', replaces_id: device?.replaces_id ?? replaces?.id ?? '' })
  const [labelTyped, setLabelTyped] = useState(!!device || !!replaces)
  const [macBad, setMacBad] = useState(false)
  const set = <K extends keyof DeviceForm>(k: K, v: DeviceForm[K]) => setF((o) => ({ ...o, [k]: v }))

  const type = (f.device_type || null) as DeviceType | null
  const others = siteDevices.filter((d) => d.id !== id)
  const activeOfType = (t: DeviceType) => others.filter((d) => d.device_type === t && d.status === 'active')
  const closets = [...new Set(siteDevices.map((d) => d.closet.trim()).filter(Boolean))].sort()
  const defaults = f.switch_id ? switchDefaults(f.switch_id, others) : null
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['devices'] })
    void queryClient.invalidateQueries({ queryKey: siteInfoKey(propertyId) })
  }

  const pickType = (t: DeviceType | '') => setF((o) => ({ ...o, device_type: t, label: labelTyped ? o.label : nextLabel(t || null, others.map((d) => d.label)) }))
  const pickSwitch = (switchId: string) => {
    const d = switchId ? switchDefaults(switchId, others) : null
    setF((o) => ({ ...o, switch_id: switchId, switch_port: o.switch_port || d?.port || '', vlan: o.vlan || (d?.vlan?.toString() ?? '') }))
  }

  const save = useMutation({
    mutationFn: async () => {
      const from = device ?? replaces
      const input = {
        ...formToInput(f), id, property_id: propertyId,
        // a replacement fills the old one's place on its job: the same slot or material line
        job_id: from?.job_id ?? null, job_material_id: from?.job_material_id ?? null, slot_id: from?.slot_id ?? null, item_id: from?.item_id ?? null,
        status: office.status, warranty_ends: office.warranty_ends || null, replaces_id: office.replaces_id || null,
      }
      const db = createClient()
      if (!replaces) return saveDevice(db, input, !device)
      // The old one first, so the new one may take its slot, serial or MAC; put back if the new one is refused.
      const retire = await db.from('devices').update({ status: 'replaced' }).eq('id', replaces.id).select('id')
      if (retire.error) throw retire.error
      let saved: Device
      try { saved = await saveDevice(db, input, true) } catch (e) {
        await db.from('devices').update({ status: replaces.status }).eq('id', replaces.id)
        throw e
      }
      await addDeviceEvent(db, { id: eventId, device_id: replaces.id, job_id: null, kind: 'replaced', body: `Replaced by ${saved.label || 'a new device'}` })
      return saved
    },
    onMutate: () => onSaving(true),
    onSuccess: () => { toast.success(device ? 'Device saved' : replaces ? 'Replacement recorded' : 'Device added'); onClose() },
    onSettled: () => { onSaving(false); refresh() },
  })

  const text = (k: DeviceTextField | 'ip' | 'vlan' | 'gateway' | 'nvr_channel', label: string, extra?: React.ComponentProps<typeof Input>) => (
    <div className="flex flex-col gap-1">
      <label htmlFor={`${uid}${k}`} className="text-sm font-medium">{label}</label>
      <Input id={`${uid}${k}`} value={f[k]} onChange={(e) => set(k, e.target.value)} {...extra} />
    </div>
  )
  const pick = (k: 'switch_id' | 'nvr_id' | 'controller_id', label: string, t: DeviceType, onPick?: (v: string) => void) => (
    <div className="flex flex-col gap-1">
      <label htmlFor={`${uid}${k}`} className="text-sm font-medium">{label}</label>
      <select id={`${uid}${k}`} className={select} value={f[k]} onChange={(e) => (onPick ? onPick(e.target.value) : set(k, e.target.value))}>
        <option value="">Not set</option>
        {activeOfType(t).map((d) => <option key={d.id} value={d.id}>{d.label || d.location}</option>)}
      </select>
    </div>
  )
  const group = (title: string, children: React.ReactNode) => (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </section>
  )

  return (
    <>
      <DialogHeader>
        <DialogTitle>{device ? device.label || 'Device' : replaces ? `Replace ${replaces.label || 'device'}` : 'Add device'}</DialogTitle>
        <DialogDescription>
          {device ? `${DEVICE_TYPES.find((t) => t.id === device.device_type)?.label ?? 'Device'} at this site.`
            : replaces ? 'Record the new device. Its connection is copied from the old one, which is marked replaced.' : 'A device at this site, on no job.'}
        </DialogDescription>
      </DialogHeader>
      <form className="flex min-w-0 flex-col gap-5" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        <fieldset disabled={save.isPending} className="flex min-w-0 flex-col gap-5">
          {group('Device', <>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${uid}type`} className="text-sm font-medium">Type</label>
              <select id={`${uid}type`} className={select} value={f.device_type} onChange={(e) => pickType(e.target.value as DeviceType | '')}>
                <option value="">Not set</option>
                {DEVICE_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${uid}label`} className="text-sm font-medium">Label</label>
              <Input id={`${uid}label`} value={f.label} onChange={(e) => { setLabelTyped(true); set('label', e.target.value) }} />
            </div>
            {text('manufacturer', 'Make')}
            {text('model', 'Model')}
            {text('location', 'Location', { required: true, placeholder: 'Lobby ceiling NE' })}
            {text('serial', 'Serial')}
            <div className="flex flex-col gap-1">
              <label htmlFor={`${uid}mac`} className="text-sm font-medium">MAC</label>
              <Input id={`${uid}mac`} value={f.mac} aria-invalid={macBad || undefined} onChange={(e) => { setMacBad(false); set('mac', e.target.value) }}
                onBlur={() => { if (!f.mac.trim()) return; const m = normalizeMac(f.mac); if (m) set('mac', m); setMacBad(!m) }} />
              {macBad && <p className="text-xs text-destructive">That MAC address isn&apos;t valid. Use 12 letters and numbers, like 00:40:8C:12:34:56.</p>}
            </div>
            {text('ip', 'IP', { placeholder: '10.0.20.31/24' })}
            {text('firmware', 'Firmware')}
          </>)}
          {group('Connection', <>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${uid}closet`} className="text-sm font-medium">Closet</label>
              <Input id={`${uid}closet`} value={f.closet} list={`${uid}closets`} onChange={(e) => set('closet', e.target.value)} />
              <datalist id={`${uid}closets`}>{closets.map((c) => <option key={c} value={c} />)}</datalist>
            </div>
            {pick('switch_id', 'Switch', 'poe_switch', pickSwitch)}
            <div className="flex flex-col gap-1">
              <label htmlFor={`${uid}port`} className="text-sm font-medium">Port</label>
              <Input id={`${uid}port`} value={f.switch_port} onChange={(e) => set('switch_port', e.target.value)} />
              {defaults?.port ? <p className="text-xs text-ink-muted">Next free port: {defaults.port}</p> : null}
            </div>
            {text('vlan', 'VLAN', { inputMode: 'numeric' })}
            {text('patch_panel', 'Patch panel')}
            {text('panel_port', 'Panel port')}
            {text('cable_id', 'Cable ID')}
            {text('hostname', 'Hostname')}
            {text('gateway', 'Gateway')}
            <div className="flex flex-col gap-1">
              <label htmlFor={`${uid}poe`} className="text-sm font-medium">PoE</label>
              <select id={`${uid}poe`} className={select} value={f.poe} onChange={(e) => set('poe', e.target.value as DeviceForm['poe'])}>
                <option value="">Not set</option><option value="yes">Yes</option><option value="no">No</option>
              </select>
            </div>
            {type === 'camera' && <>
              {pick('nvr_id', 'NVR', 'nvr')}
              {text('nvr_channel', 'Channel', { inputMode: 'numeric' })}
              {text('mount_height', 'Mount height')}
              {text('lens', 'Lens')}
            </>}
            {type === 'card_reader' && <>
              {text('door', 'Door')}
              {pick('controller_id', 'Controller', 'access_controller')}
              {text('reader_port', 'Reader port')}
            </>}
          </>)}
          {group('Office', <>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${uid}status`} className="text-sm font-medium">Status</label>
              <select id={`${uid}status`} className={select} value={office.status} onChange={(e) => setOffice((o) => ({ ...o, status: e.target.value as Device['status'] }))}>
                {STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${uid}warranty`} className="text-sm font-medium">Warranty ends</label>
              <Input id={`${uid}warranty`} type="date" value={office.warranty_ends} onChange={(e) => setOffice((o) => ({ ...o, warranty_ends: e.target.value }))} />
              <p className="text-xs text-ink-muted">Empty: install date plus the item&apos;s warranty months</p>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${uid}replaces`} className="text-sm font-medium">Replaces</label>
              <select id={`${uid}replaces`} className={select} value={office.replaces_id} onChange={(e) => setOffice((o) => ({ ...o, replaces_id: e.target.value }))}>
                <option value="">Nothing</option>
                {others.map((d) => <option key={d.id} value={d.id}>{d.label || d.location}</option>)}
              </select>
            </div>
            {text('login_ref', 'Where the login is kept', { autoComplete: 'off', placeholder: 'Never type a password here' })}
            {device && <Link href={`/sites/${propertyId}?tab=logins&device=${device.id}`} className="inline-flex h-11 items-center self-start underline">Login for this device</Link>}
          </>)}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <label htmlFor={`${uid}config`} className="text-sm font-medium">Config notes</label>
              <Textarea id={`${uid}config`} value={f.config_notes} onChange={(e) => set('config_notes', e.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${uid}notes`} className="text-sm font-medium">Notes</label>
              <Textarea id={`${uid}notes`} value={f.notes} onChange={(e) => set('notes', e.target.value)} />
            </div>
          </div>
        </fieldset>
        {save.isError && <p role="alert" className="text-sm text-destructive">{save.error.message}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save device'}</Button>
        </DialogFooter>
      </form>
      {device && <>
        <DeviceFiles device={device} customerId={customerId} />
        <DeviceHistory device={device} events={events.filter((e) => e.device_id === device.id)} jobLabel={jobLabel} personName={personName} onAdded={refresh} />
        <DeviceActions device={device} onReplace={() => onOpen({ replaces: device })} onDone={() => { refresh(); onClose() }} />
      </>}
    </>
  )
}

function DeviceFiles({ device, customerId }: { device: Device; customerId: string }) {
  const queryClient = useQueryClient()
  const info = useSiteInfo(device.property_id, true, customerId)
  const photo = useRef<HTMLInputElement>(null)
  const config = useRef<HTMLInputElement>(null)
  const files = (info.data?.files ?? []).filter((f) => f.device_id === device.id)
  const progress = useUploadProgress()
  const upload = useMutation({
    mutationFn: (u: { kind: 'crew' | 'office'; file: File }) => uploadSiteFile(createClient(), { propertyId: device.property_id, deviceId: device.id, ...u,
      onProgress: progress.track(u.file), signal: progress.signal() }),
    onError: (error, u) => void (error.message !== CANCELLED && toast.error(`Could not upload ${u.file.name}: ${error.message}`)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: siteInfoKey(device.property_id) }),
  })
  const send = (kind: 'crew' | 'office') => (e: React.ChangeEvent<HTMLInputElement>) => {
    for (const file of e.target.files ?? []) upload.mutate({ kind, file })
    e.target.value = ''
  }
  return (
    <section className="flex flex-col gap-2 border-t pt-4" aria-labelledby={`files-${device.id}`}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={`files-${device.id}`} className="font-medium">Photos and files</h3>
        <input ref={photo} type="file" accept="image/*" multiple hidden aria-label="Add photo" onChange={send('crew')} />
        <input ref={config} type="file" multiple hidden aria-label="Add config file" onChange={send('office')} />
        <Button size="sm" variant="outline" className="ml-auto" onClick={() => photo.current?.click()}>Add photo</Button>
        <Button size="sm" variant="outline" onClick={() => config.current?.click()}>Add config file</Button>
      </div>
      <p className="text-xs text-ink-muted">Photos are crew files; config files are office only.</p>
      {upload.isPending && <p className="text-sm"><Uploading percent={progress.percent(upload.variables.file)} /></p>}
      {files.length === 0 ? <p className="text-sm text-ink-muted">No photos or files yet.</p> : (
        <ul className="flex flex-col text-sm">
          {files.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-x-3 border-b py-1.5">
              {f.url ? <a className="min-w-0 flex-1 break-all underline" href={f.url} target="_blank" rel="noreferrer">{f.file_name}</a>
                : <span className="min-w-0 flex-1 break-all text-ink-muted">{f.file_name} (not available)</span>}
              <span className="text-ink-muted">{f.kind === 'crew' ? 'Crew' : 'Office'}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function DeviceHistory({ device, events, jobLabel, personName, onAdded }: {
  device: Device; events: DeviceEvent[]; jobLabel: (jobId: string | null) => string; personName: (id: string) => string; onAdded: () => void
}) {
  const uid = useId()
  const [id, setId] = useState(() => crypto.randomUUID())
  const [kind, setKind] = useState<DeviceEvent['kind']>('serviced')
  const [day, setDay] = useState('')
  const [body, setBody] = useState('')
  const add = useMutation({
    mutationFn: () => addDeviceEvent(createClient(), { id, device_id: device.id, job_id: null, kind, body, ...(day ? { happened_on: day } : {}) }),
    onSuccess: () => { setId(crypto.randomUUID()); setBody(''); setDay(''); onAdded() },
  })
  const kindLabel = (k: DeviceEvent['kind']) => EVENT_KINDS.find((x) => x.id === k)?.label ?? k
  const installed = [`Installed ${device.installed_on}`, personName(device.installed_by) && `by ${personName(device.installed_by)}`,
    device.job_id && `on ${jobLabel(device.job_id)}`].filter(Boolean).join(' ')
  return (
    <section className="flex flex-col gap-2 border-t pt-4" aria-labelledby={`history-${device.id}`}>
      <h3 id={`history-${device.id}`} className="font-medium">History</h3>
      <ul className="flex flex-col gap-1 text-sm">
        {events.map((e) => (
          <li key={e.id} className="break-words">
            <span className="text-ink-muted tabular-nums">{e.happened_on}</span> {kindLabel(e.kind)}{e.body ? ` · ${e.body}` : ''}
            {e.author_name ? <span className="text-ink-muted"> ({e.author_name})</span> : null}
          </li>
        ))}
        <li className="break-words text-ink-muted">{installed}</li>
      </ul>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); add.mutate() }}>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${uid}kind`} className="text-sm font-medium">Kind</label>
          <select id={`${uid}kind`} className={select} value={kind} onChange={(e) => setKind(e.target.value as DeviceEvent['kind'])}>
            {EVENT_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${uid}day`} className="text-sm font-medium">Date</label>
          <Input id={`${uid}day`} type="date" value={day} onChange={(e) => setDay(e.target.value)} />
        </div>
        <div className="flex min-w-40 flex-1 flex-col gap-1">
          <label htmlFor={`${uid}body`} className="text-sm font-medium">What happened</label>
          <Input id={`${uid}body`} value={body} onChange={(e) => setBody(e.target.value)} />
        </div>
        <Button type="submit" size="sm" disabled={add.isPending}>Add entry</Button>
      </form>
      {add.isError && <p role="alert" className="text-sm text-destructive">{add.error.message}</p>}
    </section>
  )
}

function DeviceActions({ device, onReplace, onDone }: { device: Device; onReplace: () => void; onDone: () => void }) {
  const [removedEventId] = useState(() => crypto.randomUUID())
  const remove = useMutation({
    mutationFn: () => markRemoved(createClient(), device.id, removedEventId),
    onSuccess: onDone,
    onError: (e) => void toast.error(`Could not mark it removed: ${e.message}`),
  })
  const del = useMutation({
    mutationFn: async () => {
      const { error } = await createClient().from('devices').delete().eq('id', device.id)
      if (error) throw error
    },
    onSuccess: onDone,
    onError: (e) => void toast.error(`Could not delete it: ${e.message}`),
  })
  const name = device.label || 'this device'
  return (
    <div className="flex flex-wrap gap-2 border-t pt-4">
      {device.status === 'active' && <>
        <Button variant="outline" onClick={onReplace}>Mark replaced</Button>
        <Button variant="outline" disabled={remove.isPending} onClick={() => remove.mutate()}>Mark removed</Button>
      </>}
      <Button variant="destructive" className="ml-auto" disabled={del.isPending}
        onClick={() => confirm(`Delete ${name}? Its history goes too; its photos stay on the site's Files tab.`) && del.mutate()}>
        Delete device
      </Button>
    </div>
  )
}
