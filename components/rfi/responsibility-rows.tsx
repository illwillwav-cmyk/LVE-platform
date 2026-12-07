'use client'

import { useState } from 'react'
import { LineMenu } from '@/components/rfi/question-menu'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { formatResponsibility, parseResponsibility } from '@/lib/rfi'

type Row = { who: string; what: string }

// Who / What rows over the RFI's responsibility text (one `Who: what` line each); saves when a field is left.
export function ResponsibilityRows({ value, readOnly, customer, onSave }: { value: string; readOnly: boolean; customer: string; onSave: (v: string) => void }) {
  const [rows, setRows] = useState<Row[]>(() => parseResponsibility(value))
  const [seen, setSeen] = useState(value)
  // Take the saved text when it changes from outside (an undone save, a reload), not when it echoes our own rows.
  if (value !== seen) {
    setSeen(value)
    if (value !== formatResponsibility(rows)) setRows(parseResponsibility(value))
  }
  const commit = (next: Row[]) => {
    setRows(next)
    const text = formatResponsibility(next)
    if (text !== value) onSave(text)
  }
  const set = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const move = (i: number, j: number) => {
    const next = [...rows]
    ;[next[i], next[j]] = [next[j], next[i]]
    commit(next)
  }

  return (
    <div className="flex flex-col gap-2">
      {rows.length === 0 && <p className="text-sm text-ink-muted">No lines yet.</p>}
      {rows.map((r, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2">
          <Input aria-label={`Line ${i + 1} who`} placeholder="Who" className="w-48" value={r.who} readOnly={readOnly}
            onChange={(e) => set(i, { who: e.target.value })} onBlur={() => commit(rows)} />
          <Input aria-label={`Line ${i + 1} what`} placeholder="What" className="min-w-0 flex-1 basis-60" value={r.what} readOnly={readOnly}
            onChange={(e) => set(i, { what: e.target.value })} onBlur={() => commit(rows)} />
          {!readOnly && (
            <>
              <Button size="xs" variant="outline" aria-label={`Move line ${i + 1} up`} disabled={i === 0} onClick={() => move(i, i - 1)}>Up</Button>
              <Button size="xs" variant="outline" aria-label={`Move line ${i + 1} down`} disabled={i === rows.length - 1} onClick={() => move(i, i + 1)}>Down</Button>
              <Button size="xs" variant="outline" aria-label={`Delete line ${i + 1}`} onClick={() => commit(rows.filter((_, j) => j !== i))}>Delete</Button>
            </>
          )}
        </div>
      ))}
      {!readOnly && <LineMenu customer={customer} onAdd={(l) => commit([...rows, l])} />}
    </div>
  )
}
