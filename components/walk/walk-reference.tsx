'use client'

import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { createClient } from '@/lib/supabase/client'
import type { SheetImages } from '@/lib/takeoff/render-plan'
import { cameraItemsKey, deviceCodes, fetchCameraItems, fetchWalkPrints, walkPrintsKey } from '@/lib/walk-prints'
import { WalkMarkCard } from './walk-mark-card'
import { WalkPrintsLayer } from './walk-prints-layer'

// The estimate's reference layer: a takeoff sheet that came from a walk print (its tiles are under walks/<walk>, and the
// sheet has the print's id) shows the walk's pins, cable runs, markup, camera views and pin photos, read only. It counts
// nothing: the estimator does the takeoff. `placing`: an item is active, so taps go to the takeoff, not to walk pins.
export function useWalkReference(sheet: { id: string; images: unknown; page_box: number[] } | null, ftPerPt: number | null, turn: number, placing: boolean) {
  const walkId = (sheet?.images as SheetImages | undefined)?.prefix?.match(/^walks\/(.+)$/)?.[1] ?? null
  const load = useQuery({ queryKey: walkPrintsKey(walkId ?? ''), queryFn: () => fetchWalkPrints(createClient(), walkId!), enabled: !!walkId, staleTime: 60_000 })
  const cameras = useQuery({ queryKey: cameraItemsKey, queryFn: () => fetchCameraItems(createClient()), enabled: !!walkId, staleTime: 5 * 60_000 })
  const [show, setShow] = useState(true)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const codes = useMemo(() => deviceCodes(load.data?.marks ?? []), [load.data])
  if (!walkId || !sheet) return { layer: null, toggle: null, dialog: null }
  const marks = (load.data?.marks ?? []).filter((m) => m.print_id === sheet.id)
  const photos = load.data?.photos ?? []
  const hfov = (id: string | null) => cameras.data?.find((c) => c.id === id)?.hfov_deg ?? null
  const selected = marks.find((m) => m.id === selectedId)
  return {
    layer: show && (
      <g data-walk-reference="" opacity={0.85}>
        <WalkPrintsLayer marks={marks} codes={codes} turn={turn} ftPerPt={ftPerPt} pageBox={sheet.page_box} showCones hfov={hfov}
          selectedId={selectedId} placing={placing} onSelect={(m) => setSelectedId(m.id)}
          photoCount={(id) => photos.filter((p) => p.print_mark_id === id).length} />
      </g>
    ),
    toggle: (
      <label className="flex items-center gap-1 px-1 text-xs" title="The job walk's pins, cable runs and markup, for reference: not counted">
        <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Walk markup{marks.length ? ` (${marks.length})` : ''}
      </label>
    ),
    dialog: (
      <Dialog open={!!selected} onOpenChange={(o) => { if (!o) setSelectedId(null) }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
          <DialogHeader><DialogTitle>From the job walk</DialogTitle></DialogHeader>
          {selected && (
            <WalkMarkCard mark={selected} code={codes.get(selected.id)} walkId={walkId} ftPerPt={ftPerPt} pageBox={sheet.page_box}
              cameras={cameras.data ?? []} photos={photos.filter((p) => p.print_mark_id === selected.id)} readOnly
              onPatch={() => {}} onClose={() => setSelectedId(null)} />
          )}
        </DialogContent>
      </Dialog>
    ),
  }
}
