'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { EllipsisVertical } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { DrawingRow, EstimateData } from '@/lib/estimate-data'
import { createClient } from '@/lib/supabase/client'
import { screenSize } from '@/lib/takeoff/geometry'
import { geomOf, type SheetImages } from '@/lib/takeoff/render-plan'
import { removeImages, sheetPaths, tilePrefix, type Signer } from '@/lib/takeoff/sheet-images'

// One stored image of a sheet, through the signer (one signing request for every image asked for in the same tick).
export function SheetImage({ signer, sheetId, level, alt = '', className }: {
  signer: Signer; sheetId: string; level: number | 'thumb'; alt?: string; className?: string
}) {
  const [src, setSrc] = useState<string | null>()   // null = could not be signed or loaded
  useEffect(() => {
    let live = true
    signer(sheetId, level).then((u) => live && setSrc(u), () => live && setSrc(null))
    return () => { live = false }
  }, [signer, sheetId, level])
  if (src === null) return <span className="p-1 text-center text-xs text-muted-foreground">Image not loaded</span>
  // eslint-disable-next-line @next/next/no-img-element -- a signed Storage link, not an asset the image loader may fetch
  return src ? <img src={src} alt={alt} loading="lazy" className={className} onError={() => setSrc(null)} /> : null
}

// What the estimator reads when delete_drawing refuses.
export const deleteDrawingError = (message: string) =>
  message === 'drawing is used by a locked version' ? 'A sent or accepted version uses this drawing, so it cannot be deleted.'
    : message === 'This drawing is on a job\'s plans.' ? message : 'Couldn’t delete the drawing'

export function SheetStrip({ data, signer, currentId, onSelect, onDone, readOnly }: {
  data: EstimateData; signer: Signer; currentId: string | null; onSelect: (id: string) => void
  onDone: (sheetId: string, done: boolean) => void; readOnly: boolean
}) {
  const estimateId = data.estimate.id
  const queryClient = useQueryClient()
  const marks = new Map<string, number>()
  for (const m of data.marks) marks.set(m.sheet_id, (marks.get(m.sheet_id) ?? 0) + 1)

  const remove = useMutation({
    mutationFn: async (d: DrawingRow) => {
      const db = createClient()
      // Read fresh just before the call (the rows go with it), so a sheet someone imported since the last refetch is included.
      // shortcut: one imported in the instant between this read and the call keeps its images; the bucket sweep in import.ts covers it.
      const { data: sheets, error: readError } = await db.from('takeoff_sheets').select('id, images').eq('drawing_id', d.id)
      if (readError) throw new Error('Couldn’t delete the drawing')
      const paths = sheets.flatMap((s) => sheetPaths(tilePrefix(s.images as unknown as SheetImages, estimateId), s.id, s.images as unknown as SheetImages))
      const { error } = await db.rpc('delete_drawing', { p_id: d.id })
      if (error) {
        throw new Error(deleteDrawingError(error.message))
      }
      await removeImages(db, paths)
    },
    onError: (e) => toast.error(e.message),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['estimate', estimateId] }),
  })

  function confirmDelete(d: DrawingRow) {
    const sheets = new Set(data.sheets.filter((s) => s.drawing_id === d.id).map((s) => s.id))
    const m = data.marks.filter((x) => sheets.has(x.sheet_id)).length
    if (confirm(`Delete ${d.file_name}? Its ${sheets.size} sheets and ${m} marks on this version are removed.`)) remove.mutate(d)
  }

  const done = new Set(data.sheetStates.filter((x) => x.is_done).map((x) => x.sheet_id))
  return (
    <div className="flex min-w-0 gap-3 overflow-x-auto pb-1 lg:flex-col lg:overflow-x-visible lg:overflow-y-auto">
      {data.sheets.length > 0 && (
        <p className="w-20 shrink-0 text-xs text-muted-foreground lg:w-auto">
          {data.sheets.filter((x) => done.has(x.id)).length} of {data.sheets.length} sheets done
        </p>
      )}
      {data.drawings.map((d) => (
        <div key={d.id} className="flex shrink-0 gap-2 lg:flex-col">
          <div className="flex w-28 items-start gap-1 text-xs text-muted-foreground lg:w-auto lg:items-center">
            <span className="min-w-0 flex-1 break-all lg:truncate" title={d.file_name}>{d.file_name}</span>
            {!readOnly && (
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`${d.file_name} options`} />}>
                  <EllipsisVertical />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-40">
                  <DropdownMenuItem variant="destructive" onClick={() => confirmDelete(d)}>Delete drawing</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
          {data.sheets.filter((s) => s.drawing_id === d.id).map((s) => {
            const { width, height } = screenSize(geomOf(s), { zoom: 1, rotation: 0 })   // the thumb is stored at the page's own rotation
            const n = marks.get(s.id) ?? 0
            return (
              <div key={s.id} className="relative w-28 shrink-0 lg:w-auto">
                <button type="button" aria-label={s.name} aria-current={s.id === currentId ? 'true' : undefined}
                  onClick={() => onSelect(s.id)}
                  className="flex w-full flex-col gap-1 rounded-md border p-1.5 text-left text-xs aria-[current=true]:border-primary aria-[current=true]:ring-1 aria-[current=true]:ring-primary">
                  <span className="flex w-full items-center justify-center overflow-hidden bg-muted" style={{ aspectRatio: `${width} / ${height}` }}>
                    <SheetImage signer={signer} sheetId={s.id} level="thumb" className="size-full object-contain" />
                  </span>
                  <span className="truncate pr-5 font-medium">{s.name}</span>
                  <span className="text-muted-foreground">{n} mark{n === 1 ? '' : 's'}</span>
                </button>
                {/* Beside the button, not in it: a control inside a button is not reachable on its own. */}
                <input type="checkbox" aria-label={`${s.name} done`} title="Sheet done" checked={done.has(s.id)} disabled={readOnly}
                  onChange={(e) => onDone(s.id, e.target.checked)} className="absolute right-2 bottom-7 size-4" />
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}
