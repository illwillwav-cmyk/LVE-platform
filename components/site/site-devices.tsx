'use client'

// The office site page's Devices tab: every device at the site, searchable, with warranty and history.
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useState } from 'react'
import { DeviceDialog, type DeviceDialogOpen } from '@/components/site/device-dialog'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DEVICE_TYPES } from '@/lib/device-types'
import { deviceKeys, fetchSiteDevices, warrantyEnds, type Device } from '@/lib/devices'
import { jobLabel, profilesQuery } from '@/lib/job-common'
import { matchesAll } from '@/lib/search'
import { createClient } from '@/lib/supabase/client'
import { localToday } from '@/lib/tech'

type SiteJob = { id: string; job_number: number; phase_no: number | null }

export function SiteDevices({ propertyId, customerId, jobs, jobFilter, deviceId }: { propertyId: string; customerId: string; jobs: SiteJob[]; jobFilter: string | null; deviceId?: string | null }) {
  const load = useQuery({ queryKey: deviceKeys.site(propertyId), queryFn: () => fetchSiteDevices(createClient(), propertyId) })
  const itemIds = [...new Set((load.data?.devices ?? []).map((d) => d.item_id).filter((x): x is string => !!x))].sort()
  const months = useQuery({
    queryKey: [...deviceKeys.site(propertyId), 'warranty', itemIds.join(',')],
    enabled: itemIds.length > 0,
    queryFn: async () => {
      const { data, error } = await createClient().from('items').select('id, warranty_months').in('id', itemIds)
      if (error) throw error
      return new Map(data.map((i) => [i.id, i.warranty_months]))
    },
  })
  const { data: profiles } = useQuery(profilesQuery)
  const [search, setSearch] = useState('')
  const [showGone, setShowGone] = useState(false)
  const [chosen, setOpen] = useState<DeviceDialogOpen | null>(null)
  const [linked, setLinked] = useState(deviceId ?? null)   // ?device=<id> (a site search result) opens that device once

  if (!load.data) return load.isError ? <LoadError what="the devices" onRetry={() => load.refetch()} /> : <p className="text-sm text-muted-foreground">Loading…</p>
  const { devices, events } = load.data
  const byId = new Map(devices.map((d) => [d.id, d]))
  const open = chosen ?? (linked && byId.get(linked) ? { device: byId.get(linked) } : null)
  const jobById = new Map(jobs.map((j) => [j.id, jobLabel(j.job_number, j.phase_no)]))
  const labelOfJob = (jobId: string | null) => (jobId ? jobById.get(jobId) ?? 'another job' : '')
  const personName = (id: string) => profiles?.find((p) => p.id === id)?.full_name ?? ''
  const typeLabel = (d: Device) => DEVICE_TYPES.find((t) => t.id === d.device_type)?.label ?? ''
  const switchAt = (d: Device) => [d.switch_id ? byId.get(d.switch_id)?.label : '', d.switch_port].filter(Boolean).join(' / ')
  const today = localToday()

  const shown = devices
    .filter((d) => !jobFilter || d.job_id === jobFilter)
    .filter((d) => matchesAll([d.label, d.location, d.manufacturer, d.model, d.serial, d.mac, d.ip, switchAt(d), d.cable_id], search))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))
  const active = shown.filter((d) => d.status === 'active')
  const gone = shown.filter((d) => d.status !== 'active')
  const rows = showGone ? [...active, ...gone] : active

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label="Search devices" placeholder="Search label, serial, MAC, IP, switch…" className="min-w-0 flex-1 basis-56"
          value={search} onChange={(e) => setSearch(e.target.value)} />
        <Button onClick={() => setOpen({})}>Add device</Button>
      </div>
      <p className="flex flex-wrap items-center gap-x-4 text-sm">
        {(['xlsx', 'pdf'] as const).map((format) => (
          <a key={format} className="underline" href={`/sites/${propertyId}/device-schedule?${new URLSearchParams({ format, ...(jobFilter ? { job: jobFilter } : {}) })}`}>
            Download schedule ({format === 'xlsx' ? 'Excel' : 'PDF'})
          </a>
        ))}
      </p>
      {jobFilter && (
        <p className="text-sm">
          Showing {labelOfJob(jobFilter)} only · <Link className="underline" href={`/sites/${propertyId}?tab=devices`}>Show all</Link>
        </p>
      )}
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{devices.length === 0 ? 'No devices are recorded at this site yet.' : 'No device matches.'}</p>
      ) : (
        <table className="w-full text-sm max-sm:block sm:[&_td]:px-1.5 sm:[&_th]:px-1.5">
          <thead className="max-sm:hidden">
            <tr className="border-b text-left text-muted-foreground">
              <th className="py-1">Label</th><th>Type</th><th>Model</th><th>Location</th><th>Serial</th><th>MAC</th><th>IP</th>
              <th>Switch / port</th><th>Installed</th><th>Warranty ends</th><th>Status</th>
            </tr>
          </thead>
          <tbody className="max-sm:flex max-sm:flex-col max-sm:gap-2">
            {rows.map((d) => {
              const ends = warrantyEnds(d, d.item_id ? months.data?.get(d.item_id) ?? null : null)
              return (
                <tr key={d.id} data-device={d.label} className="border-b max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-3 max-sm:gap-y-1 max-sm:rounded-md max-sm:border max-sm:p-3 [&>td]:break-words">
                  <td className="py-1 font-mono">
                    <button type="button" className="text-left underline max-sm:inline-block max-sm:py-2" onClick={() => setOpen({ device: d })}>{d.label || 'No label'}</button>
                  </td>
                  <td>{typeLabel(d)}</td>
                  <td>{[d.manufacturer, d.model].filter(Boolean).join(' ')}</td>
                  <td className="max-sm:col-span-2">{d.location}</td>
                  <td className="font-mono">{d.serial}</td>
                  <td className="font-mono">{d.mac?.toUpperCase()}</td>
                  <td className="font-mono">{d.ip}</td>
                  <td>{switchAt(d)}</td>
                  <td className="tabular-nums">
                    {d.installed_on}
                    {d.job_id && <> · <Link className="underline" href={`/jobs/${d.job_id}`}>{labelOfJob(d.job_id)}</Link></>}
                  </td>
                  <td className="tabular-nums">{ends ? (ends < today ? <span className="text-destructive">Ended {ends}</span> : ends) : ''}</td>
                  <td className="capitalize">{d.status}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      {gone.length > 0 && !showGone && (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => setShowGone(true)}>Show removed ({gone.length})</Button>
      )}
      <DeviceDialog open={open} onClose={() => { setOpen(null); setLinked(null) }} onOpen={setOpen} propertyId={propertyId} customerId={customerId}
        siteDevices={devices} events={events} jobLabel={labelOfJob} personName={personName} />
    </div>
  )
}
