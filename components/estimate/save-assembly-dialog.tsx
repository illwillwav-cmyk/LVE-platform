'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { TagInput } from '@/components/library/tag-input'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { badParts, buildParts, partsPayload } from '@/lib/assembly-from-lines'
import type { ComponentRow, LineRow } from '@/lib/estimate-data'
import { folderTree, normalizePath } from '@/lib/folders'
import type { AssemblyRow, ItemRow } from '@/lib/library'
import { formatUnitCost } from '@/lib/money'
import { createClient } from '@/lib/supabase/client'

// Full screen on a phone; 44 px fields there.
const phoneFull = 'md:max-w-2xl max-md:inset-0 max-md:top-0 max-md:left-0 max-md:h-dvh max-md:max-h-none max-md:max-w-none max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-none'
const tall = 'max-md:min-h-11!'

export function SaveAssemblyDialog({ open, lines, components, items, assemblies, onClose, onSaved }: {
  open: boolean
  lines: LineRow[] // the ticked lines
  components: ComponentRow[]
  items: ItemRow[]
  assemblies: AssemblyRow[]
  onClose: () => void
  onSaved: () => void
}) {
  const uid = useId()
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [folder, setFolder] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [description, setDescription] = useState('')
  const [setsText, setSetsText] = useState('1')
  const sets = Number(setsText)
  const setsOk = setsText.trim() !== '' && sets > 0
  const parts = useMemo(() => (setsOk ? buildParts(lines, components, items, sets) : []), [lines, components, items, sets, setsOk])
  const bad = badParts(parts)

  const folders = useMemo(() => {
    const out: string[] = []
    const walk = (nodes: ReturnType<typeof folderTree>) => nodes.forEach((n) => { out.push(n.path); walk(n.children) })
    walk(folderTree([...items.map((i) => i.category), ...assemblies.map((a) => a.category)]))
    return out
  }, [items, assemblies])
  const knownTags = useMemo(() => [...new Set(assemblies.flatMap((a) => a.tags))].sort(), [assemblies])

  const save = useMutation({
    mutationFn: async () => {
      const { error } = await createClient().rpc('save_lines_as_assembly', {
        p_name: name.trim(), p_category: normalizePath(folder), p_description: description.trim(), p_tags: tags,
        p_parts: partsPayload(parts),
      })
      if (error) throw error
    },
    onSuccess: () => {
      toast.success(`Assembly “${name.trim()}” saved`)
      queryClient.invalidateQueries({ queryKey: ['assemblies'] })
      queryClient.invalidateQueries({ queryKey: ['items'] })
      onSaved()
    },
    onError: (e) => toast.error(`Couldn’t save the assembly: ${e.message}`),
  })

  const canSave = !!name.trim() && setsOk && parts.length > 0 && bad.length === 0 && !save.isPending
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={phoneFull}>
        <DialogHeader>
          <DialogTitle>Save as assembly</DialogTitle>
        </DialogHeader>
        <form className="flex min-w-0 flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (canSave) save.mutate() }}>
          <label className="flex flex-col gap-1">
            Name
            <Input className={tall} value={name} onChange={(e) => setName(e.target.value)} required aria-invalid={!name.trim() || undefined} />
          </label>
          <label className="flex flex-col gap-1">
            Folder
            <Input className={tall} list={`${uid}-folders`} placeholder="e.g. CCTV/Drops" value={folder} onChange={(e) => setFolder(e.target.value)} />
            <datalist id={`${uid}-folders`}>{folders.map((f) => <option key={f} value={f} />)}</datalist>
          </label>
          <TagInput tags={tags} onChange={setTags} suggestions={knownTags} />
          <label className="flex flex-col gap-1">
            Description (optional)
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1">
            These lines make how many?
            <Input className={`w-32 text-right tabular-nums ${tall}`} inputMode="decimal" value={setsText} onChange={(e) => setSetsText(e.target.value)}
              aria-invalid={!setsOk || undefined} />
            <span className="text-sm text-muted-foreground">Each quantity is divided by this, to 3 decimals.</span>
          </label>
          {!setsOk && <p role="alert" className="text-sm text-destructive">Enter a number more than 0.</p>}

          <section aria-label="Parts" className="flex flex-col gap-1.5">
            <h3 className="font-medium">Each assembly holds</h3>
            <ul className="flex flex-col divide-y rounded-md border">
              {parts.map((p) => (
                <li key={p.key} className="flex flex-col gap-0.5 px-3 py-2">
                  <span className="flex flex-wrap justify-between gap-2">
                    <span className="min-w-0 break-words">{p.name || 'Untitled line'}</span>
                    <span className="tabular-nums">{p.quantity} {p.unit}</span>
                  </span>
                  {p.itemId === null && <span className="text-sm text-muted-foreground">New catalogue item, in this folder</span>}
                  {p.catalogueCost !== null && p.catalogueCost !== p.estimateCost && (
                    <span className="text-sm text-muted-foreground">
                      Estimate cost {formatUnitCost(p.estimateCost)}, catalogue cost {formatUnitCost(p.catalogueCost)}: the assembly uses the catalogue cost
                    </span>
                  )}
                  {bad.includes(p) && (
                    <span className="text-sm text-destructive">{p.name ? 'Holds 0 or less: untick it or use fewer sets' : 'Needs a description on the estimate'}</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
          <DialogFooter>
            <Button type="button" variant="outline" className={tall} onClick={onClose}>Cancel</Button>
            <Button type="submit" className={tall} disabled={!canSave}>{save.isPending ? 'Saving…' : 'Save assembly'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
