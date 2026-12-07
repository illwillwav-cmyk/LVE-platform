'use client'

import {
  AllCommunityModule,
  ModuleRegistry,
  themeQuartz,
  type CellEditingStartedEvent,
  type CellEditRequestEvent,
  type ColDef,
  type IRowNode,
  type SelectionChangedEvent,
} from 'ag-grid-community'
import { AgGridReact } from 'ag-grid-react'
import { useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import { toast } from 'sonner'
import { useIsPhone } from '@/lib/use-is-phone'
import {
  formatBp,
  formatCents,
  formatLabourPerUnit,
  labourHint,
  formatUnitCost,
  parseLabourHours,
  parseMoneyToCents,
  parseNumber,
  parsePercentToBp,
  parseUnitCostToCents,
  roundToScale,
} from '@/lib/money'

ModuleRegistry.registerModules([AllCommunityModule])

// nullable: an emptied or Deleted cell saves null (back to the default) instead of 0 (ruling R1).
// scale: decimal places of the database column; typed values are rounded to it, so screen and database agree (R14).
// pinOnPhone: on a phone-width screen the column stays put at the left while the others scroll under a finger.
export type GridColumn<T> = ColDef<T> & {
  kind?: 'text' | 'number' | 'money' | 'unitCost' | 'percent' | 'labour'
  nullable?: boolean
  scale?: number
  pinOnPhone?: boolean
}


const theme = themeQuartz.withParams({
  fontFamily: 'inherit',
  headerFontFamily: 'inherit',
  borderColor: 'var(--border)',
  backgroundColor: 'var(--background)',
  foregroundColor: 'var(--foreground)',
  headerBackgroundColor: 'var(--muted)',
})

const numberKinds: Record<Exclude<GridColumn<unknown>['kind'], 'text' | undefined>, {
  format: (v: number) => string
  parse: (t: string) => number | null
  refuse?: string // why typed text was refused, instead of "Not a number"
}> = {
  number: {
    format: (v: number) => String(v),
    parse: (t: string) => parseNumber(t),
  },
  money: { format: formatCents, parse: parseMoneyToCents },
  unitCost: { format: formatUnitCost, parse: parseUnitCostToCents },
  percent: { format: formatBp, parse: parsePercentToBp },
  // Labor per unit: hours stored, typed and shown as minutes under an hour.
  labour: { format: formatLabourPerUnit, parse: parseLabourHours, refuse: 'Labor per unit must be 0 or more, in hours like 1.5 or minutes like 15m' },
}

// undefined = rejected input: the edit is dropped, with a message, and onCellEdit is not called.
function kindDefs<T>({ kind, nullable, scale, pinOnPhone, ...col }: GridColumn<T>, isPhone: boolean): ColDef<T> {
  // Narrow enough to leave room for the scrolling columns; flex would stretch it over them.
  if (pinOnPhone && isPhone) col = { ...col, pinned: 'left', lockPinned: true, flex: undefined, minWidth: 110, width: 170 }
  if (!kind || kind === 'text') {
    return { valueParser: (p) => p.newValue ?? '', ...col }
  }
  const { format, parse, refuse } = numberKinds[kind]
  return {
    type: 'rightAligned',
    valueFormatter: (p) => (p.value == null ? '–' : format(p.value)),
    valueParser: (p) => {
      const text = String(p.newValue ?? '')
      // '–' is how an empty cell is shown, so the editor can open with it.
      if (text.trim() === '' || text.trim() === '–') return nullable ? null : 0
      const v = parse(text)
      if (v === null) {
        toast.error(refuse ? `${refuse}, not “${text.trim()}”` : `Not a number: ${text.trim()}`)
        return undefined
      }
      return scale === undefined ? v : roundToScale(v, scale)
    },
    cellEditorParams: { useFormatter: true },
    ...(kind === 'labour' && { headerTooltip: labourHint }),
    ...col,
  }
}

const defaultColDef: ColDef = { editable: true, cellDataType: false }
const getRowId = (p: { data: { id: string } }) => p.data.id

// readOnly wins over any column's own editable flag.
export const gridColumnDefs = <T,>(columns: GridColumn<T>[], readOnly: boolean | undefined, isPhone: boolean) =>
  columns.map((c) => kindDefs(readOnly ? { ...c, editable: false } : c, isPhone))
// Every prop object is kept stable: a new one makes AG Grid re-apply it, which can close an open editor.
export function DataGrid<T extends { id: string }>(props: {
  rows: T[]
  columns: GridColumn<T>[] // must be a stable array (module constant or useMemo)
  onCellEdit: (row: T, field: string, value: unknown) => void
  readOnly?: boolean
  onSelectionChange?: (ids: string[]) => void // passing it turns on row checkboxes
  grid?: React.Ref<AgGridReact<T>> // for screens that move focus themselves
  onEditingChange?: (rowId: string | null) => void // a cell editor opened on a row, or closed
  selectable?: (row: T) => boolean // rows without a checkbox (needs onSelectionChange)
  rowHeight?: (row: T) => number | undefined // a taller row; undefined keeps the grid's own (pass a stable function)
}) {
  const { rows, columns, readOnly, onSelectionChange, grid } = props
  // Latest callbacks behind stable handlers, so a parent re-render changes no grid option.
  const latest = useRef(props)
  useLayoutEffect(() => {
    latest.current = props
  })
  // Below Tailwind's `md` breakpoint. Tablets and wider get the columns exactly as written.
  const isPhone = useIsPhone()
  const columnDefs = useMemo(() => gridColumnDefs(columns, readOnly, isPhone), [columns, readOnly, isPhone])
  const hasSelection = !!onSelectionChange
  const rowSelection = useMemo(() => hasSelection ? {
    mode: 'multiRow' as const,
    isRowSelectable: (n: IRowNode<T>) => !n.data || (latest.current.selectable?.(n.data) ?? true),
    checkboxes: (p: { data?: T }) => !p.data || (latest.current.selectable?.(p.data) ?? true),
  } : undefined, [hasSelection])
  const height = props.rowHeight
  const getRowHeight = useMemo(() => height && ((p: { data?: T }) => (p.data ? height(p.data) : undefined)), [height])
  const onCellEditRequest = useCallback((e: CellEditRequestEvent<T>) => {
    if (e.newValue === undefined || e.newValue === e.oldValue) return
    latest.current.onCellEdit(e.data, e.colDef.field as string, e.newValue)
  }, [])
  const onCellEditingStarted = useCallback((e: CellEditingStartedEvent<T>) => latest.current.onEditingChange?.(e.data?.id ?? null), [])
  const onCellEditingStopped = useCallback(() => latest.current.onEditingChange?.(null), [])
  const onSelectionChanged = useCallback((e: SelectionChangedEvent<T>) => {
    latest.current.onSelectionChange?.(e.api.getSelectedRows().map((r) => r.id))
  }, [])
  return (
    // The grid scrolls its own columns inside this box; min-w-0 stops a flex or grid parent growing to fit them.
    <div className="w-full min-w-0">
      <AgGridReact<T>
        ref={grid}
        theme={theme}
        rowData={rows}
        columnDefs={columnDefs}
        defaultColDef={defaultColDef}
        getRowId={getRowId}
        // Every column is in the page, scrolled to or not, so the row buttons at the far right (Contents, delete) can be
        // found and reached; rows are still drawn only as they scroll in.
        suppressColumnVirtualisation
        // The grid never changes its own data: the screen updates `rows`.
        readOnlyEdit
        onCellEditRequest={onCellEditRequest}
        onCellEditingStarted={onCellEditingStarted}
        onCellEditingStopped={onCellEditingStopped}
        enterNavigatesVertically
        enterNavigatesVerticallyAfterEdit
        stopEditingWhenCellsLoseFocus
        domLayout="autoHeight"
        rowSelection={rowSelection}
        rowHeight={isPhone && onSelectionChange ? 48 : undefined} // room for a 44 px checkbox target (globals.css)
        getRowHeight={getRowHeight}
        onSelectionChanged={onSelectionChanged}
      />
    </div>
  )
}
