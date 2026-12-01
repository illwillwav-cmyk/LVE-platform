'use client'

import { useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { formatUnitCost, parseUnitCostToCents } from '@/lib/money'
import { suppliersQuery } from '@/lib/suppliers'
import { preferredHint, type VendorPriceDraft } from '@/lib/vendor-prices'
import { VendorCombobox } from './vendor-combobox'

function fmtUpdated(iso: string | null | undefined) {
  if (!iso) return null
  return `Updated ${new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
}

function CostCell({
  value,
  vendorName,
  disabled,
  onChange,
}: {
  value: number
  vendorName: string
  disabled?: boolean
  onChange: (cents: number) => void
}) {
  const [text, setText] = useState(() => (Number.isNaN(value) ? '' : formatUnitCost(value)))
  const [seen, setSeen] = useState(value)
  if (!Object.is(value, seen)) {
    setSeen(value)
    if (!Object.is(parseUnitCostToCents(text), value)) {
      setText(Number.isNaN(value) ? '' : formatUnitCost(value))
    }
  }
  const parsed = parseUnitCostToCents(text)
  const invalid = parsed === null || parsed < 0
  return (
    <div className="flex flex-col gap-0.5">
      <Input
        aria-label={`Cost for ${vendorName}`}
        inputMode="decimal"
        className="h-8 w-24 text-right tabular-nums"
        disabled={disabled}
        aria-invalid={invalid || undefined}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          const c = parseUnitCostToCents(e.target.value)
          onChange(c !== null && c >= 0 ? c : NaN)
        }}
      />
      {invalid && <span className="text-[11px] text-destructive">0 or more</span>}
    </div>
  )
}

export function VendorPricesEditor({
  prices,
  preferredSupplierId,
  disabled,
  onChange,
  onSelectPreferred,
}: {
  prices: VendorPriceDraft[]
  preferredSupplierId: string | null
  disabled?: boolean
  onChange: (next: VendorPriceDraft[]) => void
  onSelectPreferred: (supplierId: string) => void
}) {
  const uid = useId()
  const { data: suppliers = [] } = useQuery(suppliersQuery)
  const [adding, setAdding] = useState(false)
  const [newSupplierId, setNewSupplierId] = useState<string | null>(null)
  const [newCostText, setNewCostText] = useState('')
  const [newPart, setNewPart] = useState('')
  const [addError, setAddError] = useState<string | null>(null)

  const nameById = new Map(suppliers.map((s) => [s.id, s.name]))
  const hint = preferredHint(preferredSupplierId, prices, suppliers)

  const handleAdd = () => {
    if (!newSupplierId) {
      setAddError('Choose a vendor')
      return
    }
    if (prices.some((p) => p.supplier_id === newSupplierId)) {
      setAddError('That vendor already has a price')
      return
    }
    const cents = parseUnitCostToCents(newCostText)
    if (cents === null || cents < 0) {
      setAddError('Enter a cost of 0 or more')
      return
    }
    onChange([
      ...prices,
      {
        supplier_id: newSupplierId,
        unit_cost_cents: cents,
        vendor_part_number: newPart.trim() || null,
        updated_at: null,
      },
    ])
    setNewSupplierId(null)
    setNewCostText('')
    setNewPart('')
    setAddError(null)
    setAdding(false)
  }

  return (
    <div className="flex flex-col gap-2 sm:col-span-2">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-medium">Vendor prices</h4>
        {!adding && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={() => {
              setAdding(true)
              setAddError(null)
            }}
          >
            Add vendor price
          </Button>
        )}
      </div>

      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}

      {prices.length > 0 && (
        <div className="flex flex-col gap-2">
          {prices.map((row) => {
            const vendorName = nameById.get(row.supplier_id) ?? 'Vendor'
            const updated = fmtUpdated(row.updated_at)
            return (
              <div
                key={row.supplier_id}
                data-vendor-price-row={vendorName}
                className="flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm"
              >
                <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <input
                    type="radio"
                    name={`${uid}-preferred`}
                    disabled={disabled}
                    checked={preferredSupplierId === row.supplier_id}
                    aria-label={`Preferred ${vendorName}`}
                    onChange={() => onSelectPreferred(row.supplier_id)}
                  />
                  Preferred
                </label>
                <span className="min-w-20 font-medium">{vendorName}</span>
                <CostCell
                  value={row.unit_cost_cents}
                  vendorName={vendorName}
                  disabled={disabled}
                  onChange={(cents) =>
                    onChange(
                      prices.map((p) =>
                        p.supplier_id === row.supplier_id ? { ...p, unit_cost_cents: cents } : p,
                      ),
                    )
                  }
                />
                <Input
                  aria-label={`Vendor part number for ${vendorName}`}
                  placeholder="Vendor part #"
                  className="h-8 w-32 font-mono text-xs"
                  disabled={disabled}
                  value={row.vendor_part_number ?? ''}
                  onChange={(e) =>
                    onChange(
                      prices.map((p) =>
                        p.supplier_id === row.supplier_id
                          ? { ...p, vendor_part_number: e.target.value || null }
                          : p,
                      ),
                    )
                  }
                />
                {updated && <span className="text-xs text-muted-foreground">{updated}</span>}
                {/* A vendor said "same price": dated today on save, the request cleared, the amount unchanged. */}
                {row.updated_at && new Date(row.updated_at).toDateString() !== new Date().toDateString() && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-11 px-2 text-xs md:h-7"
                    disabled={disabled}
                    aria-label={`Mark ${vendorName} price confirmed`}
                    onClick={() =>
                      onChange(prices.map((p) =>
                        p.supplier_id === row.supplier_id ? { ...p, updated_at: new Date().toISOString(), price_requested_at: null } : p))
                    }
                  >
                    Mark price confirmed
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="ml-auto h-7 px-2 text-xs"
                  disabled={disabled}
                  aria-label={`Remove ${vendorName} price`}
                  onClick={() => onChange(prices.filter((p) => p.supplier_id !== row.supplier_id))}
                >
                  Remove
                </Button>
              </div>
            )
          })}
        </div>
      )}

      {adding && (
        <div className="flex flex-col gap-2 rounded-md border bg-muted/30 p-2.5">
          <div className="grid gap-2 sm:grid-cols-3">
            <VendorCombobox
              value={newSupplierId}
              onChange={(id) => {
                setNewSupplierId(id)
                setAddError(null)
              }}
              disabled={disabled}
            />
            <Input
              aria-label="New vendor price cost"
              inputMode="decimal"
              placeholder="Cost (e.g. 135.00)"
              className="h-8 tabular-nums"
              disabled={disabled}
              value={newCostText}
              onChange={(e) => {
                setNewCostText(e.target.value)
                setAddError(null)
              }}
            />
            <Input
              aria-label="New vendor part number"
              placeholder="Vendor part #"
              className="h-8 font-mono text-xs"
              disabled={disabled}
              value={newPart}
              onChange={(e) => setNewPart(e.target.value)}
            />
          </div>
          {addError && <p className="text-xs text-destructive">{addError}</p>}
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" disabled={disabled} onClick={handleAdd}>
              Add price
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={disabled}
              onClick={() => {
                setAdding(false)
                setAddError(null)
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
