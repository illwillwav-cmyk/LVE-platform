'use client'

import { cn } from 'cn'
import { useEffect, type ReactNode } from 'react'
import { DeviceIcon } from '@/components/device-icon'
import { MonoId, STATUS_EDGE, StatusChip } from '@/components/ui/status-chip'
import { pinColour, pinLabel, pinStatusWord, pinTone, type PinKind, type PlanPin } from '@/lib/plans'
import { KIND_WORD, PIN_GLYPH } from './pin-layer'

export type PinFilter = { kind: PinKind | 'all'; status: string }   // status: a pin's status word, or 'all'

export const filterPins = (pins: PlanPin[], f: PinFilter) =>
  pins.filter((p) => (f.kind === 'all' || p.kind === f.kind) && (f.status === 'all' || pinStatusWord(p) === f.status))

// Studio segmented control: a sunken tray, the chosen segment a raised white thumb.
export function Segmented<T extends string>({ label, value, options, onChange, className }: {
  label: string; value: T; options: { id: T; label: ReactNode }[]; onChange: (v: T) => void; className?: string
}) {
  return (
    <div role="group" aria-label={label} className={cn('inline-flex rounded-lg bg-sunken p-0.5', className)}>
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={o.id === value} onClick={() => onChange(o.id)}
          className="min-h-8 flex-1 rounded-md px-2.5 max-lg:min-h-11 pointer-coarse:min-h-11 text-xs font-semibold whitespace-nowrap text-ink-muted aria-pressed:bg-surface aria-pressed:text-ink aria-pressed:shadow-card">
          {o.label}
        </button>
      ))}
    </div>
  )
}

const KINDS: (PinKind | 'all')[] = ['all', 'task', 'problem', 'photo', 'rfi', 'device']
const KIND_PLURAL = { all: 'All', task: 'Tasks', problem: 'Problems', photo: 'Photos', rfi: 'RFIs', device: 'Devices' }

// The kind tabs, with each kind's count. `takeoffDevices` counts under Devices with the dropped ones.
export function KindFilter({ pins, filter, onFilter, takeoffDevices = 0, className }: {
  pins: PlanPin[]; filter: PinFilter; onFilter: (f: PinFilter) => void; takeoffDevices?: number; className?: string
}) {
  return (
    <Segmented label="Filter pins by kind" value={filter.kind} className={className}
      onChange={(kind) => onFilter({ kind, status: 'all' })}
      options={KINDS.map((k) => ({ id: k, label: <>{KIND_PLURAL[k]} <span className="font-mono font-normal text-ink-muted">{k === 'all' ? pins.length : pins.filter((p) => p.kind === k).length + (k === 'device' ? takeoffDevices : 0)}</span></> }))} />
  )
}

// The sheet's pins with their filters. The filters also decide which pins the plan shows (the parent passes the same filter).
// `takeoffDevices`: the sheet's takeoff devices, counted under Devices with the dropped ones (they list in DeviceList).
// `hideKindAt4xl`: the kind tabs sit in the plan's toolbar when Plans is wide, so the list leaves its copy out there.
export function PinList({ pins, codes, filter, onFilter, selectedId, onSelect, takeoffDevices = 0, hideKindAt4xl = false, className }: {
  pins: PlanPin[]; codes: Map<string, string>; filter: PinFilter; onFilter: (f: PinFilter) => void
  selectedId: string | null; onSelect: (pin: PlanPin) => void; takeoffDevices?: number; hideKindAt4xl?: boolean; className?: string
}) {
  const statuses = [...new Set(pins.filter((p) => filter.kind === 'all' || p.kind === filter.kind).map(pinStatusWord))]
  const shown = filterPins(pins, filter)
  // A pin chosen on the plan brings its row into view.
  useEffect(() => { if (selectedId) document.querySelector(`[data-pin-row="${selectedId}"]`)?.scrollIntoView({ block: 'nearest' }) }, [selectedId])
  return (
    <section aria-label="Pins" className={cn('flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card @4xl:rounded-none @4xl:border-0 @4xl:shadow-none', className)}>
      <div className="flex flex-col gap-2 border-b border-line p-3 @4xl:min-h-12 @4xl:justify-center @4xl:border-line2 @4xl:px-4 @4xl:py-2">
        <div className="flex items-center gap-2">
          <h3 className="text-[13px] font-semibold text-ink max-md:text-base">Pins</h3>
          <span className="rounded-[5px] bg-sunken px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink-muted tabular-nums max-md:text-base">{shown.length}{shown.length === pins.length ? '' : ` of ${pins.length}`}</span>
          <select aria-label="Filter pins by status" value={filter.status} onChange={(e) => onFilter({ ...filter, status: e.target.value })}
            className="ml-auto h-8 rounded-md border border-line bg-surface px-2 text-xs text-ink2 max-lg:h-11 max-lg:text-sm max-md:text-base pointer-coarse:h-11">
            <option value="all">All statuses</option>
            {statuses.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <KindFilter pins={pins} filter={filter} onFilter={onFilter} takeoffDevices={takeoffDevices} className={cn('w-full overflow-x-auto', hideKindAt4xl && '@4xl:hidden')} />
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {shown.length === 0 && <li className="p-4 text-sm text-ink-muted">{pins.length ? 'No pins match these filters.' : 'No pins on this sheet yet.'}</li>}
        {shown.map((p) => {
          const Glyph = PIN_GLYPH[p.kind], tone = pinTone(p)
          return (
            <li key={p.id} className="border-t border-line2 first:border-t-0">
              <button type="button" data-pin-row={p.id} aria-pressed={p.id === selectedId} onClick={() => onSelect(p)}
                className={cn('flex min-h-11 w-full items-center gap-2.5 border-l-[3px] py-2 pr-3 pl-3 text-left hover:bg-sunken aria-pressed:bg-navy-50', STATUS_EDGE[tone])}>
                <span aria-hidden className={cn('grid size-[22px] shrink-0 place-items-center text-white', p.kind === 'problem' ? 'rounded-[4px]' : p.kind === 'photo' ? 'rounded-md' : 'rounded-full')}
                  style={{ background: pinColour(p) }}>
                  {p.kind === 'device' ? <DeviceIcon type={p.device_type} style={p.device_style} size={13} /> : <Glyph className="size-3" strokeWidth={2.75} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-[13px] font-medium text-ink max-md:text-base">
                    <MonoId>{codes.get(p.id)}</MonoId>{(p.kind !== 'device' || p.note) && <span className="truncate">{pinLabel(p)}</span>}
                  </span>
                  <span className="block text-xs text-ink-muted max-md:text-base">{KIND_WORD[p.kind]}
                    {p.kind === 'device' && <span className="ml-1.5 rounded bg-status-done-50 px-1.5 font-mono text-[10px] font-semibold text-status-done-ink">ADDED</span>}</span>
                </span>
                <StatusChip tone={tone}>{pinStatusWord(p)}</StatusChip>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
