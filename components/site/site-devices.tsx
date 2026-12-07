'use client'

// The office site page's Devices tab: every device at the site, searchable, with warranty and history.
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useState } from 'react'
import { DeviceDialog, type DeviceDialogOpen } from '@/components/site/device-dialog'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { CARD_BODY, EmptyState, StudioCard, TBL, TBL_CELL, TBL_HEAD } from '@/components/ui/studio-page'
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

  if (!load.data) return load.isError ? <LoadError what="the devices" onRetry={() => load.refetch()} /> : <p className="text-sm text-ink-muted max-sm:text-base">Loading…</p>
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

  const th = TBL_HEAD, td = `${TBL_CELL} break-words`
  return (
    <StudioCard title="Devices" count={rows.length} actions={<>
      {(['xlsx', 'pdf'] as const).map((format) => (
        <a key={format} className="inline-flex items-center underline max-sm:text-base pointer-coarse:min-h-11"
          href={`/sites/${propertyId}/device-schedule?${new URLSearchParams({ format, ...(jobFilter ? { job: jobFilter } : {}) })}`}>
          Download schedule ({format === 'xlsx' ? 'Excel' : 'PDF'})
        </a>
      ))}
      <Button size="sm" onClick={() => setOpen({})}>Add device</Button>
    </>}>
      <div className={`${CARD_BODY} flex flex-col gap-2 border-b border-line2`}>
        <Input aria-label="Search devices" placeholder="Search label, serial, MAC, IP, switch…" className="w-full bg-surface sm:w-80 max-sm:h-11 max-sm:text-base pointer-coarse:h-11"
          value={search} onChange={(e) => setSearch(e.target.value)} />
        {jobFilter && (
          <p className="text-sm max-sm:text-base">
            Showing {labelOfJob(jobFilter)} only · <Link className="underline" href={`/sites/${propertyId}?tab=devices`}>Show all</Link>
          </p>
        )}
      </div>
      {rows.length === 0 ? (
        <EmptyState>{devices.length === 0 ? 'No devices are recorded at this site yet.' : 'No device matches.'}</EmptyState>
      ) : (
        <div className="overflow-x-auto">
          <table className={TBL}>
            <thead>
              <tr>
                <th className={th}>Label</th><th className={th}>Type</th><th className={th}>Model</th><th className={th}>Location</th><th className={th}>Serial</th>
                <th className={th}>MAC</th><th className={th}>IP</th><th className={th}>Switch / port</th><th className={th}>Installed</th>
                <th className={th}>Warranty ends</th><th className={th}>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => {
                const ends = warrantyEnds(d, d.item_id ? months.data?.get(d.item_id) ?? null : null)
                return (
                  <tr key={d.id} data-device={d.label}>
                    <td className={`${td} font-mono`}>
                      <button type="button" className="text-left font-semibold underline pointer-coarse:min-h-11" onClick={() => setOpen({ device: d })}>{d.label || 'No label'}</button>
                    </td>
                    <td className={td}>{typeLabel(d)}</td>
                    <td className={td}>{[d.manufacturer, d.model].filter(Boolean).join(' ')}</td>
                    <td className={`${td} min-w-32`}>{d.location}</td>
                    <td className={`${td} font-mono`}>{d.serial}</td>
                    <td className={`${td} font-mono`}>{d.mac?.toUpperCase()}</td>
                    <td className={`${td} font-mono`}>{d.ip}</td>
                    <td className={td}>{switchAt(d)}</td>
                    <td className={`${td} tabular-nums`}>
                      {d.installed_on}
                      {d.job_id && <> · <Link className="underline" href={`/jobs/${d.job_id}`}>{labelOfJob(d.job_id)}</Link></>}
                    </td>
                    <td className={`${td} tabular-nums`}>{ends ? (ends < today ? <span className="text-destructive">Ended {ends}</span> : ends) : ''}</td>
                    <td className={`${td} capitalize`}>{d.status}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {gone.length > 0 && !showGone && (
        <Button variant="ghost" size="sm" className="m-2 self-start" onClick={() => setShowGone(true)}>Show removed ({gone.length})</Button>
      )}
      <DeviceDialog open={open} onClose={() => { setOpen(null); setLinked(null) }} onOpen={setOpen} propertyId={propertyId} customerId={customerId}
        siteDevices={devices} events={events} jobLabel={labelOfJob} personName={personName} />
    </StudioCard>
  )
}
