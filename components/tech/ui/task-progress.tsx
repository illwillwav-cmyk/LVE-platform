'use client'

import * as React from 'react'
import { Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { createClient } from '@/lib/supabase/client'
import { setTaskProgress } from '@/lib/tech'

export interface TaskProgressProps {
  taskId: string
  done: number
  total: number | null
  unit: string
  status: string
  readOnly?: boolean
  // When true (e.g. inside checkout slide 1), edits are kept in local state and sent during checkout.
  localOnly?: boolean
  onChange?: (next: { done: number; total: number | null; unit: string }) => void
  // A count on a To do task starts it: this runs that start through the special-instruction popup first.
  beforeStart?: (go: () => void) => void
}

export function formatProgressLabel(done: number, total: number | null, unit: string): string {
  if (total === null) return ''
  const u = unit.trim()
  return u ? `${done} of ${total} ${u}` : `${done} of ${total}`
}

export function TaskProgress({
  taskId,
  done,
  total,
  unit,
  status,
  readOnly = false,
  localOnly = false,
  onChange,
  beforeStart,
}: TaskProgressProps) {
  const [curDone, setCurDone] = React.useState(done)
  // the last count the database confirmed; it is what the tech "saw" for the optimistic update
  const [savedDone, setSavedDone] = React.useState(done)
  const [curTotal, setCurTotal] = React.useState<number | null>(total)
  const [curUnit, setCurUnit] = React.useState(unit)
  const [syncedProps, setSyncedProps] = React.useState({ done, total, unit })
  const [setting, setSetting] = React.useState(false)
  const [draftTotal, setDraftTotal] = React.useState('')
  const [draftUnit, setDraftUnit] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [notice, setNotice] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  if (syncedProps.done !== done || syncedProps.total !== total || syncedProps.unit !== unit) {
    setSyncedProps({ done, total, unit })
    setCurDone(done)
    setSavedDone(done)
    setCurTotal(total)
    setCurUnit(unit)
  }

  const locked = readOnly || status === 'done'

  async function commit(nextDone: number, extra?: { total: number; unit: string }, gated = false) {
    const max = extra?.total ?? curTotal
    const clamped = max !== null ? Math.min(max, Math.max(0, nextDone)) : Math.max(0, nextDone)
    const nextTotal = extra?.total ?? curTotal
    const nextUnit = extra?.unit ?? curUnit

    setNotice(null)
    setError(null)

    if (localOnly) {
      setCurDone(clamped)
      setSavedDone(clamped)
      setCurTotal(nextTotal)
      setCurUnit(nextUnit)
      setSetting(false)
      onChange?.({ done: clamped, total: nextTotal, unit: nextUnit })
      return
    }

    if (beforeStart && !gated && (status === 'todo' || status === 'scheduled')) return beforeStart(() => void commit(nextDone, extra, true))
    setBusy(true)
    try {
      const db = createClient()
      const res = await setTaskProgress(db, taskId, savedDone, {
        done: clamped,
        ...(extra ? { total: extra.total, unit: extra.unit } : {}),
        startIfTodo: status === 'todo' || status === 'scheduled',
      })
      if (!res.ok) {
        setCurDone(res.current)
        setSavedDone(res.current)
        setNotice(`Updated to ${res.current} by someone else`)
        onChange?.({ done: res.current, total: curTotal, unit: curUnit })
      } else {
        setCurDone(clamped)
        setSavedDone(clamped)
        setCurTotal(nextTotal)
        setCurUnit(nextUnit)
        setSetting(false)
        onChange?.({ done: clamped, total: nextTotal, unit: nextUnit })
      }
    } catch (err) {
      setCurDone(savedDone)
      setError(err instanceof Error ? err.message : 'Could not save progress')
    } finally {
      setBusy(false)
    }
  }

  function saveInitialCount(e: React.FormEvent) {
    e.preventDefault()
    const parsed = Number(draftTotal)
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError('Enter a total greater than 0.')
      return
    }
    void commit(curDone, { total: parsed, unit: draftUnit.trim() })
  }

  if (curTotal === null) {
    if (locked) return null
    if (!setting) {
      return (
        <div className="pt-1">
          <Button
            type="button"
            variant="outline"
            className="h-11 text-base"
            onClick={() => {
              setError(null)
              setSetting(true)
            }}
          >
            Set a count
          </Button>
        </div>
      )
    }
    return (
      <form onSubmit={saveInitialCount} className="mt-2 space-y-2 rounded-lg border bg-muted/40 p-3">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor={`total-${taskId}`} className="mb-1 block text-base font-medium">
              Total
            </label>
            <Input
              id={`total-${taskId}`}
              type="number"
              inputMode="decimal"
              min="1"
              step="any"
              value={draftTotal}
              onChange={(e) => setDraftTotal(e.target.value)}
              placeholder="15"
              className="h-11 text-base"
              required
            />
          </div>
          <div>
            <label htmlFor={`unit-${taskId}`} className="mb-1 block text-base font-medium">
              Unit
            </label>
            <Input
              id={`unit-${taskId}`}
              type="text"
              value={draftUnit}
              onChange={(e) => setDraftUnit(e.target.value)}
              placeholder="cables"
              className="h-11 text-base"
            />
          </div>
        </div>
        {error ? <p className="text-base text-destructive">{error}</p> : null}
        <div className="flex items-center gap-2">
          <Button type="submit" disabled={busy} className="h-11 text-base">
            Save count
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="h-11 text-base"
            onClick={() => {
              setSetting(false)
              setError(null)
            }}
          >
            Cancel
          </Button>
        </div>
      </form>
    )
  }

  const reachedTotal = curDone >= curTotal

  return (
    <div className="space-y-1.5 pt-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span
          className={`text-base font-medium ${reachedTotal ? 'text-primary' : 'text-foreground'}`}
          data-progress-label
        >
          {formatProgressLabel(curDone, curTotal, curUnit)}
        </span>
        {!locked ? (
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              className="h-11 w-11 shrink-0 p-0 text-base"
              aria-label="Decrease progress"
              disabled={busy || curDone <= 0}
              onClick={() => void commit(curDone - 1)}
            >
              <Minus className="size-5" aria-hidden />
            </Button>
            <Input
              type="number"
              inputMode="decimal"
              aria-label="Completed count"
              min={0}
              max={curTotal}
              step="any"
              value={curDone}
              disabled={busy}
              onChange={(e) => {
                const n = Number(e.target.value)
                if (Number.isFinite(n)) setCurDone(n)
              }}
              onBlur={() => {
                if (curDone !== savedDone) void commit(curDone)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
              }}
              className="h-11 w-20 text-center text-base"
            />
            <Button
              type="button"
              variant="outline"
              className="h-11 w-11 shrink-0 p-0 text-base"
              aria-label="Increase progress"
              disabled={busy || curDone >= curTotal}
              onClick={() => void commit(curDone + 1)}
            >
              <Plus className="size-5" aria-hidden />
            </Button>
          </div>
        ) : null}
      </div>
      {notice ? (
        <p role="status" className="text-base font-medium text-amber-800">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-base text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}
