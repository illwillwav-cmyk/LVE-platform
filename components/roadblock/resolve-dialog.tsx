'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { CrewTextWarning } from '@/components/crew-text-warning'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { GUIDE_CATEGORIES, type GuideCategory } from '@/lib/guides'
import { resolveRoadblock, roadblocksKey } from '@/lib/roadblocks'
import { createClient } from '@/lib/supabase/client'

// Office or supervisor: a problem is resolved with a note the crew reads. Mounted while open.
export function ResolveDialog({ roadblock, onClose }: { roadblock: { id: string; reason: string }; onClose: () => void }) {
  const uid = useId()
  const queryClient = useQueryClient()
  const [note, setNote] = useState('')
  const [category, setCategory] = useState<GuideCategory | ''>('')
  const resolve = useMutation({
    mutationFn: () => resolveRoadblock(createClient(), roadblock.id, note, category || null),
    onSuccess: () => close(),
    // gone or already resolved: show what is true now
    onError: () => void queryClient.invalidateQueries({ queryKey: roadblocksKey }),
  })
  function close() {
    void queryClient.invalidateQueries({ queryKey: roadblocksKey })
    void queryClient.invalidateQueries({ queryKey: ['tasks'] })   // the last one resolved puts its task back
    void queryClient.invalidateQueries({ queryKey: ['field'] })
    onClose()
  }
  return (
    <Dialog open onOpenChange={(open) => !open && !resolve.isPending && onClose()}>
      <DialogContent className="text-base sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Resolve the roadblock</DialogTitle>
        </DialogHeader>
        <p className="break-words whitespace-pre-wrap text-muted-foreground">{roadblock.reason}</p>
        <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); resolve.mutate() }}>
          <fieldset disabled={resolve.isPending} className="flex min-w-0 flex-col gap-2">
            <label htmlFor={`${uid}note`} className="font-medium">What was done?</label>
            <Textarea id={`${uid}note`} autoFocus value={note} onChange={(e) => setNote(e.target.value)} aria-describedby={`${uid}hint`} className="md:text-base" />
            <p id={`${uid}hint`} className="text-muted-foreground">Visible to the crew</p>
            <CrewTextWarning text={note} />
            <label htmlFor={`${uid}category`} className="font-medium">Category (optional)</label>
            <select id={`${uid}category`} value={category} onChange={(e) => setCategory(e.target.value as GuideCategory | '')}
              aria-describedby={`${uid}category-hint`} className="h-11 rounded-lg border bg-transparent px-3 text-base">
              <option value="">None</option>
              {GUIDE_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
            <p id={`${uid}category-hint`} className="text-muted-foreground">Groups problems that keep coming back, for the field guide.</p>
            <div className="flex gap-2">
              <Button type="submit" className="h-11 flex-1 text-base" disabled={!note.trim()}>{resolve.isPending ? 'Saving…' : 'Resolve'}</Button>
              <Button type="button" variant="outline" className="h-11 px-4 text-base" onClick={onClose}>Cancel</Button>
            </div>
            {resolve.isError && <p role="alert" className="break-words text-destructive">{resolve.error.message}</p>}
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  )
}
