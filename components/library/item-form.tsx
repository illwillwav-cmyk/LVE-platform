'use client'

import { useQuery } from '@tanstack/react-query'
import { useId, useMemo, useState, type ReactNode } from 'react'
import { SpecialCosts } from '@/components/customer/special-costs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CABLE_KINDS, capacityFields, DEVICE_TYPES, fittingStyle, STYLE_LABEL, STYLES_FOR, type CableKind, type DeviceStyle, type DeviceType } from '@/lib/device-types'
import { folderTree } from '@/lib/folders'
import { capacityLabels, foldedErrorMessage, type ItemDraft, type ItemFieldErrors } from '@/lib/item-form'
import { companySettingsQuery, itemsQuery, labourClassesQuery } from '@/lib/library'
import { formatCents, formatLabourPerUnit, formatUnitCost, parseLabourHours, parseMoneyToCents, parseNumber, parseUnitCostToCents } from '@/lib/money'
import { perFootFromPackage } from '@/lib/package-feet'
import { ageLabel, askedLabel, priceAge } from '@/lib/price-age'
import { useIsPhone } from '@/lib/use-is-phone'
import type { VendorPriceDraft } from '@/lib/vendor-prices'
import { VendorCombobox } from './vendor-combobox'
import { VendorPricesEditor } from './vendor-prices-editor'

type Field = keyof ItemDraft
const examples: Partial<Record<Field, string>> = { labour_hours_per_unit: 'e.g. 1.5 or 15m', msrp_cents: 'Reference only — never on proposals' }
// 44 px and 16 px on a phone, as the Items page's other controls; desktop keeps 32 px and 14 px.
const tall = 'h-11 md:h-8'
// A checkbox with a 44 px tap target on a phone: the wrapping label passes a tap anywhere in it to the box.
const checkBox = (a: { id: string }, checked: boolean, onChange: (on: boolean) => void) => (
  <label className="flex min-h-11 min-w-11 items-center self-start md:min-h-0 md:min-w-0">
    <input type="checkbox" {...a} className="size-4" checked={checked} onChange={(e) => onChange(e.target.checked)} />
  </label>
)
const selectClass = `${tall} w-full rounded-lg border border-input bg-transparent px-2 text-base md:text-sm aria-invalid:border-destructive`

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
  return <Input inputMode="decimal" className={tall} {...props} value={text} onChange={(e) => { setText(e.target.value); onChange(parse(e.target.value)) }} />
}

export function ItemForm({ value, onChange, errors, hints: givenHints, disabled, vendorPrices, onVendorPricesChange, msrpReadOnly }: {
  value: ItemDraft
  onChange: (d: ItemDraft) => void
  errors: ItemFieldErrors
  hints?: Partial<Record<Field, string>>
  disabled?: boolean
  vendorPrices?: VendorPriceDraft[]
  onVendorPricesChange?: (next: VendorPriceDraft[]) => void
  msrpReadOnly?: boolean // from an estimate line: the MSRP shows by the cost, not as a field
}) {
  const uid = useId()
  const isPhone = useIsPhone()
  const [detailsOpen, setDetailsOpen] = useState(false)
  const { data: classes } = useQuery(labourClassesQuery)
  const { data: settings } = useQuery(companySettingsQuery)
  const { data: items } = useQuery(itemsQuery)
  const folders = useMemo(() => {
    const out: string[] = []
    const walk = (nodes: ReturnType<typeof folderTree>) => nodes.forEach((n) => { out.push(n.path); walk(n.children) })
    walk(folderTree((items ?? []).map((i) => i.category)))
    return out
  }, [items])
  // "Price is 4 months old" by the cost, for a saved item: its newest vendor price, else its own cost (lib/price-age.ts).
  const age = value.id && settings && vendorPrices ? priceAge(
    { id: value.id, unit_cost_cents: value.unit_cost_cents, cost_updated_at: value.cost_updated_at, price_check_days: value.price_check_days },
    vendorPrices.map((p) => ({ ...p, item_id: value.id!, updated_at: p.updated_at ?? new Date().toISOString(), price_requested_at: p.price_requested_at ?? null })),
    settings.price_check_days, new Date(),
  ) : null
  const ageText = age && (age.ageDays < 1 ? 'Price set today' : `Price is ${ageLabel(age.ageDays)}${age.old ? `, past the ${value.price_check_days ?? settings!.price_check_days}-day check` : ''}`)
    + (age?.old && age.requestedRecently && age.requestedAt ? ` · ${askedLabel(age.requestedAt)}` : '')
  const msrpText = msrpReadOnly && value.msrp_cents != null ? `MSRP ${formatCents(value.msrp_cents)}` : undefined
  const hints = { ...givenHints, unit_cost_cents: [givenHints?.unit_cost_cents, msrpText, ageText].filter(Boolean).join(' · ') || undefined }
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
    field(f, label, (a) => <Input {...a} className={tall} value={value[f]} onChange={(e) => set({ [f]: e.target.value })} />)
  const group = (title: string, children: ReactNode) => (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold">{title}</h3>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </section>
  )
  const feet = value.package_feet !== null && value.package_feet > 0 ? value.package_feet : null
  const pickType = (t: DeviceType | null) => set({ device_type: t, cable_kind: t === 'cable' ? value.cable_kind : null, device_style: fittingStyle(t, value.device_style) })
  const styles = value.device_type ? STYLES_FOR[value.device_type] : undefined

  const name = text('name', 'Name')
  const manufacturer = text('manufacturer', 'Manufacturer')
  const partNumber = text('part_number', 'Part number')
  const vendor = field('supplier_id', 'Preferred vendor', (a) => (
    <VendorCombobox id={a.id} value={value.supplier_id} onChange={pickSupplier} disabled={disabled} />
  ))
  // The folder is the Category: "CCTV/Cameras" is Cameras inside CCTV. Existing folders are offered as you type.
  const category = field('category', isPhone ? 'Folder' : 'Category', (a) => (
    <>
      <Input {...a} className={tall} list={`${uid}-folders`} value={value.category} onChange={(e) => set({ category: e.target.value })} />
      <datalist id={`${uid}-folders`}>{folders.map((f) => <option key={f} value={f} />)}</datalist>
    </>
  ))
  const active = field('is_active', 'Active', (a) => (
    checkBox(a, value.is_active, (on) => set({ is_active: on }))
  ))
  // Proposal only: with "Hardware as one kit line" on, flagged lines in a section show as one Hardware kit line.
  const hardwareKit = field('hardware_kit', 'Hardware kit item', (a) => (
    checkBox(a, value.hardware_kit, (on) => set({ hardware_kit: on }))
  ))
  const unit = text('unit', 'Unit')
  const measure = field('measure', 'Measure', (a) => (
    // Box or reel pricing is for Length items only, so a Count item keeps no box size.
    <select {...a} className={selectClass} value={value.measure}
      onChange={(e) => set({ measure: e.target.value as ItemDraft['measure'], ...(e.target.value === 'count' && { package_feet: null }) })}>
      <option value="count">Count</option>
      <option value="length">Length</option>
    </select>
  ))
  const cost = field('unit_cost_cents', 'Unit cost', (a) => (
    <NumberInput {...a} value={value.unit_cost_cents} show={formatUnitCost} parse={(t) => parseUnitCostToCents(t) ?? NaN}
      onChange={(n) => set({ unit_cost_cents: n ?? NaN })} />
  ))
  // Reference only: never priced from, never on proposals.
  const msrp = !msrpReadOnly && field('msrp_cents', 'MSRP', (a) => (
    <NumberInput {...a} value={value.msrp_cents ?? null} show={formatCents} parse={(t) => (t.trim() ? parseMoneyToCents(t) ?? NaN : null)}
      onChange={(n) => set({ msrp_cents: n })} />
  ))
  // A vendor said "same price": date the item's own cost today (an item with vendor prices confirms each one there).
  const confirmCost = value.id && age?.source === 'item' && age.ageDays >= 1 && (
    <Button type="button" variant="outline" size="sm" className="min-h-11 self-start md:min-h-8"
      onClick={() => set({ cost_updated_at: new Date().toISOString() })}>
      Mark price confirmed
    </Button>
  )
  const labour = field('labour_hours_per_unit', 'Labor per unit', (a) => (
    <NumberInput {...a} value={value.labour_hours_per_unit} inputMode="text" show={formatLabourPerUnit} parse={(t) => parseLabourHours(t) ?? NaN}
      onChange={(n) => set({ labour_hours_per_unit: n ?? NaN })} />
  ))
  const box = value.measure === 'length' && (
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
  )
  const labourClass = field('labour_class_id', 'Labor class', (a) => (
    <select {...a} className={selectClass} value={value.labour_class_id ?? ''} onChange={(e) => set({ labour_class_id: e.target.value || null })}>
      <option value="">None</option>
      {classes?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
  ))
  const checkEvery = field('price_check_days', 'Check price every … days', (a) => (
    <NumberInput {...a} value={value.price_check_days} inputMode="numeric" show={String}
      placeholder={settings ? `${settings.price_check_days} (company setting)` : 'Company setting'}
      parse={(t) => (t.trim() ? parseNumber(t) ?? NaN : null)} onChange={(n) => set({ price_check_days: n })} />
  ))
  const prices = vendorPrices && onVendorPricesChange && (
    <VendorPricesEditor
      prices={vendorPrices}
      preferredSupplierId={value.supplier_id}
      disabled={disabled}
      onChange={handleVendorPricesChange}
      onSelectPreferred={(supplierId) => pickSupplier(supplierId)}
    />
  )
  const device = <>
    {field('device_type', 'Device type', (a) => (
      <select {...a} className={selectClass} value={value.device_type ?? ''} onChange={(e) => pickType((e.target.value || null) as DeviceType | null)}>
        <option value="">Not set</option>
        {DEVICE_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
      </select>
    ))}
    {/* Picked by hand, never guessed: the icon on the drawings. */}
    {styles && field('device_style', 'Style', (a) => (
      <select {...a} className={selectClass} value={value.device_style ?? ''} onChange={(e) => set({ device_style: (e.target.value || null) as DeviceStyle | null })}>
        <option value="">Not set</option>
        {styles.map((s) => <option key={s} value={s}>{STYLE_LABEL[s]}</option>)}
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
      checkBox(a, !!value.includes_storage, (on) => set({ includes_storage: on }))
    ))}
    {(value.device_type === 'electric_strike' || value.device_type === 'maglock' || value.device_type === 'access_controller') &&
      field('self_powered', 'Self-powered', (a) => (
        checkBox(a, !!value.self_powered, (on) => set({ self_powered: on }))
      ))}
  </>

  // Saved on their own, not with the item; only an item already in the catalogue can have one.
  const specials = value.id && <SpecialCosts by={{ itemId: value.id }} />

  // On a phone the essentials come first and the rest folds under More details; desktop keeps its three groups.
  const folded = !!foldedErrorMessage(errors)
  if (isPhone) return (
    <fieldset disabled={disabled} className="flex min-w-0 flex-col gap-6">
      <div className="grid gap-3">{name}{category}{manufacturer}{partNumber}{unit}{cost}{confirmCost}{labour}</div>
      {/* Opens by itself while a folded field has an error, so Save is never blocked by something out of sight. */}
      <details className="rounded-md border" open={detailsOpen || folded}
        onToggle={(e) => { if (folded && !e.currentTarget.open) e.currentTarget.open = true; else setDetailsOpen(e.currentTarget.open) }}>
        <summary className="flex min-h-11 cursor-pointer items-center px-3 text-base font-medium">More details</summary>
        <div className="flex flex-col gap-6 p-3">
          {group('Basics', <>{vendor}{active}{hardwareKit}</>)}
          {group('Pricing', <>{msrp}{measure}{box}{labourClass}{checkEvery}{prices}</>)}
          {specials}
          {group('Device', device)}
        </div>
      </details>
    </fieldset>
  )
  return (
    // A disabled fieldset disables every control in it, the vendor button included.
    <fieldset disabled={disabled} className="flex min-w-0 flex-col gap-6">
      {group('Basics', <>{name}{manufacturer}{partNumber}{vendor}{category}{active}{hardwareKit}</>)}
      {group('Pricing', <>{unit}{measure}{cost}{msrp}{confirmCost}{labour}{box}{labourClass}{checkEvery}{prices}</>)}
      {specials}
      {group('Device', device)}
    </fieldset>
  )
}
