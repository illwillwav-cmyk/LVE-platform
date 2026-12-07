'use client'

import type { ReactNode } from 'react'
import { DeviceIcon } from '@/components/device-icon'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { MonoId } from '@/components/ui/status-chip'
import { deviceLabel, STYLE_LABEL, type DeviceStyle, type DeviceType } from '@/lib/device-types'
import { cn } from '@/lib/utils'

export type CardDevice = { label: string; device_type: DeviceType; device_style: DeviceStyle | null; item_name?: string | null; note?: string }

// The card's rows, [name, value, mono]: type, style, label, sheet and a dropped device's note. Never money (tested).
export const deviceCardRows = (device: CardDevice, sheet?: string): [string, string, boolean][] => [
  ['Type', deviceLabel(device.device_type), false],
  ['Style', device.device_style ? STYLE_LABEL[device.device_style] : '—', false],
  ['Label', device.label || '—', true],
  ...(sheet ? [['Sheet', sheet, true] as [string, string, boolean]] : []),
  ...(device.note ? [['Note', device.note, false] as [string, string, boolean]] : []),
]

// A device's rows as a list: the body of DeviceCard and of the office Plans panel.
export function DeviceDetails({ device, sheet }: { device: CardDevice; sheet?: string }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm max-md:text-base">
      {deviceCardRows(device, sheet).map(([k, v, mono]) => <div key={k} className="contents"><dt className="text-ink-muted">{k}</dt><dd className={cn('min-w-0 break-words font-medium text-ink', mono && 'font-mono')}>{v}</dd></div>)}
    </dl>
  )
}

// The device's icon, name and label: the dialog's title and the panel's head.
export function DeviceTitle({ device }: { device: CardDevice }) {
  return (
    <>
      <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-navy text-white">
        <DeviceIcon type={device.device_type} style={device.device_style} size={20} />
      </span>
      <span className="min-w-0 break-words">{deviceName(device)}<small className="block text-xs font-medium text-ink-muted"><MonoId>{device.label}</MonoId></small></span>
    </>
  )
}
export const deviceName = (device: CardDevice) => device.item_name || deviceLabel(device.device_type)

// A device on a plan: name and deviceCardRows. `children`: actions below (a dropped device's Move / Delete).
export function DeviceCard({ device, sheet, onClose, children }: {
  device: CardDevice; sheet?: string; onClose: () => void; children?: ReactNode
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[90dvh] flex-col text-base sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-start gap-2.5"><DeviceTitle device={device} /></DialogTitle>
        </DialogHeader>
        <DeviceDetails device={device} sheet={sheet} />
        {children}
      </DialogContent>
    </Dialog>
  )
}
