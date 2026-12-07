'use client'

import { Fragment } from 'react'
import { DeviceIcon } from '@/components/device-icon'
import { AddLineBox, type Library } from '@/components/estimate/add-line-box'
import { Input } from '@/components/ui/input'
import { STYLE_LABEL, STYLES_FOR, type DeviceStyle } from '@/lib/device-types'
import type { ComponentRow, EstimateData, LineRow } from '@/lib/estimate-data'
import { styleOf } from '@/lib/takeoff/style'
import type { PaletteRow } from '@/lib/takeoff/palette'
import { MarkSymbol } from './marks-layer'

// The takeoff items: every line of the version, by section. A row is made active by a click or its number key.
export function Palette({ data, rows, library, activeLineId, onActive, filter, onFilter, onlyActive, onOnlyActive, onAdd, onLineStyle, readOnly }: {
  data: EstimateData; rows: PaletteRow[]; library: Library
  activeLineId: string | null; onActive: (id: string | null) => void
  filter: string; onFilter: (f: string) => void; onlyActive: boolean; onOnlyActive: (on: boolean) => void
  onAdd: (line: LineRow, components: ComponentRow[]) => void; onLineStyle?: (lineId: string, style: DeviceStyle | null) => void; readOnly: boolean
}) {
  const sections = [...data.sections].sort((a, b) => a.sort_order - b.sort_order)
  const activeSection = data.lines.find((l) => l.id === activeLineId)?.section_id
  const addTo = sections.find((s) => s.id === activeSection) ?? sections[0]
  const groups = sections.map((s) => ({ s, rows: rows.filter((r) => r.sectionId === s.id) })).filter((g) => g.rows.length)
  const toggle = (id: string) => onActive(id === activeLineId ? null : id)

  return (
    <div className="flex min-w-0 flex-col gap-2 lg:min-h-0">
      <Input aria-label="Find takeoff items" placeholder="Find…" value={filter} onChange={(e) => onFilter(e.target.value)} className="h-8" />
      <div role="listbox" aria-label="Takeoff items" className="flex flex-col gap-2 overflow-y-auto lg:min-h-0 lg:flex-1">
        {groups.map(({ s, rows }) => (
          <div key={s.id} role="group" aria-label={s.name || 'Untitled section'}>
            <div className="px-1 pb-1 text-xs font-medium text-muted-foreground">{s.name || 'Untitled section'}</div>
            {rows.map((r) => {
              const active = r.lineId === activeLineId
              const length = r.measure === 'length', unit = length ? 'ft' : r.unit   // a length line's quantity is feet
              // Runs drawn on every sheet: the number to type into the line's Runs.
              const runs = length ? data.marks.filter((m) => m.line_id === r.lineId).length : 0
              const sheet = `on this sheet: ${r.onSheet}${length ? ` ft · ${runs} runs in all` : ''}`
              // This line's own style, over its item's (an editable version only): the icon on the drawings.
              // A count line with a device type shows its icon; length lines (runs) keep their shapes.
              const device = r.measure === 'count' ? r.deviceType : null
              const styles = active && !readOnly && onLineStyle && device ? STYLES_FOR[device] : undefined
              return (<Fragment key={r.lineId}>
                <div role="option" aria-selected={active} tabIndex={0}
                  aria-label={`${r.description || 'Untitled line'}, ${r.total} ${unit}, ${sheet}`}
                  onClick={() => toggle(r.lineId)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); toggle(r.lineId) } }}
                  className="flex cursor-pointer items-start gap-2 rounded-md px-1.5 py-1 text-xs hover:bg-muted aria-selected:bg-primary/10 aria-selected:ring-1 aria-selected:ring-primary">
                  <span className="w-3 shrink-0 pt-0.5 text-muted-foreground tabular-nums">{r.key ?? ''}</span>
                  {device
                    ? <span className={r.style === null ? 'mt-0.5 shrink-0 text-muted-foreground' : 'mt-0.5 shrink-0'}
                      style={r.style === null ? undefined : { color: styleOf(r.style).colour }}><DeviceIcon type={device} style={r.deviceStyle} className="size-4" /></span>
                    : <svg viewBox="-8 -8 16 16" className="mt-0.5 size-4 shrink-0" aria-hidden><MarkSymbol style={r.style} /></svg>}
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">{r.description || 'Untitled line'}</span>
                    <span className="text-muted-foreground">{sheet}</span>
                  </span>
                  <span className="shrink-0 tabular-nums">{r.total} {unit}</span>
                </div>
                {styles && (
                  <label className="flex items-center gap-2 px-1.5 py-1 pl-6 text-xs text-muted-foreground">Style
                    <select className="h-7 min-w-0 flex-1 rounded-md border border-input bg-transparent px-1 text-xs text-foreground"
                      value={r.lineStyle ?? ''} onChange={(e) => onLineStyle!(r.lineId, (e.target.value || null) as DeviceStyle | null)}>
                      <option value="">Item&apos;s style</option>
                      {styles.map((st) => <option key={st} value={st}>{STYLE_LABEL[st]}</option>)}
                    </select>
                  </label>
                )}
              </Fragment>)
            })}
          </div>
        ))}
        {!rows.length && <p className="px-1 text-xs text-muted-foreground">{filter ? 'No line matches.' : 'No lines yet.'}</p>}
      </div>
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={onlyActive} onChange={(e) => onOnlyActive(e.target.checked)} /> Show only the active item
      </label>
      {!readOnly && (addTo ? (
        <AddLineBox library={library} versionId={data.version.id} sectionId={addTo.id} quantity={0}
          nextSort={Math.max(0, ...data.lines.filter((l) => l.section_id === addTo.id).map((l) => l.sort_order)) + 1}
          onAdd={onAdd} />
      ) : <p className="text-xs text-muted-foreground">Add a section on the Lines tab first.</p>)}
    </div>
  )
}
