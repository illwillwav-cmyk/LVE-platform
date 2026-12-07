'use client'

import { useEffect } from 'react'
import { DeviceIcon, DeviceMarker } from '@/components/device-icon'
import { MonoId } from '@/components/ui/status-chip'
import { LVE_DEVICE_ICONS } from '@/lib/device-icons'
import { deviceLabel, STYLE_LABEL, STYLES_FOR, type DeviceStyle, type DeviceType } from '@/lib/device-types'
import { LABEL_PREFIX } from '@/lib/devices'
import { deviceWord, type PlanDevice } from '@/lib/plan-devices'
import { pinTransform } from './pin-layer'

export { deviceWord }

// The takeoff's devices on a job sheet, navy (colour stays free for pin status), placed like pins (pinTransform: at the
// page point, at screen size, upright) with a 44 px target. Drawn under the pins. `labels`: the label chips.
export function DeviceLayer({ devices, turn, labels, selectedId, placing, onSelect }: {
  devices: PlanDevice[]; turn: number; labels: boolean; selectedId: string | null; placing: boolean; onSelect: (d: PlanDevice) => void
}) {
  return (
    <g>
      {devices.map((d) => (
        <g key={d.mark_id} data-device-id={d.mark_id} role="button" tabIndex={placing ? -1 : 0} aria-pressed={d.mark_id === selectedId}
          aria-label={`${d.label}: ${deviceWord(d)}, ${d.item_name}`}
          className={placing ? undefined : 'pointer-events-auto cursor-pointer outline-none'}
          style={{ transform: pinTransform(d.x, d.y, turn) }}
          onPointerDown={(e) => e.stopPropagation()}   // not a pan of the sheet
          onClick={(e) => { e.stopPropagation(); onSelect(d) }}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(d) } }}>
          <circle r={22} fill="transparent" />
          {d.mark_id === selectedId && <circle r={21} fill="none" stroke="var(--navy)" strokeWidth={3} />}
          <DeviceMarker type={d.device_type} style={d.device_style} fill="var(--navy)" label={labels ? d.label : undefined} />
        </g>
      ))}
    </g>
  )
}

// The sheet's devices under the pin list: label, what it is, and the catalogue name. Never money.
export function DeviceList({ devices, selectedId, onSelect }: { devices: PlanDevice[]; selectedId: string | null; onSelect: (d: PlanDevice) => void }) {
  useEffect(() => { if (selectedId) document.querySelector(`[data-device-row="${selectedId}"]`)?.scrollIntoView({ block: 'nearest' }) }, [selectedId])
  return (
    <section aria-label="Devices" className="flex max-h-[45%] min-h-0 min-w-0 shrink-0 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card @max-4xl:max-h-none">
      <div className="flex items-center gap-2 border-b border-line p-3">
        <h3 className="text-sm font-semibold text-ink">Devices</h3>
        <span className="font-mono text-xs text-ink-muted">{devices.length}</span>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {devices.map((d) => (
          <li key={d.mark_id} className="border-t border-line2 first:border-t-0">
            <button type="button" data-device-row={d.mark_id} aria-pressed={d.mark_id === selectedId} onClick={() => onSelect(d)}
              className="flex min-h-11 w-full items-center gap-2.5 border-l-[3px] border-l-navy py-2 pr-3 pl-3 text-left hover:bg-sunken aria-pressed:bg-navy-50">
              <span aria-hidden className="grid size-[22px] shrink-0 place-items-center rounded-full bg-navy text-white">
                <DeviceIcon type={d.device_type} style={d.device_style} size={13} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-[13px] font-medium text-ink"><MonoId>{d.label}</MonoId><span className="truncate">{deviceWord(d)}</span></span>
                <span className="block truncate text-xs text-ink-muted">{d.item_name}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

// ---- + Pin → Device: the type, then the style when the type has styles (STYLES_FOR), then the tap on the plan.

// Every type with an icon of its own, in the icon sheet's order.
export const DROP_TYPES: DeviceType[] = [...new Set(LVE_DEVICE_ICONS.flatMap((i) => (i.type ? [i.type] : [])))]
// Whether a type asks for its style before the tap (a type with no styles goes straight to the plan).
export const hasStyles = (type: DeviceType) => !!STYLES_FOR[type]?.length

const option = 'flex min-h-[68px] flex-col items-center justify-center gap-1 rounded-xl border border-line bg-surface p-2 text-center text-xs font-medium leading-tight text-ink hover:border-navy hover:bg-navy-50'

// `type` null: the type grid; else that type's styles.
export function DeviceOptions({ type, onType, onStyle }: { type: DeviceType | null; onType: (t: DeviceType) => void; onStyle: (s: DeviceStyle) => void }) {
  return (
    <div role="group" aria-label={type ? `${deviceLabel(type)} style` : 'Device type'} className="grid max-h-[60dvh] grid-cols-3 gap-1.5 overflow-y-auto p-px">
      {type
        ? (STYLES_FOR[type] ?? []).map((st) => (
          <button key={st} type="button" className={option} onClick={() => onStyle(st)}>
            <DeviceIcon type={type} style={st} size={26} className="text-navy" />{STYLE_LABEL[st]}
          </button>
        ))
        : DROP_TYPES.map((t) => (
          <button key={t} type="button" className={option} onClick={() => onType(t)}>
            <DeviceIcon type={t} style={null} size={26} className="text-navy" />{deviceLabel(t)}
            <small className="font-mono text-[10px] text-ink-muted">{LABEL_PREFIX[t] ?? 'DEV'}</small>
          </button>
        ))}
    </div>
  )
}
