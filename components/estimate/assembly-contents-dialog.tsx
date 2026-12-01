'use client'

import { DataGrid, type GridColumn } from '@/components/data-grid'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { ComponentRow, EstimateEdit, LineRow } from '@/lib/estimate-data'

const columns: GridColumn<ComponentRow>[] = [
  { field: 'description', headerName: 'Item', editable: false, minWidth: 180, flex: 1, pinOnPhone: true },
  { field: 'quantity_per', headerName: 'Qty per', kind: 'number', scale: 3, width: 100 },
  { field: 'unit', headerName: 'Unit', editable: false, width: 70 },
  { field: 'unit_cost_cents', headerName: 'Unit cost', kind: 'unitCost', scale: 4, width: 110 },
  { field: 'labour_hours_per_unit', headerName: 'Labor/unit', kind: 'labour', scale: 4, width: 100 },
]

export function AssemblyContentsDialog({ line, components, readOnly, onClose, edit }: {
  line: LineRow | undefined
  components: ComponentRow[]
  readOnly: boolean
  onClose: () => void
  edit: (e: EstimateEdit) => void
}) {
  return (
    <Dialog open={!!line} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{line?.description} contents</DialogTitle>
          <DialogDescription>Per one {line?.description}. Changes apply to this estimate only, not the assembly library.</DialogDescription>
        </DialogHeader>
        {line && (
          <DataGrid
            rows={components}
            columns={columns}
            readOnly={readOnly}
            onCellEdit={(row, field, value) => edit({ type: 'component.update', id: row.id, patch: { [field]: value } })}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
