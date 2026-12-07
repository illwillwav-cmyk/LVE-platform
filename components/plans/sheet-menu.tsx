'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { EllipsisVertical } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { movedSortOrder, planPinsKey, type JobSheet } from '@/lib/plans'
import { createClient } from '@/lib/supabase/client'

type Patch = Partial<Pick<JobSheet, 'sheet_number' | 'title' | 'sort_order' | 'archived'>>

// Writes sheet fields (office and leads on an active job: job_sheets_update), then rereads the plans.
function useSheetPatch(jobId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (rows: { id: string; patch: Patch }[]) => {
      const db = createClient()
      for (const { id, patch } of rows) {
        const { error } = await db.from('job_sheets').update(patch).eq('id', id)
        if (error) throw error
      }
    },
    onError: (e) => toast.error(`Couldn’t save the sheet: ${e.message}`),
    onSettled: () => queryClient.invalidateQueries({ queryKey: planPinsKey(jobId) }),
  })
}

// Office and leads: rename, move up or down, archive or restore the sheet shown.
export function SheetMenu({ jobId, sheets, sheet }: { jobId: string; sheets: JobSheet[]; sheet: JobSheet }) {
  const save = useSheetPatch(jobId)
  const [naming, setNaming] = useState(false)
  const move = (dir: -1 | 1) => {
    const to = movedSortOrder(sheets, sheet.id, dir)
    return to === null ? undefined : () => save.mutate([{ id: sheet.id, patch: { sort_order: to } }])
  }
  const up = move(-1), down = move(1)
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button size="icon" variant="ghost" className="max-lg:size-11" aria-label="Sheet actions" />}><EllipsisVertical /></DropdownMenuTrigger>
        <DropdownMenuContent className="w-auto">
          <DropdownMenuItem onClick={() => setNaming(true)}>Rename</DropdownMenuItem>
          <DropdownMenuItem disabled={!up} onClick={up}>Move up</DropdownMenuItem>
          <DropdownMenuItem disabled={!down} onClick={down}>Move down</DropdownMenuItem>
          <DropdownMenuItem onClick={() => save.mutate([{ id: sheet.id, patch: { archived: !sheet.archived } }])}>
            {sheet.archived ? 'Restore' : 'Archive'}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {naming && <SheetNamesDialog jobId={jobId} sheets={[sheet]} onClose={() => setNaming(false)} />}
    </>
  )
}

// Sheet number and title for one sheet (Rename) or for the sheets an upload just added.
export function SheetNamesDialog({ jobId, sheets, onClose }: {
  jobId: string; sheets: Pick<JobSheet, 'id' | 'sheet_number' | 'title'>[]; onClose: () => void
}) {
  const save = useSheetPatch(jobId)
  const [names, setNames] = useState(() => sheets.map((s) => ({ id: s.id, sheet_number: s.sheet_number, title: s.title })))
  const edit = (i: number, patch: Patch) => setNames(names.map((n, j) => (j === i ? { ...n, ...patch } : n)))
  const changed = names.filter((n, i) => n.sheet_number.trim() !== sheets[i].sheet_number || n.title.trim() !== sheets[i].title)
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>{sheets.length === 1 ? 'Rename sheet' : 'Name the new sheets'}</DialogTitle></DialogHeader>
        <form id="sheet-names" className="flex max-h-[60dvh] flex-col gap-3 overflow-y-auto"
          onSubmit={(e) => {
            e.preventDefault()
            const rows = changed.map(({ id, sheet_number, title }) => ({ id, patch: { sheet_number: sheet_number.trim(), title: title.trim() } }))
            if (!rows.length) return onClose()
            save.mutate(rows, { onSuccess: onClose })
          }}>
          {names.map((n, i) => (
            <div key={n.id} className="grid grid-cols-[8rem_minmax(0,1fr)] gap-2">
              <Input aria-label={`Sheet number ${i + 1}`} placeholder="T-101" className="font-mono" value={n.sheet_number}
                onChange={(e) => edit(i, { sheet_number: e.target.value })} />
              <Input aria-label={`Title ${i + 1}`} placeholder="Site plan" value={n.title}
                onChange={(e) => edit(i, { title: e.target.value })} />
            </div>
          ))}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{sheets.length === 1 ? 'Cancel' : 'Skip'}</Button>
          <Button type="submit" form="sheet-names" disabled={save.isPending}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
