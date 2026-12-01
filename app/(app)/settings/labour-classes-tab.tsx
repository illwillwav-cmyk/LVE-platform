'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { DataGrid, type GridColumn } from '@/components/data-grid'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { labourClassesQuery, type LabourClassRow } from '@/lib/library'
import { optimisticMutationOptions, useOptimisticData } from '@/lib/optimistic'
import { createClient } from '@/lib/supabase/client'

type Edit = { id: string; patch: Partial<LabourClassRow>; insert?: LabourClassRow }

const columns: GridColumn<LabourClassRow>[] = [
  { field: 'name', headerName: 'Name' },
  { field: 'cost_rate_cents', headerName: 'Cost rate', kind: 'money' },
  { field: 'is_active', headerName: 'Active', cellRenderer: 'agCheckboxCellRenderer', cellEditor: 'agCheckboxCellEditor' },
]

const apply = (rows: LabourClassRow[], e: Edit) =>
  e.insert && !rows.some((r) => r.id === e.id)
    ? [...rows, e.insert]
    : rows.map((r) => (r.id === e.id ? { ...r, ...e.patch } : r))

export function LabourClassesTab() {
  const queryClient = useQueryClient()
  const load = useQuery(labourClassesQuery)
  const rows = useOptimisticData<LabourClassRow[], Edit>(['labour-classes'], ['labour-classes-edit'], apply)
  const { mutate } = useMutation(
    optimisticMutationOptions<LabourClassRow[], Edit>({
      queryClient,
      queryKey: ['labour-classes'],
      mutationKey: ['labour-classes-edit'],
      apply,
      mutationFn: async ({ id, patch, insert }) => {
        const table = createClient().from('labour_classes')
        const { data, error } = await (insert ? table.insert(insert) : table.update(patch).eq('id', id)).select('id')
        if (error) throw error
        if (data.length === 0) throw new Error('No row saved')
      },
      errorMessage: ({ patch, insert }) =>
        insert ? 'Could not add class' : `Could not save ${columns.find((c) => c.field! in patch)?.headerName}`,
    }),
  )

  function addClass() {
    const n = (rows?.length ?? 0) + 1
    const insert: LabourClassRow = {
      id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
      name: `New class ${n}`,
      cost_rate_cents: 0,
      sort_order: n,
      is_active: true,
    }
    mutate({ id: insert.id, patch: {}, insert })
  }

  if (load.isError && !rows) return <LoadError what="labour classes" onRetry={() => load.refetch()} />
  return (
    <div className="flex max-w-xl flex-col gap-3">
      {rows && (
        <DataGrid
          rows={rows}
          columns={columns}
          onCellEdit={(row, field, value) => mutate({ id: row.id, patch: { [field]: value } })}
        />
      )}
      <Button variant="outline" className="self-start" onClick={addClass} disabled={!rows}>
        Add class
      </Button>
    </div>
  )
}
