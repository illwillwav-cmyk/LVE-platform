'use client'

// The office job page's Devices & cable: the device schedule per system, the job's devices with where they are wired,
// and the closets with their switches' PoE. Read only except through the site's device dialog. No money: items are read
// for poe_watts and poe_draw_w only.
import { useQuery } from '@tanstack/react-query'
import { cn } from 'cn'
import { Cable, Download, Server } from 'lucide-react'
import { Fragment, useState } from 'react'
import { DeviceIcon } from '@/components/device-icon'
import { JobDevicesLine } from '@/components/job/job-devices-line'
import { LoadError } from '@/components/load-error'
import { DeviceDialog, type DeviceDialogOpen } from '@/components/site/device-dialog'
import { Bar } from '@/components/ui/bar'
import { Button } from '@/components/ui/button'
import { StatusChip } from '@/components/ui/status-chip'
import {
  CARD_BODY, CARD_ROWS, CELL_SUB, CHIP_BAR, CHIP_COUNT, CHIP_FILTER, EmptyState, StudioCard, TBL, TBL_CELL, TBL_HEAD, TOUCH,
} from '@/components/ui/studio-page'
import type { Database } from '@/lib/database.types'
import { deviceLabel } from '@/lib/device-types'
import { deviceKeys, expectedDevices, fetchJobDevices, fetchSiteDevices } from '@/lib/devices'
import { jobLabel, profilesQuery } from '@/lib/job-common'
import { officeDevices, SYSTEMS, type DeviceRow, type System } from '@/lib/job-devices-office'
import { createClient } from '@/lib/supabase/client'

type Job = Pick<Database['public']['Tables']['jobs']['Row'], 'id' | 'status' | 'property_id' | 'customer_id' | 'estimate_id' | 'baseline_version_id' | 'job_number' | 'phase_no'>
type Filter = 'all' | 'missing' | System

const TONE = { ok: 'var(--navy)', warn: 'var(--status-prog)', over: 'var(--status-block)' } as const
const word = (r: DeviceRow) => (r.type ? deviceLabel(r.type) : 'Device')

export function DevicesTab({ job }: { job: Job }) {
  const propertyId = job.property_id
  const load = useQuery({
    queryKey: [...deviceKeys.job(job.id), 'office-devices'], enabled: !!propertyId,
    queryFn: async () => {
      const db = createClient()
      const [jd, cable] = await Promise.all([
        fetchJobDevices(db, job.id, propertyId!),
        db.from('job_materials').select('id, description, cable_kind, quantity, unit').eq('job_id', job.id).not('cable_kind', 'is', null).order('sort_order'),
      ])
      if (cable.error) throw cable.error
      const itemIds = [...new Set(jd.devices.map((d) => d.item_id).filter((x): x is string => !!x))]
      const poe = itemIds.length ? await db.from('items').select('id, poe_watts, poe_draw_w').in('id', itemIds) : { data: [], error: null }
      if (poe.error) throw poe.error
      return { ...jd, cable: cable.data, poe: poe.data }
    },
  })
  const [filter, setFilter] = useState<Filter>('all')
  const [open, setOpen] = useState<DeviceDialogOpen | null>(null)
  // The dialog's history: the site's own read (shared with the site page), only once a device is opened.
  const site = useQuery({ queryKey: deviceKeys.site(propertyId ?? ''), enabled: !!open && !!propertyId, queryFn: () => fetchSiteDevices(createClient(), propertyId!) })
  const { data: profiles } = useQuery(profilesQuery)

  const schedule = (format: 'xlsx' | 'pdf') => `/sites/${propertyId}/device-schedule?format=${format}&job=${job.id}`
  const head = (
    <div className="flex flex-wrap items-center gap-2">
      <h2 className="mr-auto text-lg font-semibold tracking-[-.01em] text-ink">Devices &amp; cable</h2>
      {propertyId && (['xlsx', 'pdf'] as const).map((f) => (
        <Button key={f} variant="outline" size="sm" className={TOUCH} nativeButton={false} render={<a href={schedule(f)} />}>
          <Download aria-hidden />{f === 'xlsx' ? 'Device schedule' : 'PDF'}
        </Button>
      ))}
    </div>
  )
  if (!propertyId) {
    return <div className="flex flex-col gap-4">{head}<StudioCard title="Device schedule"><EmptyState>This job has no site yet. Set one on Overview.</EmptyState></StudioCard></div>
  }
  if (!load.data) return load.isError ? <LoadError what="the devices" onRetry={() => load.refetch()} /> : <p className="text-sm text-ink-muted">Loading…</p>

  const { materials, slots, devices, cable, poe } = load.data
  const exp = expectedDevices(materials, slots, devices, job.id)
  const view = officeDevices({ jobId: job.id, groups: exp.groups, extra: exp.extra, siteDevices: devices, cable, poe })
  const systems = SYSTEMS.filter((s) => view.rows.some((r) => r.system === s))
  const rows = view.rows.filter((r) => filter === 'all' || (filter === 'missing' ? !r.device : r.system === filter))
  const label = jobLabel(job.job_number, job.phase_no)
  const personName = (id: string) => profiles?.find((p) => p.id === id)?.full_name ?? ''
  const openRow = (r: DeviceRow) => r.device && setOpen({ device: r.device })
  const status = (r: DeviceRow) => <StatusChip tone={r.device ? 'done' : 'todo'}>{r.device ? 'Recorded' : 'Not recorded'}</StatusChip>
  const name = (r: DeviceRow) => r.device
    ? <button type="button" className={cn('text-left font-mono font-semibold underline decoration-line underline-offset-4 hover:decoration-current', TOUCH)} onClick={() => openRow(r)}>{r.label || 'No label'}</button>
    : <span className="font-mono font-semibold text-ink2">{r.label || '—'}</span>

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {head}
      <StudioCard title="Device schedule" count={`${exp.expected} items`} actions={view.tiles.length > 0 && <span className="text-ink-muted">each square is one device</span>}>
        {view.tiles.length === 0 && !view.cabling ? (
          <EmptyState action={job.status === 'active' && <JobDevicesLine job={job} />}>No devices expected yet.</EmptyState>
        ) : (
          // Collapsed hairlines: every tile draws its top and left edge 1 px outside, and the frame clips the outer ones.
          <div className="flex flex-wrap overflow-hidden rounded-b-[12px]">
            {view.tiles.map((t) => (
              <div key={t.system} className="-mt-px -ml-px flex min-w-0 flex-1 basis-[240px] flex-col gap-2.5 border-t border-l border-line2 px-4 py-3.5">
                <div className="flex items-center gap-2 text-[13px] font-semibold text-ink max-md:text-base">
                  <span aria-hidden className="grid size-7 place-items-center rounded-lg bg-sunken text-ink2"><DeviceIcon type={t.type} style={null} size={16} /></span>{t.system}
                </div>
                <p className="text-2xl leading-none font-semibold tracking-[-.02em] text-ink tabular-nums">{t.recorded}/{t.expected}<small className="ml-1 text-xs font-medium tracking-normal text-ink-muted max-md:text-base">recorded</small></p>
                <span aria-hidden className="flex flex-wrap gap-[3px]">
                  {t.slots.map((r, i) => <i key={i} className="size-[9px] rounded-[2px]" style={{ background: r ? 'var(--status-done)' : 'var(--line)' }} />)}
                </span>
                {t.caption && <p className="text-xs break-words text-ink-muted max-md:text-base">{t.caption}</p>}
              </div>
            ))}
            {view.cabling && (
              <div className="-mt-px -ml-px flex min-w-0 flex-1 basis-[240px] flex-col gap-2.5 border-t border-l border-line2 px-4 py-3.5">
                <div className="flex items-center gap-2 text-[13px] font-semibold text-ink max-md:text-base">
                  <span aria-hidden className="grid size-7 place-items-center rounded-lg bg-sunken text-ink2"><Cable className="size-4" /></span>Cabling
                </div>
                <ul className="flex flex-col gap-1 text-base font-semibold text-ink tabular-nums">{view.cabling.lines.map((l) => <li key={l}>{l}</li>)}</ul>
                <p className="text-xs break-words text-ink-muted max-md:text-base">planned · {view.cabling.caption}</p>
              </div>
            )}
          </div>
        )}
      </StudioCard>

      {view.rows.length > 0 && (
        <>
          <StudioCard title="Devices" count={view.rows.length}>
            <div className={cn(CARD_BODY, 'border-b border-line2 pb-2.5')}>
              <div role="group" aria-label="Filter devices" className={CHIP_BAR}>
                {(['all', ...systems, 'missing'] as Filter[]).map((f) => {
                  const n = f === 'all' ? view.rows.length : f === 'missing' ? view.rows.filter((r) => !r.device).length : view.rows.filter((r) => r.system === f).length
                  return (
                    <button key={f} type="button" aria-pressed={filter === f} className={CHIP_FILTER} onClick={() => setFilter(f)}>
                      {f === 'all' ? 'All' : f === 'missing' ? 'Not recorded' : f}<span className={CHIP_COUNT}>{n}</span>
                    </button>
                  )
                })}
              </div>
            </div>
            {rows.length === 0 ? <EmptyState>No device matches.</EmptyState> : (
              <>
                <div className="overflow-x-auto max-md:hidden">
                  <table className={TBL}>
                    <thead>
                      <tr>{['Label · type', 'Location', 'Closet', 'Patch panel / port', 'Cable ID', 'Switch / port', 'Status'].map((h) => <th key={h} className={TBL_HEAD}>{h}</th>)}</tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.key} data-device-row={r.label}>
                          <td className={TBL_CELL}>
                            {name(r)}
                            <span className={cn(CELL_SUB, 'flex items-center gap-1')}>{r.type && <DeviceIcon type={r.type} style={null} size={13} />}{word(r)}</span>
                          </td>
                          <td className={`${TBL_CELL} min-w-32 break-words`}>{r.location || '—'}</td>
                          <td className={TBL_CELL}>{r.closet || '—'}</td>
                          <td className={`${TBL_CELL} font-mono`}>{r.panel || '—'}</td>
                          <td className={`${TBL_CELL} font-mono`}>{r.cableId || '—'}</td>
                          <td className={`${TBL_CELL} font-mono`}>{r.switchAt || '—'}</td>
                          <td className={TBL_CELL}>{status(r)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <ul className={cn(CARD_ROWS, 'md:hidden')}>
                  {rows.map((r) => (
                    <li key={r.key} className="flex flex-col gap-1 px-4 py-3 text-base">
                      <span className="flex items-center gap-2">{name(r)}<span className="ml-auto">{status(r)}</span></span>
                      <span className="break-words text-ink2">{word(r)}{r.location && ` · ${r.location}`}</span>
                      {r.device && <span className="break-words text-ink-muted">{[r.closet || 'No closet', r.panel, r.cableId].filter(Boolean).join(' · ')}</span>}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </StudioCard>

          <StudioCard title="Closets" count={view.closets.length || undefined}>
            {view.closets.length === 0 ? <EmptyState>No closets recorded on devices yet.</EmptyState> : (
              <div className="grid min-[900px]:grid-cols-2">
                {view.closets.map((c, i) => (
                  <div key={c.name} className={cn('flex min-w-0 flex-col gap-2.5 border-line2 px-4 py-3.5', i > 0 && 'border-t', i % 2 === 1 && 'min-[900px]:border-l', i === 1 && 'min-[900px]:border-t-0', i > 1 && 'min-[900px]:border-t')}>
                    <div className="flex items-center gap-2">
                      <span aria-hidden className="grid size-7 place-items-center rounded-lg bg-sunken text-ink2"><Server className="size-4" /></span>
                      <h3 className="text-[13px] font-semibold text-ink max-md:text-base">{c.name}</h3>
                    </div>
                    <dl className="grid grid-cols-[1fr_auto] gap-x-2.5 gap-y-1.5 text-[12.5px] text-ink2 max-md:text-base [&_dd]:text-right [&_dd]:font-medium [&_dd]:text-ink">
                      <dt>Devices</dt><dd className="tabular-nums">{c.devices}</dd>
                      <dt>Cable IDs</dt><dd className="tabular-nums">{c.cableIds}</dd>
                      {c.switches.map((s) => (
                        <Fragment key={s.label}>
                          <dt>Switch {s.label} PoE</dt><dd className="font-mono">{s.text}</dd>
                          {s.budget !== null && <dd className="col-span-2"><Bar value={s.used} max={s.budget} colour={TONE[s.tone]} label={`${s.label}: ${s.text} PoE`} /></dd>}
                        </Fragment>
                      ))}
                      {c.ups.length > 0 && <><dt>UPS</dt><dd>{c.ups.join(', ')}</dd></>}
                    </dl>
                  </div>
                ))}
              </div>
            )}
          </StudioCard>
        </>
      )}

      <DeviceDialog open={open} onClose={() => setOpen(null)} onOpen={setOpen} propertyId={propertyId} customerId={job.customer_id ?? ''}
        siteDevices={devices} events={site.data?.events ?? []} jobLabel={(id) => (id === job.id ? label : id ? 'another job' : '')} personName={personName} />
    </div>
  )
}
