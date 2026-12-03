'use client'
// Crew-safe drawing of the Smart Gantt (job Plan and /schedule?view=gantt): plain CSS boxes, no chart library.
// The chart scrolls sideways inside itself; the labels stay put.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Button } from '@/components/ui/button'
import { addCalendarDays, phoenixToday } from '@/lib/az-clock'
import { daysBetween, isWeekend } from '@/lib/gantt'

export interface ChartRow {
  id: string
  label: string
  status?: string          // "50% · On track"
  late?: boolean
  level?: 0 | 1            // 1 = a task under a milestone
  plannedStart: string | null
  plannedEnd: string | null
  actual: [string, string][]
  projectedEnd?: string | null
  onOpen?: () => void
  onTargets?: (start: string, end: string) => void   // the office drags the planned bar's ends
}

type Zoom = 'week' | 'month'
const DAY_PX: Record<Zoom, number> = { week: 32, month: 10 }
const LABEL_PX = 150
const monday = (d: string) => { let x = d; while (new Date(`${x}T00:00:00Z`).getUTCDay() !== 1) x = addCalendarDays(x, -1); return x }
const short = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })
const letter = (d: string) => 'SMTWTFS'[new Date(`${d}T00:00:00Z`).getUTCDay()]

export function GanttChart({ rows, label, empty = 'Nothing to show yet.' }: { rows: ChartRow[]; label: string; empty?: string }) {
  const [zoom, setZoom] = useState<Zoom>('week')
  const [drag, setDrag] = useState<{ id: string; start: string; end: string } | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const today = phoenixToday()
  const px = DAY_PX[zoom]

  const dates = rows.flatMap((r) => [r.plannedStart, r.plannedEnd, r.projectedEnd, ...r.actual.flat()]).filter((d): d is string => !!d)
  const first = monday(addCalendarDays([today, ...dates].sort()[0], -3))
  const last = addCalendarDays([today, ...dates].sort().at(-1)!, zoom === 'week' ? 7 : 21)
  const days = Array.from({ length: daysBetween(first, last) + 1 }, (_, i) => addCalendarDays(first, i))
  const x = (d: string) => daysBetween(first, d) * px
  const width = (a: string, b: string) => (daysBetween(a, b) + 1) * px

  // Open on today (two days before it at the left edge) and again after a zoom.
  useEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = Math.max(0, x(today) - 2 * px)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, first])

  const startDrag = (e: ReactPointerEvent, row: ChartRow, edge: 'start' | 'end') => {
    if (!row.onTargets || !row.plannedStart || !row.plannedEnd) return
    e.preventDefault()
    const el = e.currentTarget as HTMLElement
    el.setPointerCapture(e.pointerId)
    const from = e.clientX
    const orig = { start: row.plannedStart, end: row.plannedEnd }
    let now = orig
    const move = (ev: PointerEvent) => {
      const by = Math.round((ev.clientX - from) / px)
      now = edge === 'start'
        ? { start: [addCalendarDays(orig.start, by), orig.end].sort()[0], end: orig.end }
        : { start: orig.start, end: [addCalendarDays(orig.end, by), orig.start].sort().at(-1)! }
      setDrag({ id: row.id, ...now })
    }
    const up = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      setDrag(null)
      if (now.start !== orig.start || now.end !== orig.end) row.onTargets!(now.start, now.end)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }
  const nudge = (row: ChartRow, edge: 'start' | 'end', by: number) => {
    if (!row.onTargets || !row.plannedStart || !row.plannedEnd) return
    const start = edge === 'start' ? addCalendarDays(row.plannedStart, by) : row.plannedStart
    const end = edge === 'end' ? addCalendarDays(row.plannedEnd, by) : row.plannedEnd
    if (start <= end) row.onTargets(start, end)
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted-foreground">
          <span className="mr-1 inline-block h-2.5 w-4 rounded-sm border border-sky-500 bg-sky-100 align-middle" /> Planned
          <span className="mr-1 ml-3 inline-block h-2.5 w-4 rounded-sm bg-emerald-600 align-middle" /> Worked
          <span className="mr-1 ml-3 inline-block h-2.5 w-4 rounded-sm border-2 border-dashed border-slate-500 align-middle" /> Projected
        </span>
        <span role="group" aria-label="Zoom" className="ml-auto flex gap-1">
          {(['week', 'month'] as const).map((z) => (
            <Button key={z} type="button" size="sm" variant={zoom === z ? 'default' : 'outline'} aria-pressed={zoom === z}
              className="h-11 max-sm:min-w-16 sm:h-8" onClick={() => setZoom(z)}>{z === 'week' ? 'Week' : 'Month'}</Button>
          ))}
        </span>
      </div>
      {rows.length === 0 ? <p className="text-muted-foreground">{empty}</p> : (
        <div ref={scroller} className="relative max-w-full overflow-x-auto rounded-md border" data-testid="gantt-scroll" role="region" aria-label={label} tabIndex={0}>
          <div className="relative" style={{ width: LABEL_PX + days.length * px }}>
            {/* weekends and today, behind the bars */}
            {days.map((d) => isWeekend(d) && (
              <div key={d} aria-hidden data-testid="gantt-weekend" className="absolute top-0 bottom-0 bg-muted/70" style={{ left: LABEL_PX + x(d), width: px }} />
            ))}
            <div aria-hidden data-testid="gantt-today" className="absolute top-0 bottom-0 z-[5] w-0.5 bg-red-500" style={{ left: LABEL_PX + x(today) + px / 2 }} />

            <div className="sticky top-0 flex h-8 border-b text-xs text-muted-foreground">
              <div className="sticky left-0 z-10 shrink-0 border-r bg-background" style={{ width: LABEL_PX }} />
              {days.map((d) => (
                <div key={d} className="relative shrink-0 text-center leading-8" style={{ width: px }}>
                  {zoom === 'week' ? `${letter(d)}${Number(d.slice(8))}`
                    : new Date(`${d}T00:00:00Z`).getUTCDay() === 1 && <span className="absolute left-0 whitespace-nowrap pl-0.5">{short(d)}</span>}
                </div>
              ))}
            </div>

            {rows.map((r) => {
              const live = drag?.id === r.id ? drag : null
              const ps = live?.start ?? r.plannedStart
              const pe = live?.end ?? r.plannedEnd
              const projFrom = [today, ...r.actual.flat()].sort().at(-1)!
              return (
                <div key={r.id} className={`relative flex border-b last:border-0 ${r.level ? 'h-9' : 'h-12'}`} data-testid="gantt-row" data-row={r.id}>
                  <div className={`sticky left-0 z-10 flex shrink-0 flex-col justify-center border-r bg-background px-2 ${r.level ? 'pl-5 text-sm' : ''}`} style={{ width: LABEL_PX }}>
                    {r.onOpen
                      ? <button type="button" className="truncate text-left font-medium underline-offset-2 hover:underline" onClick={r.onOpen}>{r.label}</button>
                      : <span className="truncate">{r.label}</span>}
                    {r.status && <span data-testid="gantt-status" className={`truncate text-xs ${r.late ? 'font-semibold text-destructive' : 'text-muted-foreground'}`}>{r.status}</span>}
                  </div>
                  <div className="relative flex-1">
                    {ps && pe && (
                      <button type="button" data-testid="gantt-planned" data-start={ps} data-end={pe} tabIndex={r.onOpen ? 0 : -1}
                        aria-label={`${r.label}: planned ${short(ps)} to ${short(pe)}`} onClick={r.onOpen}
                        className={`absolute top-1.5 h-3 rounded-sm border ${r.late ? 'border-red-500 bg-red-100' : 'border-sky-500 bg-sky-100'}`}
                        style={{ left: x(ps), width: width(ps, pe) }} />
                    )}
                    {r.onTargets && ps && pe && (['start', 'end'] as const).map((edge) => (
                      <span key={edge} role="slider" tabIndex={0} aria-label={`Move the ${edge} of ${r.label}`} data-testid={`gantt-drag-${edge}`}
                        aria-valuetext={short(edge === 'start' ? ps : pe)} aria-valuenow={daysBetween(first, edge === 'start' ? ps : pe)}
                        className="absolute top-0 z-[6] h-6 w-4 cursor-ew-resize touch-none rounded-sm bg-sky-600/80 focus-visible:ring-2 focus-visible:ring-ring"
                        style={{ left: edge === 'start' ? x(ps) - 8 : x(pe) + px - 8 }}
                        onPointerDown={(e) => startDrag(e, r, edge)}
                        onKeyDown={(e) => {
                          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); nudge(r, edge, e.key === 'ArrowLeft' ? -1 : 1) }
                        }} />
                    ))}
                    {r.actual.map(([a, b]) => (
                      <div key={a} data-testid="gantt-actual" data-day={a} className="absolute top-5 h-3 rounded-sm bg-emerald-600" style={{ left: x(a) + 1, width: width(a, b) - 2 }} />
                    ))}
                    {r.projectedEnd && r.projectedEnd >= projFrom && (
                      <div data-testid="gantt-projected" data-end={r.projectedEnd}
                        className={`absolute top-5 h-3 rounded-sm border-2 border-dashed ${r.late ? 'border-red-500' : 'border-slate-500'}`}
                        style={{ left: x(projFrom), width: width(projFrom, r.projectedEnd) }} />
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
