'use client'

import { useQuery } from '@tanstack/react-query'
import { useId, useState, type ReactNode } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CABLE_KINDS, capacityFields, DEVICE_TYPES, type CableKind, type DeviceType } from '@/lib/device-types'
import { capacityLabels, type ItemDraft, type ItemFieldErrors } from '@/lib/item-form'
import { labourClassesQuery } from '@/lib/library'
import { formatLabourPerUnit, formatUnitCost, parseLabourHours, parseNumber, parseUnitCostToCents } from '@/lib/money'
import { perFootFromPackage } from '@/lib/package-feet'
import type { VendorPriceDraft } from '@/lib/vendor-prices'
import { VendorCombobox } from './vendor-combobox'
import { VendorPricesEditor } from './vendor-prices-editor'

type Field = keyof ItemDraft
const examples: Partial<Record<Field, string>> = { labour_hours_per_unit: 'e.g. 1.5 or 15m' }
const selectClass = 'h-8 w-full rounded-lg border border-input bg-transparent px-2 text-sm aria-invalid:border-destructive'

// A number typed as text: blank or unreadable text reaches the draft as NaN (or null where blank is allowed), so validation
// refuses it with a reason instead of it being saved as 0. The text is kept while typing and reset when the value changes elsewhere.
function NumberInput({ value, onChange, show, parse, ...props }: Omit<React.ComponentProps<'input'>, 'value' | 'onChange'> & {
  value: number | null
  onChange: (n: number | null) => void
  show: (n: number) => string
  parse: (text: string) => number | null
}) {
  const shown = (n: number | null) => (n === null || Number.isNaN(n) ? '' : show(n))
  const [text, setText] = useState(shown(value))
  const [seen, setSeen] = useState(value)
  if (!Object.is(value, seen)) {
    setSeen(value)
    if (!Object.is(parse(text), value)) setText(shown(value))
  }
  return <Input inputMode="decimal" {...props} value={text} onChange={(e) => { setText(e.target.value); onChange(parse(e.target.value)) }} />
}

export function ItemForm({ value, onChange, errors, hints, disabled, vendorPrices, onVendorPricesChange }: {
  value: ItemDraft
  onChange: (d: ItemDraft) => void
  errors: ItemFieldErrors
  hints?: Partial<Record<Field, string>>
  disabled?: boolean
  vendorPrices?: VendorPriceDraft[]
  onVendorPricesChange?: (next: VendorPriceDraft[]) => void
}) {
  const uid = useId()
  const { data: classes } = useQuery(labourClassesQuery)
  const set = (patch: Partial<ItemDraft>) => onChange({ ...value, ...patch })
  const pickSupplier = (supplierId: string | null) => {
    const match = supplierId ? vendorPrices?.find((p) => p.supplier_id === supplierId) : undefined
    const patch: Partial<ItemDraft> = { supplier_id: supplierId }
    if (match && Number.isFinite(match.unit_cost_cents) && match.unit_cost_cents >= 0) {
      patch.unit_cost_cents = match.unit_cost_cents
    }
    set(patch)
  }
  const handleVendorPricesChange = (next: VendorPriceDraft[]) => {
    onVendorPricesChange?.(next)
    if (value.supplier_id) {
      const prev = vendorPrices?.find((p) => p.supplier_id === value.supplier_id)
      const curr = next.find((p) => p.supplier_id === value.supplier_id)
      if (curr && Number.isFinite(curr.unit_cost_cents) && curr.unit_cost_cents >= 0 && curr.unit_cost_cents !== prev?.unit_cost_cents) {
        set({ unit_cost_cents: curr.unit_cost_cents })
      }
    }
  }

  // Label, control, then hint and error. The control gets its id, aria-invalid and aria-describedby from here.
  const field = (f: Field, label: string, control: (a: { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }) => ReactNode) => {
    const id = `${uid}-${f}`, error = errors[f]
    const hint = [hints?.[f], examples[f]].filter(Boolean).join(' · ') || undefined
    const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined
    return (
      <div key={f} className="flex flex-col gap-1.5">
        <Label htmlFor={id}>{label}</Label>
        {control({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy })}
        {hint && <p id={`${id}-hint`} className="text-xs text-muted-foreground">{hint}</p>}
        {error && <p id={`${id}-error`} className="text-xs text-destructive">{error}</p>}
      </div>
    )
  }
  const text = (f: 'name' | 'manufacturer' | 'part_number' | 'category' | 'unit', label: string) =>
    field(f, label, (a) => <Input {...a} value={value[f]} onChange={(e) => set({ [f]: e.target.value })} />)
  const group = (title: string, children: ReactNode) => (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold">{title}</h3>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </section>
  )
  const feet = value.package_feet !== null && value.package_feet > 0 ? value.package_feet : null
  const pickType = (t: DeviceType | null) => set({ device_type: t, cable_kind: t === 'cable' ? value.cable_kind : null })

  return (
    // A disabled fieldset disables every control in it, the vendor button included.
    <fieldset disabled={disabled} className="flex min-w-0 flex-col gap-6">
      {group('Basics', <>
        {text('name', 'Name')}
        {text('manufacturer', 'Manufacturer')}
        {text('part_number', 'Part number')}
        {field('supplier_id', 'Preferred vendor', (a) => (
          <VendorCombobox id={a.id} value={value.supplier_id} onChange={pickSupplier} disabled={disabled} />
        ))}
        {text('category', 'Category')}
        {field('is_active', 'Active', (a) => (
          <input type="checkbox" {...a} className="size-4 self-start" checked={value.is_active} onChange={(e) => set({ is_active: e.target.checked })} />
        ))}
        {/* Proposal only: with "Hardware as one kit line" on, flagged lines in a section show as one Hardware kit line. */}
        {field('hardware_kit', 'Hardware kit item', (a) => (
          <input type="checkbox" {...a} className="size-4 self-start" checked={value.hardware_kit} onChange={(e) => set({ hardware_kit: e.target.checked })} />
        ))}
      </>)}
      {group('Pricing', <>
        {text('unit', 'Unit')}
        {field('measure', 'Measure', (a) => (
          // Box or reel pricing is for Length items only, so a Count item keeps no box size.
          <select {...a} className={selectClass} value={value.measure}
            onChange={(e) => set({ measure: e.target.value as ItemDraft['measure'], ...(e.target.value === 'count' && { package_feet: null }) })}>
            <option value="count">Count</option>
            <option value="length">Length</option>
          </select>
        ))}
        {field('unit_cost_cents', 'Unit cost', (a) => (
          <NumberInput {...a} value={value.unit_cost_cents} show={formatUnitCost} parse={(t) => parseUnitCostToCents(t) ?? NaN}
            onChange={(n) => set({ unit_cost_cents: n ?? NaN })} />
        ))}
        {field('labour_hours_per_unit', 'Labor per unit', (a) => (
          <NumberInput {...a} value={value.labour_hours_per_unit} inputMode="text" show={formatLabourPerUnit} parse={(t) => parseLabourHours(t) ?? NaN}
            onChange={(n) => set({ labour_hours_per_unit: n ?? NaN })} />
        ))}
        {value.measure === 'length' && (
          // The box price is not stored: it is the cost per foot times the feet, to the cent, and typing it sets the cost per foot.
          // To the cent so a typed price still matches it when the feet do not divide it evenly (1001 ft) and the text is kept.
          <div className="flex flex-col gap-3 sm:col-span-2">
            <h4 className="text-sm font-medium">Sold by the box or reel</h4>
            <div className="grid gap-3 sm:grid-cols-2">
              {field('package_feet', 'Feet per box/reel', (a) => (
                <NumberInput {...a} value={value.package_feet} show={String} parse={(t) => (t.trim() ? parseNumber(t) ?? NaN : null)}
                  onChange={(n) => set({ package_feet: n })} />
              ))}
              {feet !== null && (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${uid}-box-price`}>Box/reel price</Label>
                  <NumberInput id={`${uid}-box-price`} value={Math.round(value.unit_cost_cents * feet)} show={formatUnitCost}
                    parse={(t) => parseUnitCostToCents(t) ?? NaN}
                    onChange={(n) => set({ unit_cost_cents: n === null || Number.isNaN(n) ? NaN : perFootFromPackage(n, feet) })} />
                </div>
              )}
            </div>
            <p className="text-xs text-muted-foreground">Leave Feet per box/reel empty for cable sold by the foot.</p>
          </div>
        )}
        {field('labour_class_id', 'Labor class', (a) => (
          <select {...a} className={selectClass} value={value.labour_class_id ?? ''} onChange={(e) => set({ labour_class_id: e.target.value || null })}>
            <option value="">None</option>
            {classes?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        ))}
        {vendorPrices && onVendorPricesChange && (
          <VendorPricesEditor
            prices={vendorPrices}
            preferredSupplierId={value.supplier_id}
            disabled={disabled}
            onChange={handleVendorPricesChange}
            onSelectPreferred={(supplierId) => pickSupplier(supplierId)}
          />
        )}
      </>)}
      {group('Device', <>
        {field('device_type', 'Device type', (a) => (
          <select {...a} className={selectClass} value={value.device_type ?? ''} onChange={(e) => pickType((e.target.value || null) as DeviceType | null)}>
            <option value="">Not set</option>
            {DEVICE_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        ))}
        {field('warranty_months', 'Warranty (months)', (a) => (
          <NumberInput {...a} value={value.warranty_months} inputMode="numeric" show={String} parse={(t) => (t.trim() ? parseNumber(t) ?? NaN : null)}
            onChange={(n) => set({ warranty_months: n })} />
        ))}
        {value.device_type === 'cable' && field('cable_kind', 'Cable kind', (a) => (
          <select {...a} className={selectClass} value={value.cable_kind ?? ''} onChange={(e) => set({ cable_kind: (e.target.value || null) as CableKind | null })}>
            <option value="">Not set</option>
            {CABLE_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
          </select>
        ))}
        {capacityFields(value.device_type).map((f) => field(f, capacityLabels[f], (a) => (
          <NumberInput {...a} value={value[f]} show={String} parse={(t) => (t.trim() ? parseNumber(t) ?? NaN : null)}
            onChange={(n) => set({ [f]: n })} />
        )))}
        {/* Read by the checks: an NVR with its own drives needs no hard drive, a self-powered lock no lock power supply. */}
        {value.device_type === 'nvr' && field('includes_storage', 'Includes storage', (a) => (
          <input type="checkbox" {...a} className="size-4 self-start" checked={!!value.includes_storage} onChange={(e) => set({ includes_storage: e.target.checked })} />
        ))}
        {(value.device_type === 'electric_strike' || value.device_type === 'maglock' || value.device_type === 'access_controller') &&
          field('self_powered', 'Self-powered', (a) => (
            <input type="checkbox" {...a} className="size-4 self-start" checked={!!value.self_powered} onChange={(e) => set({ self_powered: e.target.checked })} />
          ))}
      </>)}
    </fieldset>
  )
}
