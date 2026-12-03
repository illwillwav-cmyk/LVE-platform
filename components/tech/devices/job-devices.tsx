'use client'

// Crew-safe: the tech job screen's Devices tab. The job's expected devices, what is recorded, and what is already at
// the site. Recording is a nudge only: nothing is blocked by an open slot.
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronRight, Plus } from 'lucide-react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { DeviceSheet } from '@/components/tech/devices/device-sheet'
import { DeviceWizard, type JobDevicesData } from '@/components/tech/devices/device-wizard'
import { TechCard } from '@/components/tech/ui/card'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { deviceKeys, expectedDevices, fetchJobDevices, type Device, type ExpectedGroup } from '@/lib/devices'
import { createClient } from '@/lib/supabase/client'

const SHEET_KEYS = ['sheet', 'slot', 'device', 'switch']

const groupTitle = (g: ExpectedGroup) => {
  const s = g.slots[0]
  return (s && [s.manufacturer, s.model].filter(Boolean).join(' ')) || g.description
}
const last4 = (serial: string) => (serial ? `…${serial.slice(-4)}` : '')

export function JobDevices({ jobId, propertyId, userId }: { jobId: string; propertyId: string | null; userId: string | null }) {
  if (!propertyId) {
    return <TechCard><p className="text-muted-foreground">This job has no site yet. Ask the office to set one.</p></TechCard>
  }
  return <Devices jobId={jobId} propertyId={propertyId} userId={userId} />
}

function Devices({ jobId, propertyId, userId }: { jobId: string; propertyId: string; userId: string | null }) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const queryClient = useQueryClient()
  const load = useQuery({ queryKey: deviceKeys.job(jobId), queryFn: () => fetchJobDevices(createClient(), jobId, propertyId) })

  const go = (params: Record<string, string>, push: boolean) => {
    const next = new URLSearchParams(searchParams.toString())
    for (const k of SHEET_KEYS) next.delete(k)
    for (const [k, v] of Object.entries(params)) next.set(k, v)
    const url = `${pathname}?${next.toString()}`
    if (push) router.push(url, { scroll: false })
    else router.replace(url, { scroll: false })
  }
  const close = () => go({}, false)

  if (!load.data) {
    return load.isError ? <LoadError phone what="the devices" onRetry={() => load.refetch()} /> : <p className="text-muted-foreground">Loading…</p>
  }
  const { groups, extra, atSite, recorded, expected } = expectedDevices(load.data.materials, load.data.slots, load.data.devices, jobId)
  const byId = new Map(load.data.devices.map((d) => [d.id, d]))
  const switchAt = (d: Device) => [d.switch_id ? byId.get(d.switch_id)?.label : '', d.switch_port].filter(Boolean).join(' · ')

  const sheetOpen = searchParams.get('sheet') === 'device'
  const slotKey = searchParams.get('slot')
  const deviceId = searchParams.get('device')
  const slot = slotKey ? groups.flatMap((g) => g.slots).find((s) => s.key === slotKey) : undefined
  const editing = deviceId ? byId.get(deviceId) : undefined
  const canEdit = (d: Device) => d.job_id === jobId

  const onSaved = (saved: Device, recordNext: boolean) => {
    // in the list straight away, so the next slot's port follows this one; the refetch confirms it
    const merged = queryClient.setQueryData<JobDevicesData>(deviceKeys.job(jobId), (old) =>
      old && { ...old, devices: [...old.devices.filter((d) => d.id !== saved.id), saved] })
    void queryClient.invalidateQueries({ queryKey: deviceKeys.job(jobId) })
    void queryClient.invalidateQueries({ queryKey: deviceKeys.site(propertyId) })
    if (recordNext && slotKey && merged) {
      const now = expectedDevices(merged.materials, merged.slots, merged.devices, jobId)
      const group = now.groups.find((g) => g.slots.some((s) => s.key === slotKey))
      const next = group?.slots.find((s) => !s.recorded && s.key !== slotKey)
      if (next) return go({ sheet: 'device', slot: next.key, ...(saved.switch_id ? { switch: saved.switch_id } : {}) }, false)
    }
    close()
  }

  const row = 'flex min-h-11 w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-muted'
  const recordedRow = (d: Device, edit: boolean) => {
    const body = (
      <>
        <span className="min-w-0 flex-1">
          <span className="block font-medium break-words">{d.label || 'No label'} · {d.location}</span>
          <span className="block break-words text-muted-foreground">{[last4(d.serial), switchAt(d)].filter(Boolean).join(' · ') || 'No serial yet'}</span>
        </span>
        {edit ? <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden /> : null}
      </>
    )
    return edit
      ? <button type="button" className={row} onClick={() => go({ sheet: 'device', device: d.id }, true)} aria-label={`Edit ${d.label || d.location}`}>{body}</button>
      : <div className={row}>{body}</div>
  }

  return (
    <div className="flex flex-col gap-4 text-base">
      <Button type="button" className="h-12 w-full gap-1.5 text-base" onClick={() => go({ sheet: 'wizard' }, true)}>
        <Plus className="size-5" aria-hidden />
        Add device
      </Button>
      {expected > 0 ? <p className="text-lg font-semibold">{recorded} of {expected} recorded</p> : null}
      {groups.length === 0 && extra.length === 0 ? (
        <TechCard>
          <p className="text-muted-foreground">
            Nothing on this job&apos;s material list needs recording. Use Add device for anything you install.
          </p>
        </TechCard>
      ) : null}

      {groups.map((g) => {
        const done = g.slots.filter((s) => s.recorded).length
        return (
          <TechCard key={g.materialId ?? `type:${g.deviceType}`} className="flex flex-col gap-2">
            <h2 className="font-semibold break-words">{groupTitle(g)} · {done} of {g.slots.length}</h2>
            {g.onPrints !== null && g.onMaterialList !== null && g.onPrints !== g.onMaterialList ? (
              <p className="text-muted-foreground">{g.onPrints} on the prints · {g.onMaterialList} on the material list</p>
            ) : null}
            <ul className="flex flex-col gap-1">
              {g.slots.map((s) => (
                <li key={s.key}>
                  {s.recorded ? recordedRow(s.recorded, true) : (
                    <div className="flex flex-wrap items-center gap-2 px-2 py-1">
                      <span className="min-w-0 flex-1 basis-32 break-words text-muted-foreground">
                        {[s.label, s.location].filter(Boolean).join(' · ') || 'Not recorded yet'}
                      </span>
                      <Button type="button" variant="outline" className="h-11 px-3 text-base" onClick={() => go({ sheet: 'device', slot: s.key }, true)}>
                        Record device
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </TechCard>
        )
      })}

      {extra.length > 0 ? (
        <TechCard className="flex flex-col gap-2">
          <h2 className="font-semibold">Also recorded on this job</h2>
          <ul className="flex flex-col gap-1">{extra.map((d) => <li key={d.id}>{recordedRow(d, true)}</li>)}</ul>
        </TechCard>
      ) : null}

      {atSite.length > 0 ? (
        <details className="rounded-xl border bg-card">
          <summary className="flex h-12 cursor-pointer list-none items-center justify-between px-4 font-semibold">
            <span>Already at this site ({atSite.length})</span>
            <span aria-hidden className="text-muted-foreground">›</span>
          </summary>
          <ul className="flex flex-col gap-1 px-2 pb-3">
            {atSite.map((d) => (
              <li key={d.id} className="px-2 py-1.5">
                <span className="block font-medium break-words">{d.label || 'No label'} · {d.location}</span>
                <span className="block break-words text-muted-foreground">
                  {[[d.manufacturer, d.model].filter(Boolean).join(' '), d.ip, switchAt(d)].filter(Boolean).join(' · ')}
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {searchParams.get('sheet') === 'wizard' && userId ? (
        <DeviceWizard open onClose={close} jobId={jobId} propertyId={propertyId} userId={userId} data={load.data} />
      ) : null}

      {sheetOpen && userId && (slotKey ? slot && !slot.recorded : deviceId ? editing && canEdit(editing) : true) ? (
        <DeviceSheet
          key={slotKey ?? deviceId ?? 'new'}
          open
          onOpenChange={(o) => { if (!o) close() }}
          job={{ id: jobId, property_id: propertyId }}
          userId={userId}
          slot={slot}
          device={editing}
          siteDevices={load.data.devices}
          switchId={searchParams.get('switch') ?? undefined}
          onSaved={onSaved}
        />
      ) : null}
    </div>
  )
}
