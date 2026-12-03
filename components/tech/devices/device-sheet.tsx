'use client'

// Crew-safe: record or edit one device. No money anywhere; imports device rules, site uploads and UI only.
import { useMutation } from '@tanstack/react-query'
import Link from 'next/link'
import { useId, useRef, useState } from 'react'
import { PhotoInput, tooBig } from '@/components/tech/photo-input'
import { ScanButton } from '@/components/tech/scan-button'
import { TechSheet } from '@/components/tech/ui/sheet'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { DEVICE_TYPES, type DeviceType } from '@/lib/device-types'
import { nextLabel, saveDevice, switchDefaults, type Device, type DeviceInput, type ExpectedSlot } from '@/lib/devices'
import { normalizeMac } from '@/lib/scan'
import { blankDeviceForm, deviceForm, formToInput, type DeviceForm as Form, type DeviceTextField } from '@/lib/device-form'
import { uploadSitePhoto } from '@/lib/sites'
import { createClient } from '@/lib/supabase/client'

const NO_CONNECTION: ReadonlySet<DeviceType> = new Set<DeviceType>(['lock_power_supply', 'camera_power_supply', 'ups', 'display'])
const MAC_BAD = 'That MAC address isn\'t valid. Use 12 letters and numbers, like 00:40:8C:12:34:56.'
const field = 'h-11 md:text-base'
const select = 'h-11 w-full rounded-lg border bg-background px-2'

function startForm(slot: ExpectedSlot | undefined, device: Device | undefined, siteDevices: Device[], switchId: string | undefined): Form {
  if (device) return deviceForm(device)
  const type = slot?.deviceType ?? ''
  const d = switchId ? switchDefaults(switchId, siteDevices) : null
  return {
    ...blankDeviceForm(), device_type: type, label: slot?.label || nextLabel(type || null, siteDevices.map((x) => x.label)),
    location: slot?.location ?? '', manufacturer: slot?.manufacturer ?? '', model: slot?.model ?? '',
    switch_id: switchId ?? '', switch_port: d?.port ?? '', vlan: d?.vlan?.toString() ?? '',
  }
}

// Opened by ?sheet=device&slot=<key> or &device=<id>; the parent keys it by that, so each opening gets its own id,
// kept across failed saves: a retry is one device.
export function DeviceSheet({ open, onOpenChange, job, userId, slot, device, siteDevices, switchId, onSaved }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  job: { id: string; property_id: string }
  userId: string
  slot?: ExpectedSlot
  device?: Device
  siteDevices: Device[]
  switchId?: string            // Save and record next: the switch the last device went on
  onSaved: (d: Device, recordNext: boolean) => void
}) {
  const uid = useId()
  const [id] = useState(() => device?.id ?? crypto.randomUUID())
  const [f, setF] = useState<Form>(() => startForm(slot, device, siteDevices, switchId))
  const [typed, setTyped] = useState({ label: !!device, port: !!device, vlan: !!device })
  const [macBad, setMacBad] = useState(false)
  const [missingLocation, setMissingLocation] = useState(false)
  const [photos, setPhotos] = useState<File[]>([])
  const [photoProblem, setPhotoProblem] = useState<string | null>(null)
  const photoIds = useRef(new WeakMap<File, string>())
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((o) => ({ ...o, [k]: v }))

  const fromSlot = !!slot || !!device?.slot_id || !!device?.job_material_id
  const type = (f.device_type || null) as DeviceType | null
  const others = siteDevices.filter((d) => d.id !== id && d.status === 'active')
  const ofType = (t: DeviceType) => others.filter((d) => d.device_type === t)
  const closets = [...new Set(siteDevices.map((d) => d.closet.trim()).filter(Boolean))].sort()
  const defaults = f.switch_id ? switchDefaults(f.switch_id, others) : null

  const pickType = (t: DeviceType | '') => setF((o) => ({
    ...o, device_type: t, label: typed.label ? o.label : nextLabel(t || null, others.map((d) => d.label)),
  }))
  const pickSwitch = (switchId: string) => {
    const d = switchId ? switchDefaults(switchId, others) : null
    setF((o) => ({
      ...o, switch_id: switchId,
      switch_port: typed.port && o.switch_port ? o.switch_port : d?.port ?? '',
      vlan: typed.vlan && o.vlan ? o.vlan : d?.vlan?.toString() ?? '',
    }))
  }

  const save = useMutation({
    mutationFn: async (recordNext: boolean) => {
      if (!f.location.trim()) setMissingLocation(true)
      const fields = formToInput(f)
      if (photos.some(tooBig)) throw new Error('A photo is over 50 MB. Remove it first.')
      const input: DeviceInput = {
        ...fields, id, property_id: device?.property_id ?? job.property_id, job_id: device ? device.job_id : job.id,
        job_material_id: device ? device.job_material_id : slot?.materialId ?? null,
        slot_id: device ? device.slot_id : slot?.slotId ?? null,
        item_id: device ? device.item_id : slot?.itemId ?? null,
      }
      const saved = await saveDevice(createClient(), input, !device)
      // photos after the device: a photo that fails keeps the device saved and stays here for another try
      const failed: File[] = []
      for (const file of photos) {
        let fileId = photoIds.current.get(file)
        if (!fileId) { fileId = crypto.randomUUID(); photoIds.current.set(file, fileId) }
        try { await uploadSitePhoto(createClient(), userId, { propertyId: saved.property_id, file, fileId, deviceId: saved.id }) }
        catch { failed.push(file) }
      }
      return { saved, recordNext, failed }
    },
    onSuccess: ({ saved, recordNext, failed }) => {
      if (failed.length) {
        setPhotos(failed)
        setPhotoProblem('The device is saved, but a photo did not upload. Check your connection and save again.')
        return
      }
      onSaved(saved, recordNext)
    },
  })

  const footer = (
    <div className="flex flex-col gap-2">
      <Button type="button" className="h-12 w-full text-base" disabled={save.isPending} onClick={() => save.mutate(false)}>
        {save.isPending ? 'Saving…' : 'Save device'}
      </Button>
      {slot && !device ? (
        <Button type="button" variant="outline" className="h-11 w-full text-base" disabled={save.isPending} onClick={() => save.mutate(true)}>
          Save and record next
        </Button>
      ) : null}
      {save.isError ? <p role="alert" className="text-destructive">{save.error.message}</p> : null}
      {photoProblem && !save.isPending ? <p role="alert" className="text-destructive">{photoProblem}</p> : null}
    </div>
  )

  const text = (k: DeviceTextField, label: string, extra?: React.ComponentProps<typeof Input>) => (
    <div className="flex flex-col gap-1">
      <label htmlFor={`${uid}${k}`} className="font-medium">{label}</label>
      <Input id={`${uid}${k}`} value={f[k]} onChange={(e) => set(k, e.target.value)} className={field} {...extra} />
    </div>
  )
  const pickDevice = (k: 'switch_id' | 'nvr_id' | 'controller_id', label: string, t: DeviceType, onPick?: (v: string) => void) => (
    <div className="flex flex-col gap-1">
      <label htmlFor={`${uid}${k}`} className="font-medium">{label}</label>
      <select id={`${uid}${k}`} className={select} value={f[k]} onChange={(e) => (onPick ? onPick(e.target.value) : set(k, e.target.value))}>
        <option value="">Not set</option>
        {ofType(t).map((d) => <option key={d.id} value={d.id}>{d.label || d.location}</option>)}
      </select>
    </div>
  )

  return (
    <TechSheet open={open} onOpenChange={onOpenChange} title={device ? `Edit ${device.label || 'device'}` : 'Record device'}
      subtitle={slot ? [slot.manufacturer, slot.model].filter(Boolean).join(' ') || slot.description : undefined} footer={footer}>
      <form className="flex min-w-0 flex-col gap-3 text-base" onSubmit={(e) => { e.preventDefault(); save.mutate(false) }}>
        <fieldset disabled={save.isPending} className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor={`${uid}type`} className="font-medium">Type</label>
            <select id={`${uid}type`} className={select} value={f.device_type} disabled={fromSlot}
              onChange={(e) => pickType(e.target.value as DeviceType | '')}>
              <option value="">Not set</option>
              {DEVICE_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </div>
          {fromSlot ? (
            <div className="flex flex-col gap-1">
              <span className="font-medium">Model</span>
              <p className="break-words text-muted-foreground">{[f.manufacturer, f.model].filter(Boolean).join(' ') || 'Not set'}</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {text('manufacturer', 'Make')}
              {text('model', 'Model')}
            </div>
          )}
          <div className="flex flex-col gap-1">
            <label htmlFor={`${uid}label`} className="font-medium">Label</label>
            <Input id={`${uid}label`} value={f.label} className={field}
              onChange={(e) => { setTyped((t) => ({ ...t, label: true })); set('label', e.target.value) }} />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${uid}location`} className="font-medium">Location</label>
            <Input id={`${uid}location`} value={f.location} className={field} required aria-describedby={`${uid}locationhint`}
              aria-invalid={missingLocation && !f.location.trim()}
              onChange={(e) => set('location', e.target.value)} />
            <p id={`${uid}locationhint`} className={missingLocation && !f.location.trim() ? 'text-destructive' : 'text-muted-foreground'}>
              Say where it is, like Lobby ceiling NE
            </p>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${uid}serial`} className="font-medium">Serial</label>
            <div className="flex min-w-0 gap-2">
              <Input id={`${uid}serial`} value={f.serial} onChange={(e) => set('serial', e.target.value)} className={`${field} min-w-0 flex-1`} autoCapitalize="characters" />
              <ScanButton label="Scan serial" pick="serial" onValue={(v) => set('serial', v)} />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${uid}mac`} className="font-medium">MAC</label>
            <div className="flex min-w-0 gap-2">
              <Input id={`${uid}mac`} value={f.mac} className={`${field} min-w-0 flex-1`} autoCapitalize="characters" aria-invalid={macBad}
                aria-describedby={macBad ? `${uid}macbad` : undefined}
                onChange={(e) => { setMacBad(false); set('mac', e.target.value) }}
                onBlur={() => { if (!f.mac.trim()) return; const m = normalizeMac(f.mac); if (m) set('mac', m); setMacBad(!m) }} />
              <ScanButton label="Scan MAC" pick="mac" onValue={(v) => { setMacBad(false); set('mac', v) }} />
            </div>
            {macBad ? <p id={`${uid}macbad`} className="text-destructive">{MAC_BAD}</p> : null}
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${uid}ip`} className="font-medium">IP</label>
            <Input id={`${uid}ip`} value={f.ip} inputMode="decimal" onChange={(e) => set('ip', e.target.value)} className={field} aria-describedby={`${uid}iphint`} />
            <p id={`${uid}iphint`} className="text-muted-foreground">Add /24 for the subnet</p>
          </div>
          <div className="flex flex-col gap-1">
            <span className="font-medium">Photo</span>
            <PhotoInput files={photos} onChange={setPhotos} />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${uid}notes`} className="font-medium">Notes</label>
            <Textarea id={`${uid}notes`} value={f.notes} onChange={(e) => set('notes', e.target.value)} className="md:text-base" />
          </div>

          <details open={!type || !NO_CONNECTION.has(type)} className="rounded-lg border">
            <summary className="flex h-11 cursor-pointer items-center px-3 font-semibold">Connection</summary>
            <div className="flex flex-col gap-3 px-3 pb-3">
              <div className="flex flex-col gap-1">
                <label htmlFor={`${uid}closet`} className="font-medium">Closet</label>
                <Input id={`${uid}closet`} value={f.closet} list={`${uid}closets`} onChange={(e) => set('closet', e.target.value)} className={field} />
                <datalist id={`${uid}closets`}>{closets.map((c) => <option key={c} value={c} />)}</datalist>
              </div>
              {pickDevice('switch_id', 'Switch', 'poe_switch', pickSwitch)}
              <div className="flex flex-col gap-1">
                <label htmlFor={`${uid}port`} className="font-medium">Port</label>
                <Input id={`${uid}port`} value={f.switch_port} className={field} aria-describedby={`${uid}porthint`}
                  onChange={(e) => { setTyped((t) => ({ ...t, port: true })); set('switch_port', e.target.value) }} />
                {defaults?.port ? <p id={`${uid}porthint`} className="text-muted-foreground">Next free port: {defaults.port}</p> : null}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {text('patch_panel', 'Patch panel')}
                {text('panel_port', 'Panel port')}
              </div>
              {text('cable_id', 'Cable ID')}
              <div className="flex flex-col gap-1">
                <label htmlFor={`${uid}vlan`} className="font-medium">VLAN</label>
                <Input id={`${uid}vlan`} value={f.vlan} inputMode="numeric" className={field}
                  onChange={(e) => { setTyped((t) => ({ ...t, vlan: true })); set('vlan', e.target.value) }} />
              </div>
              {text('hostname', 'Hostname')}
              <div className="flex flex-col gap-1">
                <label htmlFor={`${uid}gateway`} className="font-medium">Gateway</label>
                <Input id={`${uid}gateway`} value={f.gateway} inputMode="decimal" onChange={(e) => set('gateway', e.target.value)} className={field} />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor={`${uid}poe`} className="font-medium">PoE</label>
                <select id={`${uid}poe`} className={select} value={f.poe} onChange={(e) => set('poe', e.target.value as Form['poe'])}>
                  <option value="">Not set</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </select>
              </div>
              {type === 'camera' ? (
                <>
                  {pickDevice('nvr_id', 'NVR', 'nvr')}
                  <div className="flex flex-col gap-1">
                    <label htmlFor={`${uid}channel`} className="font-medium">Channel</label>
                    <Input id={`${uid}channel`} value={f.nvr_channel} inputMode="numeric" onChange={(e) => set('nvr_channel', e.target.value)} className={field} />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {text('mount_height', 'Mount height')}
                    {text('lens', 'Lens')}
                  </div>
                </>
              ) : null}
              {type === 'card_reader' ? (
                <>
                  {text('door', 'Door')}
                  {pickDevice('controller_id', 'Controller', 'access_controller')}
                  {text('reader_port', 'Reader port')}
                </>
              ) : null}
            </div>
          </details>

          <details className="rounded-lg border">
            <summary className="flex h-11 cursor-pointer items-center px-3 font-semibold">More</summary>
            <div className="flex flex-col gap-3 px-3 pb-3">
              {text('firmware', 'Firmware')}
              <div className="flex flex-col gap-1">
                <label htmlFor={`${uid}config`} className="font-medium">Config notes</label>
                <Textarea id={`${uid}config`} value={f.config_notes} onChange={(e) => set('config_notes', e.target.value)} className="md:text-base" />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor={`${uid}login`} className="font-medium">Where the login is kept</label>
                <Input id={`${uid}login`} value={f.login_ref} onChange={(e) => set('login_ref', e.target.value)} className={field}
                  aria-describedby={`${uid}loginhint`} autoComplete="off" />
                <p id={`${uid}loginhint`} className="text-muted-foreground">Never type a password here</p>
              </div>
              {device && (
                <Link href={`/my/jobs/${job.id}?view=site&device=${device.id}`} className="inline-flex h-11 items-center self-start underline">
                  Login for this device
                </Link>
              )}
            </div>
          </details>
        </fieldset>
      </form>
    </TechSheet>
  )
}
