'use client'

import { useCallback, useMemo, useState } from 'react'
import { SheetViewer } from '@/components/takeoff/sheet-viewer'
import type { PlanDevice } from '@/lib/plan-devices'
import { sheetSource, type JobSheet, type PlanPin } from '@/lib/plans'
import { createClient } from '@/lib/supabase/client'
import { insidePage, type Pt, type Rotation } from '@/lib/takeoff/geometry'
import { geomOf, type SheetImages } from '@/lib/takeoff/render-plan'
import { imageSigner } from '@/lib/takeoff/sheet-images'
import { DeviceLayer } from './device-layer'
import { PinLayer } from './pin-layer'

// One job sheet with its devices (under) and pins, on the takeoff viewer (tiles, pan, zoom, and here pinch; 44 px zoom buttons on phones). The parent keys it by sheet. Turning the sheet here
// is a way of looking only (not saved), so anyone can do it, read only included.
export function PlanViewer({ sheet, estimateId, pins, codes, selectedId, placing, onSelect, onClickPage, movingId, onMoved, devices = [], labels = true, onSelectDevice }: {
  sheet: JobSheet; estimateId: string | null; pins: PlanPin[]; codes: Map<string, string>; selectedId: string | null
  devices?: PlanDevice[]; labels?: boolean; onSelectDevice?: (d: PlanDevice) => void
  placing: boolean; onSelect: (pin: PlanPin) => void; onClickPage?: (p: Pt) => void
  movingId?: string | null; onMoved?: (pin: PlanPin, x: number, y: number) => void
}) {
  const { prefix, id } = sheetSource(sheet, estimateId)
  const signer = useMemo(() => imageSigner(createClient(), prefix), [prefix])
  const imageUrl = useCallback((level: number, col: number, row: number, fresh?: boolean) => signer(id, level, col, row, fresh), [signer, id])
  const [rotation, setRotation] = useState(sheet.rotation as Rotation)
  const turn = (sheet.page_rotate + rotation) % 360
  return (
    <SheetViewer geom={geomOf(sheet)} images={sheet.images as unknown as SheetImages} imageUrl={imageUrl} rotation={rotation}
      onTurn={() => setRotation(((rotation + 90) % 360) as Rotation)} onClickPage={onClickPage}
      pinchZoom toolbarClassName="max-lg:[&_button]:size-11">
      <DeviceLayer devices={devices} turn={turn} labels={labels} selectedId={selectedId} placing={placing} onSelect={(d) => onSelectDevice?.(d)} />
      <PinLayer pins={pins} codes={codes} labels={labels} turn={turn} selectedId={selectedId} placing={placing} onSelect={onSelect}
        movingId={movingId} onMoved={(pin, x, y) => { if (insidePage([x, y], geomOf(sheet))) onMoved?.(pin, x, y) }} />
    </SheetViewer>
  )
}
