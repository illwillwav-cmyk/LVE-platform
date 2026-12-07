'use client'

import { useEffect, useRef, useState } from 'react'
import { CARD_BODY, StudioCard } from '@/components/ui/studio-page'
import { addCalendarDays, phoenixDay } from '@/lib/az-clock'
import { formatDayShort } from '@/lib/home'
import type { LaborBurn } from '@/lib/job-overview'
import { Legend } from './progress-by-system'

const H = 220, L = 40, R = 12, T = 14, B = 26
const LEGEND = [['Used', 'bg-navy'], ['Earned', 'bg-status-done'], ['Plan', 'bg-ink-muted']] as const
const h = (n: number) => `${Math.round(n)} h`
const monthDay = (key: string) => formatDayShort(key).replace(/^\w+,?\s/, '')
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000)

// Hours used each week against the bid, the plan and earned hours (one marker at today: tasks have no done date).
export function LaborBurnCard({ burn, bidHours, pct, bySection, now }: {
  burn: LaborBurn; bidHours: number | null; pct: number; bySection: { name: string; used: number; bid: number; earned: number }[]; now: Date
}) {
  const hasBid = !!bidHours && bidHours > 0
  return (
    <StudioCard title="Labor burn" count={hasBid ? `${Math.round(bidHours)} h budget` : undefined} actions={hasBid && burn.weeks.length > 0 && <Legend items={LEGEND} />}>
      <div className={`${CARD_BODY} flex flex-col gap-4 text-sm max-sm:text-base`}>
        {burn.weeks.length === 0 ? (
          <p className="text-ink-muted">No hours yet. They appear here after the crew&apos;s first check-out.</p>
        ) : hasBid ? (
          <Chart burn={burn} bid={bidHours} now={now} />
        ) : null}
        {!hasBid && burn.weeks.length > 0 && <p className="text-ink-muted">{h(burn.used)} used. No bid hours to compare against.</p>}
        {hasBid && (
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 [&_dd]:text-base [&_dd]:font-semibold [&_dd]:text-ink [&_dd]:tabular-nums [&_dt]:text-xs [&_dt]:text-ink-muted max-sm:[&_dt]:text-base">
            <div><dt>Used</dt><dd>{h(burn.used)} <small className="font-normal text-ink-muted">of {Math.round(bidHours)}</small></dd></div>
            <div><dt>Earned ({Math.round(pct * 100)}%)</dt><dd>{h(burn.earned)}</dd></div>
            <div><dt>Variance</dt><dd className={burn.variance > 0 ? 'text-status-block-ink!' : 'text-status-done-ink!'}>{burn.variance > 0 ? '+' : burn.variance < 0 ? '−' : ''}{h(Math.abs(burn.variance))}</dd></div>
            <div><dt>Forecast at finish</dt><dd>{burn.forecast === null ? '—' : h(burn.forecast)}</dd></div>
          </dl>
        )}
        {hasBid && bySection.length > 0 && (
          <div className="flex flex-col gap-2.5 border-t border-line2 pt-3.5">
            <div className="flex flex-wrap justify-between gap-2 text-xs text-ink-muted max-sm:text-base">
              <b className="text-[13px] text-ink max-sm:text-base">Hours by system</b><span>bar = used · tick = earned</span>
            </div>
            {bySection.map((s) => {
              const over = s.used - s.earned > 1
              return (
                <div key={s.name} className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)_auto] items-center gap-3 text-xs max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:text-base">
                  <span className="truncate text-ink2">{s.name}</span>
                  <span className="relative h-2 rounded-full bg-sunken max-sm:order-last max-sm:col-span-2">
                    <i className={`block h-full rounded-full ${over ? 'bg-status-block' : 'bg-navy'}`} style={{ width: `${Math.min(100, (s.used / s.bid) * 100)}%` }} />
                    <b aria-hidden className="absolute -top-0.5 h-3 w-0.5 bg-ink" style={{ left: `${Math.min(100, (s.earned / s.bid) * 100)}%` }} />
                  </span>
                  <span className="text-right text-ink2 tabular-nums">{Math.round(s.used)} / {Math.round(s.bid)} h{over && <b className="ml-1 text-status-block-ink">+{Math.round(s.used - s.earned)}</b>}</span>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </StudioCard>
  )
}

function Chart({ burn, bid, now }: { burn: LaborBurn; bid: number; now: Date }) {
  // Draw at the card's real width so the chart stays 220 px tall with 11 px labels instead of scaling up on wide screens.
  const box = useRef<HTMLDivElement>(null)
  const [W, setW] = useState(620)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const today = phoenixDay(now)
  const start = [burn.weeks[0].weekStart, burn.planLine?.[0].day].filter((d): d is string => !!d).sort()[0]
  const end = [today, burn.planLine?.[1].day].filter((d): d is string => !!d).sort().at(-1)!
  const span = Math.max(7, daysBetween(start, end))
  const max = Math.max(bid, burn.used, 1) * 1.1
  const step = max > 200 ? 50 : max > 60 ? 20 : max > 20 ? 10 : 5
  const x = (day: string) => L + ((W - L - R) * daysBetween(start, day)) / span
  const y = (hours: number) => T + (H - T - B) * (1 - hours / max)
  const used = [[start, 0] as const, ...burn.weeks.map((w) => {
    const endOfWeek = addCalendarDays(w.weekStart, 6)
    return [endOfWeek < today ? endOfWeek : today, w.usedCum] as const
  })]
  const path = used.map(([d, v], i) => `${i ? 'L' : 'M'}${x(d).toFixed(1)} ${y(v).toFixed(1)}`).join('')
  const ticks = Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step)
  const mondays: string[] = []
  for (let d = burn.weeks[0].weekStart; d <= end; d = addCalendarDays(d, 7)) if (d >= start) mondays.push(d)
  const label = `Labor burn: ${h(burn.used)} of ${h(bid)} used, ${h(burn.earned)} earned`
  return (
    <div ref={box}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={label} className="block text-[11px] [&_text]:fill-ink-muted [&_text]:max-sm:hidden">
        {ticks.map((t) => (
          <g key={t}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="stroke-line2" /><text x={L - 6} y={y(t) + 4} textAnchor="end">{t}</text></g>
        ))}
        {mondays.map((d, i) => (mondays.length <= 8 || i % Math.ceil(mondays.length / 8) === 0) && <text key={d} x={x(d)} y={H - 6} textAnchor="middle">{monthDay(d)}</text>)}
        <line x1={L} x2={W - R} y1={y(bid)} y2={y(bid)} className="stroke-status-block" strokeDasharray="2 3" />
        <text x={W - R} y={y(bid) - 5} textAnchor="end" className="fill-status-block-ink! font-semibold">Budget {h(bid)}</text>
        {burn.planLine && <line x1={x(burn.planLine[0].day)} y1={y(0)} x2={x(burn.planLine[1].day)} y2={y(bid)} className="stroke-ink-muted" strokeDasharray="5 4" />}
        <path d={`${path}L${x(used.at(-1)![0]).toFixed(1)} ${y(0)}L${x(start)} ${y(0)}Z`} className="fill-navy/10" />
        <path d={path} fill="none" className="stroke-navy" strokeWidth={2} />
        <line x1={x(today)} x2={x(today)} y1={T} y2={y(0)} className="stroke-ink" strokeDasharray="2 2" opacity={0.5} />
        <text x={x(today) - 4} y={y(0) - 6} textAnchor="end">Today · {monthDay(today)}</text>
        <circle cx={x(today)} cy={y(burn.earned)} r={4} className="fill-status-done" />
        <text x={x(today) - 8} y={Math.min(y(burn.earned) + 16, y(0) - 22)} textAnchor="end">{h(burn.used)} used · {h(burn.earned)} earned</text>
      </svg>
      <p aria-hidden className="mt-1 flex justify-between text-base text-ink-muted sm:hidden"><span>{monthDay(start)}</span><span>{monthDay(end)}</span></p>
    </div>
  )
}
