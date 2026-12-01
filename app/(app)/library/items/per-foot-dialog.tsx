'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import type { ItemRow } from '@/lib/library'
import { formatHours, formatUnitCost, parseNumber } from '@/lib/money'
import { parsePackageFeet, toPerFoot } from '@/lib/package-feet'

export type PerFootEdit = { id: string; patch: Partial<ItemRow> }

// Switch to per foot: the Count items given (the selected rows, or all shown) that have a footage in their name or
// description, each previewed with its new cost and hours per foot and a tick. `items` null = closed.
export function PerFootDialog({ items, onClose, onApply }: { items: ItemRow[] | null; onClose: () => void; onApply: (edits: PerFootEdit[]) => void }) {
  return (
    <Dialog open={items !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        {/* Mounted per opening, so each starts from the footage found. */}
        {items && <PerFootBody items={items} onClose={onClose} onApply={onApply} />}
      </DialogContent>
    </Dialog>
  )
}

function PerFootBody({ items, onClose, onApply }: { items: ItemRow[]; onClose: () => void; onApply: (edits: PerFootEdit[]) => void }) {
  // Read once per opening: the rows stay put while the grid behind refreshes.
  const [{ candidates, skipped, found }] = useState(() => {
    const counted = items.filter((i) => i.measure === 'count')
    const found = new Map(counted.map((i) => [i.id, parsePackageFeet(i.name) ?? parsePackageFeet(i.description)]))
    return { found, candidates: counted.filter((i) => found.get(i.id) !== null), skipped: counted.filter((i) => found.get(i.id) === null) }
  })
  const [text, setText] = useState(() => Object.fromEntries(candidates.map((i) => [i.id, String(found.get(i.id))])))
  const [ticked, setTicked] = useState(() => new Set(candidates.map((i) => i.id)))

  const feetOf = (id: string) => {
    const n = parseNumber(text[id])
    return n !== null && n > 0 ? n : null
  }
  const chosen = candidates.filter((i) => ticked.has(i.id))
  const ready = chosen.length > 0 && chosen.every((i) => feetOf(i.id) !== null)

  return (
    <>
      <DialogHeader>
        <DialogTitle>Switch to per foot</DialogTitle>
        <DialogDescription>
          Count items with a footage in their name or description become Length items priced by the foot. Lines already on estimates keep their values.
        </DialogDescription>
      </DialogHeader>
      {candidates.length === 0 ? (
        <p className="text-sm text-muted-foreground">None of these Count items has a footage in its name or description.</p>
      ) : (
        <div className="max-h-[50vh] overflow-auto">
          <table className="w-full text-sm [&_td]:px-1.5 [&_th]:px-1.5">
            <thead>
              <tr className="border-b text-left whitespace-nowrap text-muted-foreground">
                <th className="py-1"><span className="sr-only">Switch</span></th><th>Name</th><th>Feet per box/reel</th><th className="text-right">Box price</th>
                <th className="text-right">Per foot</th><th className="text-right">Hours per foot</th>
              </tr>
            </thead>
            <tbody>
              {candidates.map((item) => {
                const feet = feetOf(item.id)
                const next = feet === null ? null : toPerFoot(item, feet)
                return (
                  <tr key={item.id} className="border-b">
                    <td className="py-1">
                      <input type="checkbox" className="size-4" aria-label={`Switch ${item.name}`} checked={ticked.has(item.id)}
                        onChange={(e) => setTicked((t) => { const n = new Set(t); if (e.target.checked) n.add(item.id); else n.delete(item.id); return n })} />
                    </td>
                    <td className="break-words">{item.name}</td>
                    <td>
                      <Input className="h-8 w-24" inputMode="decimal" aria-label={`Feet per box/reel for ${item.name}`} aria-invalid={feet === null || undefined}
                        value={text[item.id]} onChange={(e) => setText((t) => ({ ...t, [item.id]: e.target.value }))} />
                    </td>
                    <td className="text-right tabular-nums">{formatUnitCost(item.unit_cost_cents)}</td>
                    {/* Shown to a tenth of a cent; saved to 4 decimals of a cent. */}
                    <td className="text-right tabular-nums whitespace-nowrap">{next ? `$${(next.unit_cost_cents! / 100).toFixed(4)}/ft` : '–'}</td>
                    <td className="text-right tabular-nums">{next ? formatHours(next.labour_hours_per_unit!) : '–'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {skipped.length > 0 && (
        <div className="text-sm">
          <p className="text-muted-foreground">Skipped, no footage found ({skipped.length}):</p>
          <ul className="max-h-24 list-inside list-disc overflow-auto break-words">
            {skipped.map((i) => <li key={i.id}>{i.name}</li>)}
          </ul>
        </div>
      )}
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button disabled={!ready} onClick={() => { onApply(chosen.map((i) => ({ id: i.id, patch: toPerFoot(i, feetOf(i.id)!) }))); onClose() }}>
          Switch {chosen.length} {chosen.length === 1 ? 'item' : 'items'}
        </Button>
      </DialogFooter>
    </>
  )
}
