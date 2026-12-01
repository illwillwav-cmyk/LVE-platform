'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { addSupplier, findVendor, normalizeVendorName, suppliersQuery, type SupplierRow } from '@/lib/suppliers'

// The add option's text, or null when the typed name is blank or already a vendor (ignoring case and spaces).
export function addVendorOption(rows: SupplierRow[], text: string): string | null {
  const name = normalizeVendorName(text)
  return name && !findVendor(rows, name) ? `Add vendor “${name}”` : null
}

export function VendorCombobox({ value, onChange, disabled, id }: {
  value: string | null
  onChange: (id: string | null) => void
  disabled?: boolean
  id?: string // for the form's label
}) {
  const queryClient = useQueryClient()
  const load = useQuery(suppliersQuery)
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const rows = load.data ?? []
  const chosen = rows.find((r) => r.id === value)
  const addLabel = addVendorOption(rows, search)

  const pick = (id: string | null) => {
    onChange(id)
    setOpen(false)
    setSearch('')
  }
  const add = useMutation({
    mutationFn: addSupplier,
    onSuccess: (row) => {
      queryClient.invalidateQueries({ queryKey: suppliersQuery.queryKey })
      pick(row.id)
    },
    onError: (e) => toast.error(`Could not add the vendor: ${e.message}`),
  })

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger id={id} disabled={disabled} className="h-8 w-full truncate rounded-lg border border-input bg-transparent px-2.5 text-left text-sm disabled:opacity-50">
        {chosen?.name ?? (value ? '…' : <span className="text-muted-foreground">No vendor</span>)}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-0">
        <Command>
          <CommandInput placeholder="Search or add a vendor" value={search} onValueChange={setSearch} />
          <CommandList>
            <CommandEmpty>{load.isPending ? 'Loading…' : 'No vendor matches.'}</CommandEmpty>
            <CommandItem value="No vendor" data-checked={value === null} onSelect={() => pick(null)}>
              <span className="text-muted-foreground">No vendor</span>
            </CommandItem>
            {rows.map((r) => (
              <CommandItem key={r.id} value={r.id} keywords={[r.name]} data-checked={r.id === value} onSelect={() => pick(r.id)}>
                {r.name}
              </CommandItem>
            ))}
            {addLabel && (
              <CommandItem value={addLabel} disabled={add.isPending} onSelect={() => add.mutate(search)}>
                {addLabel}
              </CommandItem>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
