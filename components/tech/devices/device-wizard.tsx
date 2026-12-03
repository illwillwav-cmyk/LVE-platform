'use client'

// Crew-safe: the guided "Add device" slideshow, one question per slide, prefilled from what LVE knows (lib/device-wizard).
// Opened from the tech's Devices tab and from check-out's "Devices today". No money; never a password (login_ref only).
import { useMutation, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useId, useRef, useState } from 'react'
import { PhotoInput, tooBig } from '@/components/tech/photo-input'
import { ScanButton } from '@/components/tech/scan-button'
import { TechSheet } from '@/components/tech/ui/sheet'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { formToInput, type DeviceForm } from '@/lib/device-form'
import { deviceLabel, type DeviceType } from '@/lib/device-types'
import {
  isHeadEnd, lockLine, nextFreeChannel, nextPickLike, onSwitch, QUESTION_FIELDS, questionsFor, wizardStart, wizardTiles,
  type LockAnswers, type Question, type WizardPick,
} from '@/lib/device-wizard'
import { deviceKeys, expectedDevices, fetchJobDevices, nextPort, saveDevice, type Device, type DeviceInput } from '@/lib/devices'
import { normalizeMac } from '@/lib/scan'
import { uploadSitePhoto } from '@/lib/sites'
import { createClient } from '@/lib/supabase/client'

export type JobDevicesData = Awaited<ReturnType<typeof fetchJobDevices>>
type Stage = 'pick' | number | 'review' | 'saved'

const NO_LOCK: LockAnswers = { lock: '', rex: '', dps: '' }
const field = 'h-12 text-base md:text-base'
const select = 'h-12 w-full rounded-lg border bg-background px-2 text-base'
const NETWORK: ReadonlySet<DeviceType> = new Set<DeviceType>(['camera', 'wap', 'poe_switch', 'nvr', 'access_controller', 'intercom', 'display'])

const TITLES: Record<Question, string> = {
  where: 'Where is it?', model: 'Make and model', serial: 'Serial number', mac: 'MAC address', ip: 'IP address',
  nvr: 'NVR and channel', mount: 'Mount height and lens', switch: 'Closet, switch and port', patch: 'Patch panel and cable',
  vlan: 'VLAN', hostname: 'Hostname', door: 'Which door?', controller: 'Controller and reader port',
  lock: 'Lock, REX and door contact', notes: 'Notes', login: 'Where is the login kept?', photo: 'Photo of the install',
}

export function DeviceWizard({ open, onClose, jobId, propertyId, userId, data }: {
  open: boolean
  onClose: () => void
  jobId: string
  propertyId: string
  userId: string
  data: JobDevicesData
}) {
  const uid = useId()
  const queryClient = useQueryClient()
  const [stage, setStage] = useState<Stage>('pick')
  const [pick, setPick] = useState<WizardPick | null>(null)
  const [f, setF] = useState<DeviceForm | null>(null)
  const [lock, setLock] = useState<LockAnswers>(NO_LOCK)
  const [photos, setPhotos] = useState<File[]>([])
  const [problem, setProblem] = useState<string | null>(null)
  // one id per device, kept across failed saves: a retry after a lost reply updates the same device, never a second one
  const [id, setId] = useState(() => crypto.randomUUID())
  const [saved, setSaved] = useState<Device | null>(null)
  const photoIds = useRef(new WeakMap<File, string>())

  const active = data.devices.filter((d) => d.status === 'active' && d.id !== id)
  const { groups } = expectedDevices(data.materials, data.slots, data.devices, jobId)
  const type = (f?.device_type || null) as DeviceType | null
  const questions = questionsFor(type)
  const set = <K extends keyof DeviceForm>(k: K, v: DeviceForm[K]) => setF((o) => o && { ...o, [k]: v })

  const start = (p: WizardPick) => {
    setPick(p); setF(wizardStart(p, data.devices)); setLock(NO_LOCK); setPhotos([]); setProblem(null)
    setId(crypto.randomUUID()); setSaved(null); save.reset(); setStage(0)
  }

  const save = useMutation({
    mutationFn: async () => {
      if (!f) throw new Error('Pick what you installed first.')
      if (photos.some(tooBig)) throw new Error('A photo is over 50 MB. Remove it first.')
      const notes = [f.config_notes, lockLine(lock)].filter(Boolean).join('\n')
      const input: DeviceInput = {
        ...formToInput({ ...f, config_notes: notes }), id, property_id: propertyId, job_id: jobId,
        job_material_id: pick?.slot?.materialId ?? null, slot_id: pick?.slot?.slotId ?? null, item_id: pick?.slot?.itemId ?? null,
      }
      const device = await saveDevice(createClient(), input, true)
      // in the list straight away so the next device's IP, channel and port count this one; the refetch confirms it
      queryClient.setQueryData<JobDevicesData>(deviceKeys.job(jobId), (old) =>
        old && { ...old, devices: [...old.devices.filter((d) => d.id !== device.id), device] })
      void queryClient.invalidateQueries({ queryKey: deviceKeys.job(jobId) })
      void queryClient.invalidateQueries({ queryKey: deviceKeys.site(propertyId) })
      const failed: File[] = []
      for (const file of photos) {
        let fileId = photoIds.current.get(file)
        if (!fileId) { fileId = crypto.randomUUID(); photoIds.current.set(file, fileId) }
        try { await uploadSitePhoto(createClient(), userId, { propertyId, file, fileId, deviceId: device.id }) } catch { failed.push(file) }
      }
      return { device, failed }
    },
    onSuccess: ({ device, failed }) => {
      setSaved(device)
      if (failed.length) {
        setPhotos(failed)
        setProblem('The device is saved, but a photo did not upload. Check your connection and save again.')
        return
      }
      setStage('saved')
    },
  })

  const q = typeof stage === 'number' ? questions[stage] : null
  const whereMissing = !!f && (!f.label.trim() || !f.location.trim())
  const next = () => {
    if (typeof stage !== 'number') return
    setStage(stage + 1 < questions.length ? stage + 1 : 'review')
  }
  const skip = () => {
    if (!q) return
    setF((o) => o && { ...o, ...Object.fromEntries(QUESTION_FIELDS[q].map((k) => [k, ''])) })
    if (q === 'lock') setLock(NO_LOCK)
    if (q === 'photo') setPhotos([])
    next()
  }
  const back = () => {
    if (stage === 'review') setStage(questions.length - 1)
    else if (typeof stage === 'number') setStage(stage === 0 ? 'pick' : stage - 1)
  }

  const big = 'h-12 flex-1 text-base'
  const footer = typeof stage === 'number' ? (
    <div className="flex items-center gap-2">
      <Button type="button" variant="outline" className={big} onClick={back}>Back</Button>
      {q !== 'where' ? <Button type="button" variant="ghost" className="h-12 px-4 text-base" onClick={skip}>Skip</Button> : null}
      <Button type="button" className={big} disabled={q === 'where' && whereMissing} onClick={next}>Next</Button>
    </div>
  ) : stage === 'review' ? (
    <div className="flex flex-col gap-2">
      {save.isError ? <p role="alert" className="text-destructive">{save.error.message}</p> : null}
      {problem && !save.isPending ? <p role="alert" className="text-destructive">{problem}</p> : null}
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" className={big} disabled={save.isPending} onClick={back}>Back</Button>
        <Button type="button" className={big} disabled={save.isPending} onClick={() => { setProblem(null); save.mutate() }}>
          {save.isPending ? 'Saving…' : 'Save device'}
        </Button>
      </div>
    </div>
  ) : undefined

  const subtitle = stage === 'pick' ? 'Step 1: what did you install?'
    : typeof stage === 'number' ? `${deviceLabel(type)} · ${stage + 1} of ${questions.length}`
    : stage === 'review' ? 'Check it, then save' : undefined

  const text = (k: Exclude<keyof DeviceForm, 'device_type' | 'poe'>, label: string, extra?: React.ComponentProps<typeof Input>) => (
    <div className="flex flex-col gap-1">
      <label htmlFor={`${uid}${k}`} className="font-medium">{label}</label>
      <Input id={`${uid}${k}`} value={f?.[k] ?? ''} onChange={(e) => set(k, e.target.value)} className={field} {...extra} />
    </div>
  )
  const pickDevice = (k: 'switch_id' | 'nvr_id' | 'controller_id', label: string, t: DeviceType, onPick: (v: string) => void) => (
    <div className="flex flex-col gap-1">
      <label htmlFor={`${uid}${k}`} className="font-medium">{label}</label>
      <select id={`${uid}${k}`} className={select} value={f?.[k] ?? ''} onChange={(e) => onPick(e.target.value)}>
        <option value="">Not set</option>
        {active.filter((d) => d.device_type === t).map((d) => <option key={d.id} value={d.id}>{d.label || d.location}</option>)}
      </select>
    </div>
  )
  const yesNo = (k: 'rex' | 'dps', label: string) => (
    <div className="flex flex-col gap-1">
      <label htmlFor={`${uid}${k}`} className="font-medium">{label}</label>
      <select id={`${uid}${k}`} className={select} value={lock[k]} onChange={(e) => setLock((o) => ({ ...o, [k]: e.target.value as LockAnswers['rex'] }))}>
        <option value="">Not set</option><option value="yes">Yes</option><option value="no">No</option>
      </select>
    </div>
  )

  const slide = (question: Question) => {
    if (!f) return null
    switch (question) {
      case 'where': return (
        <>
          {text('label', 'Label', { autoFocus: true })}
          {text('location', 'Location', { required: true, 'aria-describedby': `${uid}lochint` })}
          <p id={`${uid}lochint`} className="text-muted-foreground">Say where it is, like Lobby ceiling NE</p>
          {isHeadEnd(type) ? text('closet', 'Closet') : null}
        </>
      )
      case 'model': return <div className="grid grid-cols-2 gap-2">{text('manufacturer', 'Make')}{text('model', 'Model')}</div>
      case 'serial': return (
        <div className="flex min-w-0 gap-2 [&>div:first-child]:min-w-0 [&>div:first-child]:flex-1">
          {text('serial', 'Serial', { autoCapitalize: 'characters' })}
          <div className="self-end"><ScanButton label="Scan serial" pick="serial" onValue={(v) => set('serial', v)} /></div>
        </div>
      )
      case 'mac': return (
        <div className="flex min-w-0 gap-2 [&>div:first-child]:min-w-0 [&>div:first-child]:flex-1">
          {text('mac', 'MAC', { autoCapitalize: 'characters', onBlur: () => { const m = normalizeMac(f.mac); if (m) set('mac', m) } })}
          <div className="self-end"><ScanButton label="Scan MAC" pick="mac" onValue={(v) => set('mac', v)} /></div>
        </div>
      )
      case 'ip': return <>{text('ip', 'IP', { inputMode: 'decimal' })}{text('gateway', 'Gateway', { inputMode: 'decimal' })}<p className="text-muted-foreground">Prefilled with the next free address at this site. Fix it if it&apos;s wrong.</p></>
      case 'nvr': return (
        <>
          {pickDevice('nvr_id', 'NVR', 'nvr', (v) => setF((o) => o && { ...o, nvr_id: v, nvr_channel: v ? nextFreeChannel(v, active) : '' }))}
          {text('nvr_channel', 'Channel', { inputMode: 'numeric' })}
        </>
      )
      case 'mount': return <div className="grid grid-cols-2 gap-2">{text('mount_height', 'Mount height')}{text('lens', 'Lens')}</div>
      case 'switch': return (
        <>
          {text('closet', 'Closet')}
          {pickDevice('switch_id', 'Switch', 'poe_switch', (v) => setF((o) => {
            if (!o) return o
            const sw = v ? onSwitch(v, active) : { port: '', vlan: o.vlan, gateway: o.gateway }
            return { ...o, switch_id: v, switch_port: sw.port, vlan: sw.vlan || o.vlan, gateway: sw.gateway || o.gateway }
          }))}
          {text('switch_port', 'Port')}
        </>
      )
      case 'patch': return <><div className="grid grid-cols-2 gap-2">{text('patch_panel', 'Patch panel')}{text('panel_port', 'Panel port')}</div>{text('cable_id', 'Cable ID')}</>
      case 'vlan': return text('vlan', 'VLAN', { inputMode: 'numeric' })
      case 'hostname': return text('hostname', 'Hostname', { autoCapitalize: 'none' })
      case 'door': return text('door', 'Door')
      case 'controller': return (
        <>
          {pickDevice('controller_id', 'Controller', 'access_controller', (v) => setF((o) => o && {
            ...o, controller_id: v, reader_port: v ? nextPort(active.filter((d) => d.controller_id === v).map((d) => d.reader_port)) : '',
          }))}
          {text('reader_port', 'Reader port')}
        </>
      )
      case 'lock': return (
        <>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${uid}lock`} className="font-medium">Lock type</label>
            <select id={`${uid}lock`} className={select} value={lock.lock} onChange={(e) => setLock((o) => ({ ...o, lock: e.target.value }))}>
              <option value="">Not set</option>
              {['Maglock', 'Electric strike', 'Electrified lever', 'Other'].map((l) => <option key={l}>{l}</option>)}
            </select>
          </div>
          {yesNo('rex', 'REX present')}
          {yesNo('dps', 'Door contact (DPS) present')}
        </>
      )
      case 'notes': return (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${uid}notes`} className="font-medium">{isHeadEnd(type) ? 'Ports or channels, and anything else' : 'Notes'}</label>
          <Textarea id={`${uid}notes`} value={f.notes} onChange={(e) => set('notes', e.target.value)} className="text-base md:text-base" />
        </div>
      )
      case 'login': return (
        <>
          {text('login_ref', 'Where the login is kept', { autoComplete: 'off', 'aria-describedby': `${uid}loginhint` })}
          <p id={`${uid}loginhint`} className="text-muted-foreground">Never type a password here. After saving, add the login itself with Login for this device.</p>
        </>
      )
      case 'photo': return <PhotoInput files={photos} onChange={setPhotos} />
    }
  }

  const review = f ? questions.flatMap((question, i) => {
    const value = question === 'lock' ? lockLine(lock)
      : question === 'photo' ? (photos.length ? `${photos.length} photo${photos.length === 1 ? '' : 's'}` : '')
      : QUESTION_FIELDS[question].map((k) => {
        const v = f[k]
        if (k === 'switch_id' || k === 'nvr_id' || k === 'controller_id') return active.find((d) => d.id === v)?.label ?? ''
        return v
      }).filter(Boolean).join(' · ')
    return [{ question, i, value }]
  }) : []

  return (
    <TechSheet open={open} onOpenChange={(o) => { if (!o && !save.isPending) onClose() }} title="Add device" subtitle={subtitle} footer={footer}>
      <div className="flex min-w-0 flex-col gap-4 text-base">
        {stage === 'pick' ? (
          <>
            <h2 className="text-xl font-semibold">What did you install?</h2>
            <ul className="grid grid-cols-1 gap-2 min-[480px]:grid-cols-2">
              {wizardTiles(groups).map((t) => (
                <li key={t.key}>
                  <button type="button" onClick={() => start(t.pick)}
                    className="flex min-h-14 w-full flex-col justify-center rounded-xl border bg-card px-4 py-2 text-left hover:bg-muted">
                    <span className="font-semibold break-words">{t.title}</span>
                    {t.detail ? <span className="text-muted-foreground break-words">{t.detail}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : null}

        {q ? (
          <form className="flex min-w-0 flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (!(q === 'where' && whereMissing)) next() }}>
            <h2 className="text-xl font-semibold">{TITLES[q]}</h2>
            {slide(q)}
            {q === 'where' && whereMissing ? <p className="text-muted-foreground">Label and location are needed. Everything else can be skipped.</p> : null}
            <button type="submit" hidden aria-hidden tabIndex={-1} />
          </form>
        ) : null}

        {stage === 'review' && f ? (
          <>
            <h2 className="text-xl font-semibold">{f.label || deviceLabel(type)}</h2>
            <dl className="flex flex-col divide-y">
              {review.map((r) => (
                <div key={r.question} className="flex min-w-0 items-center gap-2 py-2">
                  <div className="min-w-0 flex-1">
                    <dt className="text-muted-foreground">{TITLES[r.question]}</dt>
                    <dd className="break-words">{r.value || 'Skipped'}</dd>
                  </div>
                  <Button type="button" variant="ghost" className="h-11 px-3 text-base" disabled={save.isPending}
                    aria-label={`Change ${TITLES[r.question]}`} onClick={() => setStage(r.i)}>Change</Button>
                </div>
              ))}
            </dl>
          </>
        ) : null}

        {stage === 'saved' && saved ? (
          <div className="flex flex-col gap-3">
            <h2 className="text-xl font-semibold" role="status">{saved.label || deviceLabel(type)} saved</h2>
            <p className="text-muted-foreground break-words">{[saved.location, saved.ip].filter(Boolean).join(' · ')}</p>
            <Button type="button" className="h-12 w-full text-base"
              onClick={() => start(nextPickLike(saved, expectedDevices(data.materials, data.slots, data.devices, jobId).groups))}>
              Add another like this
            </Button>
            <Button type="button" variant="outline" className="h-12 w-full text-base" onClick={() => { setSaved(null); setStage('pick') }}>
              Add a different device
            </Button>
            <Button type="button" variant="ghost" className="h-12 w-full text-base" onClick={onClose}>Done</Button>
            {saved.device_type && NETWORK.has(saved.device_type) ? (
              <Link href={`/my/jobs/${jobId}?view=site&device=${saved.id}`} className="inline-flex h-11 items-center self-start underline">
                Login for this device
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>
    </TechSheet>
  )
}
