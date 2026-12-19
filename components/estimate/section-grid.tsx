'use client'

import { cn } from 'cn'
import type { CustomCellRendererProps } from 'ag-grid-react'
import type { AgGridReact } from 'ag-grid-react'
import { ArrowDown, ArrowUp, BookOpen, BookPlus, Ruler, TriangleAlert, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { DataGrid, type GridColumn } from '@/components/data-grid'
import { DeviceIcon } from '@/components/device-icon'
import { useIsCoarse } from '@/lib/use-is-phone'
import { AddLineBox, type AddRequest, type Library } from '@/components/estimate/add-line-box'
import { AssemblyContentsDialog } from '@/components/estimate/assembly-contents-dialog'
import { CatalogItemDialog } from '@/components/estimate/catalog-item-dialog'
import { useLive } from '@/components/estimate/estimate-live'
import type { Checks } from '@/components/estimate/use-checks'
import { Button } from '@/components/ui/button'
import type { ComponentRow, EstimateData, EstimateEdit, LineRow } from '@/lib/estimate-data'
import type { LabourClassRow } from '@/lib/library'
import { difficultyRange, formatBp, formatCents, formatHours, parseDifficulty, parseWasteBp, roundToScale, wasteRange } from '@/lib/money'
import { assemblyUnit, roundCents, type LineTotals } from '@/lib/pricing'
import { takeoffSummary } from '@/lib/takeoff/palette'

// A line, or (part set) one of its assembly's parts, drawn under it with the line's other fields.
type GridRow = LineRow & {
  t: LineTotals
  isAssembly: boolean
  open: boolean // an assembly showing its parts
  part: ComponentRow | null
  quantity_per: number | null // a part's
  ext: { materialCostCents: number; labourHours: number } | null // a part's extended cost and hours
  takeoff: { marks: number; sheets: number } | null // marks on the drawings feed the quantity; only the database writes it
  checks: string[] // messages of open bid checks naming this line
  special: boolean // an item line at its customer's special cost
  hint: { text: string; feet: number } | null // the house-standard cable quantity, offered under the Qty
  // What a blank override cell falls back to, shown in grey.
  fallback: { className: string; rate: string; materialMarkup: string; labourMarkup: string; waste: string; difficulty: string }
  editor: { name: string; color: string } | null // someone else is editing this line now
  updatedBy: string | null // someone else changed it while it was being edited here
}

type Actions = { toggle: (id: string) => void; move: (id: string, dir: -1 | 1) => void; remove: (id: string) => void; contents: (id: string) => void; catalog: (id: string) => void; openTakeoff: (id: string) => void; setQuantity: (id: string, quantity: number) => void; readOnly: boolean }
const ActionsContext = createContext<Actions | null>(null)

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

// A takeoff-fed quantity: the number, and a button that says where it comes from and opens the takeoff on this line.
// A typed cable line: the number, and under it the house standard's quantity, written only when clicked.
function QuantityCell(p: CustomCellRendererProps<GridRow>) {
  const a = useContext(ActionsContext)
  const t = p.data?.takeoff
  const hint = p.data?.hint
  const shown = p.valueFormatted ?? String(p.value ?? '')
  if (!t && hint && a && !a.readOnly) return (
    <span className="flex flex-col items-end py-2 leading-tight">
      {shown}
      <button type="button" title="Use this quantity" className="text-right text-xs whitespace-normal text-muted-foreground underline-offset-2 hover:underline"
        onClick={() => a.setQuantity(p.data!.id, hint.feet)}>
        {hint.text}
      </button>
    </span>
  )
  if (!t || !a) return <>{shown}</>
  const label = `From takeoff: ${plural(t.marks, 'mark')} on ${plural(t.sheets, 'sheet')}. Open takeoff.`
  return (
    <span className="flex h-full items-center justify-end gap-1">
      <Button size="icon-xs" variant="ghost" aria-label={label} title={label} onClick={() => a.openTakeoff(p.data!.id)}>
        <Ruler />
      </Button>
      {p.valueFormatted}
    </span>
  )
}

// Two lines on a phone, where the pinned description column is narrow (rows are 48 px there).
const nameClass = 'truncate max-md:line-clamp-2 max-md:whitespace-normal max-md:leading-tight'

// An item line's description, with the small catalog button beside it. Shown on a locked version too: it changes the catalog, not the estimate.
function DescriptionCell(p: CustomCellRendererProps<GridRow>) {
  const a = useContext(ActionsContext)
  const d = p.data
  const who = d?.editor
    ? <span className="shrink-0 rounded px-1 text-[11px] font-medium text-white" style={{ backgroundColor: d.editor.color }}>{d.editor.name}</span>
    : d?.updatedBy ? <span role="status" className="shrink-0 rounded border px-1 text-[11px] text-muted-foreground">Updated by {d.updatedBy}</span> : null
  if (d?.part) return (
    <span className="flex h-full items-center gap-1.5 pl-5 text-muted-foreground max-md:pl-2">
      {d.part.device_type && <DeviceIcon type={d.part.device_type} style={null} className="shrink-0" />}
      <span className={nameClass}>{p.value}</span>
    </span>
  )
  const toggle = a && d?.isAssembly && (
    // 44 px to a finger (its row is 48 px then, fingerRows); the negative margin keeps the name where it was.
    <button type="button" className="flex w-4 shrink-0 items-center justify-center self-stretch text-muted-foreground pointer-coarse:-ml-3 pointer-coarse:size-11 pointer-coarse:self-center" aria-expanded={d.open}
      aria-label={`${d.open ? 'Hide' : 'Show'} parts of ${d.description}`} title={d.open ? 'Hide parts' : 'Show parts'} onClick={() => a.toggle(d.id)}>
      {d.open ? '▾' : '▸'}
    </button>
  )
  if (!a || !d || d.isAssembly) return toggle || who
    ? <span className="flex h-full items-center gap-1">{toggle}<span className={nameClass}>{p.value}</span>{who && <span className="ml-auto">{who}</span>}</span>
    : <>{p.value}</>
  const label = d.item_id ? 'Catalog item' : 'Add to catalog'
  return (
    <span className="flex h-full items-center justify-between gap-2">
      <span className={nameClass}>{p.value}</span>
      {who}
      {d.special && <span className="ml-auto shrink-0 rounded border px-1 text-[11px] text-muted-foreground">Special cost</span>}
      {/* A small amber dot instead of a wide badge, so the description keeps its room; the words show on hover and to screen readers.
          On a phone the amber Add to catalog icon says it instead, so the pinned description is not squeezed. */}
      {!d.item_id && String(p.value ?? '').trim() && <span title="New: not in catalog" className="ml-auto grid size-4 shrink-0 place-items-center max-md:hidden"><i aria-hidden className="size-2 rounded-full bg-amber-500" /><span className="sr-only">New: not in catalog</span></span>}
      {/* A small icon so the description keeps the room; the name shows on hover and to screen readers. */}
      <Button size="icon-xs" variant="ghost" className={cn('shrink-0 text-muted-foreground', !d.item_id && 'max-md:text-amber-600')} aria-label={label} title={label} onClick={() => a.catalog(d.id)}>
        {d.item_id ? <BookOpen /> : <BookPlus />}
      </Button>
    </span>
  )
}

function RowActions({ data }: CustomCellRendererProps<GridRow>) {
  const a = useContext(ActionsContext)
  if (!a || !data || data.part) return null
  return (
    <div className="flex h-full items-center gap-0.5">
      {data.isAssembly && (
        <Button size="xs" variant="outline" onClick={() => a.contents(data.id)}>
          Contents
        </Button>
      )}
      {!a.readOnly && (
        <>
          <Button size="icon-xs" variant="ghost" aria-label="Move up" title="Move up (Alt+↑)" onClick={() => a.move(data.id, -1)}>
            <ArrowUp />
          </Button>
          <Button size="icon-xs" variant="ghost" aria-label="Move down" title="Move down (Alt+↓)" onClick={() => a.move(data.id, 1)}>
            <ArrowDown />
          </Button>
          <Button size="icon-xs" variant="ghost" aria-label="Delete line" onClick={() => a.remove(data.id)}>
            <Trash2 />
          </Button>
        </>
      )}
    </div>
  )
}

// One triangle per line: the pricing warning and every open check naming the line.
const warning = (r: GridRow | undefined) => {
  const t = r?.t
  const priced = t?.missingRate
    ? 'Labor class has no rate on this estimate'
    : t?.zeroCost
      ? 'This line costs nothing: check the unit cost and hours'
      : null
  return [priced, ...(r?.checks ?? [])].filter(Boolean).join(' · ') || null
}

function Warning({ value: reason }: CustomCellRendererProps<GridRow, string | null>) {
  return reason ? (
    <span title={reason} aria-label={reason} className="flex h-full items-center text-amber-600">
      <TriangleAlert className="size-4" />
    </span>
  ) : null
}

// A blank override shows what the line falls back to, in grey; length-only cells stay empty on count lines.
// equals: never "unchanged", because the fallback moves with the settings while the cell value stays null.
const overrideCell = (fallback: (r: GridRow) => string, lengthOnly = false) => ({
  equals: () => false,
  cellRenderer: function OverrideCell(p: CustomCellRendererProps<GridRow>) {
    if (!p.data || (lengthOnly && p.data.measure !== 'length')) return null
    if (p.value == null) return <span className="text-muted-foreground">{fallback(p.data)}</span>
    return <>{p.valueFormatted ?? String(p.value)}</>
  },
})

const itemOnly = (p: { data?: GridRow }) => !p.data?.isAssembly
const lengthLine = (p: { data?: GridRow }) => !p.data?.isAssembly && p.data?.measure === 'length'
// The shared number parser takes any number; the database takes only a range of difficulty and of waste, so the cell says so instead of a failed save.
// Blank (or the '–' an empty cell opens with) clears the override; undefined drops the edit.
const rangedCell = (parse: (text: string) => number | null, range: string) => (p: { newValue: unknown }) => {
  const text = String(p.newValue ?? '').trim()
  if (text === '' || text === '–') return null
  const v = parse(text)
  if (v === null) toast.error(range)
  return v ?? undefined
}
const difficultyCell = rangedCell(parseDifficulty, difficultyRange)
const wasteCell = rangedCell(parseWasteBp, wasteRange)
const hours = (p: { value: number | null }) => (p.value == null ? '' : formatHours(p.value))

export function buildColumns(classes: LabourClassRow[]): GridColumn<GridRow>[] {
  const classNames = Object.fromEntries([['', 'Default'], ...classes.map((c) => [c.id, c.name])])
  const columns: GridColumn<GridRow>[] = [
    { colId: 'warning', headerName: '', width: 44, editable: false, valueGetter: (p) => warning(p.data), cellRenderer: Warning },
    { field: 'description', headerName: 'Description', minWidth: 220, flex: 1, pinOnPhone: true, cellRenderer: DescriptionCell, equals: () => false,
      // The left edge of the line someone else is editing, in their colour (AG Grid keeps a style until it is overwritten).
      cellStyle: (p) => ({ boxShadow: p.data?.editor ? `inset 4px 0 0 ${p.data.editor.color}` : 'none' }) },
    // The line's totals sit beside the description so they are in view without scrolling to the far right.
    { colId: 'line_cost', headerName: 'Line cost', kind: 'money', width: 110, editable: false, valueGetter: (p) => p.data?.t.costCents },
    { colId: 'line_sell', headerName: 'Line sell', kind: 'money', width: 110, editable: false, valueGetter: (p) => p.data?.t.sellCents },
    { field: 'quantity', headerName: 'Qty', kind: 'number', scale: 2, width: 110, editable: (p) => !p.data?.takeoff, cellRenderer: QuantityCell, equals: () => false, autoHeight: true },
    // A part's; editable on parts only (partEdits), never on a line, which has no such column.
    { field: 'quantity_per', headerName: 'Qty per', kind: 'number', scale: 3, width: 90, editable: false, cellRenderer: (p: CustomCellRendererProps<GridRow>) => (p.data?.part ? p.valueFormatted : null) },
    { field: 'unit', headerName: 'Unit', width: 70 },
    { field: 'unit_cost_cents', headerName: 'Unit cost', kind: 'unitCost', scale: 4, width: 110, editable: itemOnly },
    { field: 'labour_hours_per_unit', headerName: 'Labor/unit', kind: 'labour', scale: 4, width: 100, editable: itemOnly },
    {
      field: 'labour_class_id',
      headerName: 'Labor class',
      width: 130,
      editable: itemOnly,
      cellEditor: 'agSelectCellEditor',
      cellEditorParams: { values: Object.keys(classNames) },
      refData: classNames,
      ...overrideCell((r) => (r.isAssembly ? '' : r.fallback.className)),
    },
    { field: 'labour_rate_cents', headerName: 'Lab. rate', kind: 'money', nullable: true, width: 100, ...overrideCell((r) => r.fallback.rate) },
    { field: 'labour_difficulty', headerName: 'Difficulty', kind: 'number', scale: 2, nullable: true, width: 100, valueParser: difficultyCell, ...overrideCell((r) => r.fallback.difficulty) },
    { field: 'material_markup_bp', headerName: 'Mat. markup', kind: 'percent', nullable: true, width: 110, ...overrideCell((r) => r.fallback.materialMarkup) },
    { field: 'labour_markup_bp', headerName: 'Lab. markup', kind: 'percent', nullable: true, width: 110, ...overrideCell((r) => r.fallback.labourMarkup) },
    { field: 'run_count', headerName: 'Runs', kind: 'number', scale: 0, nullable: true, width: 80, editable: lengthLine, ...overrideCell(() => '', true) },
    { field: 'drop_per_run', headerName: 'Drop/run', kind: 'number', scale: 2, nullable: true, width: 90, editable: lengthLine, ...overrideCell(() => '', true) },
    { field: 'waste_bp', headerName: 'Waste %', kind: 'percent', nullable: true, width: 90, valueParser: wasteCell, ...overrideCell((r) => r.fallback.waste) },
    // A part's: its share of the line's, with the line's waste and difficulty (as priceLine), so the parts add up to the line.
    { colId: 'material_cost', headerName: 'Material cost', kind: 'money', width: 120, editable: false,
      valueGetter: (p) => (p.data?.part ? p.data.ext!.materialCostCents : p.data?.t.materialCostCents) },
    { colId: 'line_hours', headerName: 'Labor hrs', kind: 'number', width: 100, editable: false, valueFormatter: hours,
      valueGetter: (p) => (p.data?.part ? p.data.ext!.labourHours : p.data?.t.labourHours) },
    { headerName: 'Labor cost', kind: 'money', width: 110, editable: false, valueGetter: (p) => p.data?.t.labourCostCents },
    { colId: 'labour_sell', headerName: 'Labor sell', kind: 'money', width: 110, editable: false, valueGetter: (p) => p.data?.t.labourSellCents },
    { headerName: 'Gross margin', kind: 'percent', width: 110, editable: false, valueGetter: (p) => p.data?.t.grossMarginBp },
    { headerName: 'Net margin', kind: 'percent', width: 100, editable: false, valueGetter: (p) => p.data?.t.marginBp },
    // 244: an assembly's Contents button and three 44px touch-sized icon buttons, inside the cell's padding.
    { headerName: '', width: 244, editable: false, cellRenderer: RowActions },
  ]
  // A part row shows only its own cells and edits only qty per, cost and labour; the rest are the line's.
  return columns.map((c) => {
    const id = c.colId ?? c.field ?? ''
    const own = c.editable
    return {
      ...c,
      sortable: false, // lines keep their own order (sort_order)
      editable: (p) => (p.data?.part ? partEdits.has(id) : typeof own === 'function' ? own(p) : own ?? true),
      ...(!partShows.has(id) && { cellRendererSelector: (p) => (p.data?.part ? { component: Blank } : undefined) }),
    }
  })
}

const Blank = () => null
const partEdits = new Set(['quantity_per', 'unit_cost_cents', 'labour_hours_per_unit'])
const partShows = new Set(['description', 'quantity', 'unit', 'material_cost', 'line_hours', ...partEdits])

const bySort = <T extends { sort_order: number }>(a: T, b: T) => a.sort_order - b.sort_order
const componentsOf = (lineId: string, all: ComponentRow[]) => all.filter((c) => c.line_id === lineId).sort(bySort)

// A part drawn under its assembly: its own name, unit, cost and labour; qty is qty per × the assembly's qty.
const partRow = (line: GridRow, c: ComponentRow, difficulty: number): GridRow => ({
  ...line,
  id: `part:${c.id}`,
  description: c.description,
  unit: c.unit,
  quantity: roundToScale(c.quantity_per * line.quantity, 4),
  quantity_per: c.quantity_per,
  ext: {
    materialCostCents: roundCents(line.t.materialQty * c.quantity_per * c.unit_cost_cents),
    labourHours: roundToScale(line.quantity * c.quantity_per * c.labour_hours_per_unit * difficulty, 4),
  },
  unit_cost_cents: c.unit_cost_cents,
  labour_hours_per_unit: c.labour_hours_per_unit,
  labour_class_id: c.labour_class_id,
  isAssembly: false, open: false, part: c, takeoff: null, checks: [], special: false, hint: null, editor: null, updatedBy: null,
})

export function buildRows({ lines, data, totals, classes, checks, library, live, collapsed }: {
  lines: LineRow[] // of one section, in order
  data: EstimateData
  totals: LineTotals[]
  classes: LabourClassRow[]
  checks?: Pick<Checks, 'byLine' | 'hint'>
  library: Library
  live?: ReturnType<typeof useLive>
  collapsed: Set<string>
}): GridRow[] {
  const v = data.version
  const names = Object.fromEntries(classes.map((c) => [c.id, c.name]))
  const takeoff = takeoffSummary(data.marks)
  return lines.flatMap((l) => {
    const parts = componentsOf(l.id, data.components)
    const isAssembly = parts.length > 0
    const unit = isAssembly
      ? assemblyUnit(parts.map((c) => ({ quantityPer: c.quantity_per, unitCostCents: c.unit_cost_cents, labourHoursPerUnit: c.labour_hours_per_unit, labourClassId: c.labour_class_id })))
      : null
    const classId = l.labour_class_id ?? v.default_labour_class_id ?? ''
    const rate = data.rates[classId]
    const row: GridRow = {
      ...l,
      unit_cost_cents: unit?.unitCostCents ?? l.unit_cost_cents,
      labour_hours_per_unit: unit?.labourHoursPerUnit ?? l.labour_hours_per_unit,
      t: totals.find((t) => t.id === l.id)!,
      isAssembly,
      open: isAssembly && !collapsed.has(l.id),
      part: null,
      quantity_per: null,
      ext: null,
      takeoff: takeoff[l.id] ?? null,
      checks: checks?.byLine.get(l.id) ?? [],
      special: !isAssembly && !!l.item_id && library.specialCosts?.get(l.item_id) === Number(l.unit_cost_cents),
      hint: takeoff[l.id] ? null : (() => {
        const h = checks?.hint(l.id) ?? null
        return h && h.feet !== l.quantity ? h : null // already that quantity: nothing to offer
      })(),
      fallback: {
        className: names[classId] ?? '',
        rate: isAssembly ? '' : rate === undefined ? 'No rate' : formatCents(rate),
        materialMarkup: formatBp(v.material_markup_bp),
        labourMarkup: formatBp(v.labour_markup_bp),
        waste: formatBp(l.measure === 'length' ? v.cable_waste_bp : v.material_waste_bp),
        difficulty: String(v.labour_difficulty),
      },
      editor: (() => {
        const p = live?.others.find((o) => o.lineId === l.id)
        return p ? { name: p.name.split(/\s+/)[0], color: p.color } : null
      })(),
      updatedBy: live?.updatedBy[l.id] ?? null,
    }
    const difficulty = l.labour_difficulty ?? v.labour_difficulty // as priceLine
    return [row, ...(row.open ? parts.map((c) => partRow(row, c, difficulty)) : [])]
  })
}

const nullable = new Set(['labour_class_id'])
const notPart = (r: GridRow) => !r.part
// A finger gets 44 px for the ▸/▾ toggle and a part row: 48 px rows for an assembly and its parts.
const fingerRows = (r: GridRow) => (r.part || r.isAssembly ? 48 : undefined)
// A part's cell is its component's (as in Assembly contents); a line's, the line's.
export const cellEdit = (row: GridRow, field: string, value: unknown): EstimateEdit => row.part
  ? { type: 'component.update', id: row.part.id, patch: { [field]: value } }
  : { type: 'line.update', id: row.id, patch: { [field]: nullable.has(field) ? value || null : value } }

export function SectionGrid({ sectionId, data, totals, classes, library, readOnly, edit, onOpenTakeoff, checks, addRequest, focus: focusRequest, onTick }: {
  sectionId: string
  library: Library // for AddLineBox, and the Special cost tag
  data: EstimateData
  totals: LineTotals[]
  classes: LabourClassRow[] // must be loaded before the grid renders (AG Grid does not redraw on refData change)
  readOnly: boolean
  edit: (e: EstimateEdit) => void
  onOpenTakeoff: (lineId: string) => void
  checks?: Pick<Checks, 'byLine' | 'hint'>
  addRequest?: AddRequest | null // a check's Fix for this section
  focus?: { lineId: string; col: string; n: number } | null // a change of n focuses that cell, when the line is in this section
  onTick?: (lineIds: string[]) => void // row checkboxes, for Save as assembly (shown on a locked version too: it changes no line)
}) {
  const columns = useMemo(() => buildColumns(classes), [classes])
  const live = useLive()
  const coarse = useIsCoarse()
  const lines = useMemo(() => data.lines.filter((l) => l.section_id === sectionId).sort(bySort), [data.lines, sectionId])
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set()) // assemblies with their parts hidden, this browser only
  const rows = useMemo(
    () => buildRows({ lines, data, totals, classes, checks, library, live, collapsed }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lines, data.components, data.marks, data.rates, data.version, totals, classes, checks, library.specialCosts, live?.others, live?.updatedBy, collapsed])

  const grid = useRef<AgGridReact<GridRow>>(null)
  const [focus, setFocus] = useState<{ id: string; col: string } | null>(null)
  const [contentsId, setContentsId] = useState<string | null>(null)
  // A request made just before this grid mounted (Fix from the Proposal tab switches to the lines) still applies.
  const [seenFocus, setSeenFocus] = useState(() => focusRequest && Date.now() - focusRequest.n < 2000 ? undefined : focusRequest?.n)
  if (focusRequest && focusRequest.n !== seenFocus) {
    setSeenFocus(focusRequest.n)
    const { lineId, col } = focusRequest
    // An assembly's cost and hours are its components', edited in its contents, not in its own read-only cells.
    if (lines.some((l) => l.id === lineId)) {
      if ((col === 'unit_cost_cents' || col === 'labour_hours_per_unit') && data.components.some((c) => c.line_id === lineId)) setContentsId(lineId)
      else setFocus({ id: lineId, col })
    }
  }
  useEffect(() => {
    const api = grid.current?.api
    const node = focus ? api?.getRowNode(focus.id) : undefined
    if (!api || !focus || node?.rowIndex == null) return
    api.ensureIndexVisible(node.rowIndex)
    api.setFocusedCell(node.rowIndex, focus.col)
    setFocus(null)
  }, [focus, rows])

  // shortcut: float midpoints for ordering; renumber the section if two neighbours ever get closer than 1e-6.
  function move(id: string, dir: -1 | 1): boolean {
    const i = lines.findIndex((l) => l.id === id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= lines.length) return false
    const near = lines[j], far = lines[j + dir]
    const sort_order = far ? (near.sort_order + far.sort_order) / 2 : near.sort_order + dir
    edit({ type: 'line.update', id, patch: { sort_order } })
    return true
  }

  const [catalogId, setCatalogId] = useState<string | null>(null)
  const actions = useMemo<Actions>(
    () => ({
      toggle: (id) => setCollapsed((c) => {
        const n = new Set(c)
        if (!n.delete(id)) n.add(id)
        return n
      }),
      move,
      remove: (id) => {
        const t = rows.find((r) => r.id === id)?.takeoff
        if (t && !confirm(`This line has ${plural(t.marks, 'mark')} on the drawings. Deleting it removes them.`)) return
        edit({ type: 'line.delete', id })
      },
      contents: setContentsId,
      catalog: setCatalogId,
      openTakeoff: onOpenTakeoff,
      setQuantity: (id, quantity) => edit({ type: 'line.update', id, patch: { quantity } }),
      readOnly,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lines, rows, edit, onOpenTakeoff, readOnly],
  )

  function onKeyDown(e: React.KeyboardEvent) {
    if (readOnly || !e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
    const api = grid.current?.api
    const cell = api?.getFocusedCell()
    const id = cell ? api?.getDisplayedRowAtIndex(cell.rowIndex)?.data?.id : undefined
    if (!api || !cell || !id || api.getEditingCells().length) return
    e.preventDefault()
    e.stopPropagation()
    const dir = e.key === 'ArrowUp' ? -1 : 1
    // By id, not row index: an open assembly's parts sit between lines.
    if (move(id, dir)) setFocus({ id, col: cell.column.getColId() })
  }

  const contentsLine = lines.find((l) => l.id === contentsId)
  return (
    <ActionsContext value={actions}>
      <div onKeyDownCapture={onKeyDown}>
        <DataGrid
          grid={grid}
          rows={rows}
          columns={columns}
          readOnly={readOnly}
          onSelectionChange={onTick}
          onEditingChange={live ? ((id) => live.setEditing(id?.startsWith('part:') ? rows.find((r) => r.id === id)?.part?.line_id ?? null : id)) : undefined}
          selectable={notPart}
          rowHeight={coarse ? fingerRows : undefined}
          onCellEdit={(row, field, value) => edit(cellEdit(row, field, value))}
        />
      </div>
      {!readOnly && (
        <AddLineBox
          library={library}
          versionId={data.version.id}
          sectionId={sectionId}
          nextSort={(lines.at(-1)?.sort_order ?? 0) + 1}
          request={addRequest}
          onAdd={(line, components) => {
            edit({ type: 'line.add', line, components })
            setFocus({ id: line.id, col: line.description ? 'quantity' : 'description' }) // a blank line starts at its name
          }}
        />
      )}
      <AssemblyContentsDialog
        line={contentsLine}
        components={contentsLine ? componentsOf(contentsLine.id, data.components) : []}
        readOnly={readOnly}
        onClose={() => setContentsId(null)}
        edit={edit}
      />
      <CatalogItemDialog
        line={lines.find((l) => l.id === catalogId)}
        items={library.items}
        classes={classes}
        readOnly={readOnly}
        specialCosts={library.specialCosts}
        onClose={() => setCatalogId(null)}
        edit={edit}
      />
    </ActionsContext>
  )
}
