import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { validateItem, type ItemDraft } from '@/lib/item-form'
import { newItem } from '@/lib/library'
import { perFootFromPackage } from '@/lib/package-feet'
import type { SupplierRow } from '@/lib/suppliers'
import { ItemForm } from './item-form'
import { addVendorOption, VendorCombobox } from './vendor-combobox'

// No DOM in this suite (node environment, no Testing Library installed): screens render to markup, typing is the parsed draft.
const vendors: SupplierRow[] = [{ id: 'v1', name: 'ADI', email: '', created_at: '2026-11-17T00:00:00Z' }]
const withData = (ui: ReactNode) => {
  const client = new QueryClient()
  client.setQueryData(['suppliers'], vendors)
  client.setQueryData(['labour-classes'], [])
  return renderToStaticMarkup(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}
const draft = (extra: Partial<ItemDraft> = {}): ItemDraft => ({ ...newItem(), name: 'Item', ...extra })
const form = (d: ItemDraft, props: Partial<Parameters<typeof ItemForm>[0]> = {}) =>
  withData(<ItemForm value={d} onChange={() => {}} errors={{}} {...props} />)

describe('ItemForm', () => {
  it('groups the fields under Basics, Pricing and Device', () => {
    const html = form(draft())
    for (const h of ['Basics', 'Pricing', 'Device']) expect(html).toContain(`>${h}</h3>`)
    for (const l of ['Name', 'Manufacturer', 'Part number', 'Preferred vendor', 'Category', 'Active', 'Unit', 'Measure', 'Unit cost', 'Labor per unit',
      'Labor class', 'Device type']) expect(html).toContain(`>${l}</label>`)
  })
  it('offers Check price every with the company setting as its placeholder, and says how old a saved item\'s price is', () => {
    const client = new QueryClient()
    client.setQueryData(['labour-classes'], [])
    client.setQueryData(['company-settings'], { price_check_days: 90 })
    const old = new Date(Date.now() - 125 * 86_400_000).toISOString()
    const html = renderToStaticMarkup(<QueryClientProvider client={client}>
      <ItemForm value={draft({ id: 'i1', cost_updated_at: old })} onChange={() => {}} errors={{}} vendorPrices={[]} onVendorPricesChange={() => {}} />
    </QueryClientProvider>)
    expect(html).toContain('>Check price every … days</label>')
    expect(html).toContain('placeholder="90 (company setting)"')
    expect(html).toContain('Price is 4 months old, past the 90-day check')
  })
  it('offers MSRP under the cost as reference only, and shows it read-only by the cost from an estimate line', () => {
    const html = form(draft({ msrp_cents: 124000 }))
    expect(html).toContain('>MSRP</label>')
    expect(html).toContain('value="$1,240.00"')
    expect(html).toContain('Reference only — never on proposals')
    const fromLine = form(draft({ msrp_cents: 124000 }), { msrpReadOnly: true })
    expect(fromLine).not.toContain('>MSRP</label>')
    expect(fromLine).toContain('MSRP $1,240.00')
    expect(form(draft({ msrp_cents: null }), { msrpReadOnly: true })).not.toContain('MSRP')
  })
  it('shows Ports for a PoE switch and not for a camera', () => {
    expect(form(draft({ device_type: 'poe_switch' }))).toContain('>Ports</label>')
    expect(form(draft({ device_type: 'camera' }))).not.toContain('>Ports</label>')
  })
  it('shows Style only for a type with styles, starting at Not set, with only that type\'s styles', () => {
    const camera = form(draft({ device_type: 'camera' }))
    expect(camera).toContain('>Style</label>')
    expect(camera).toMatch(/<option value="" selected="">Not set<\/option><option value="dome">Dome<\/option>/)
    expect(camera).toContain('>Fisheye 360</option>')
    expect(camera).not.toContain('>Keypad reader</option>')
    expect(form(draft({ device_type: 'card_reader', device_style: 'reader_keypad' }))).toMatch(/<option value="reader_keypad" selected="">Keypad reader<\/option>/)
    for (const t of ['wap', null] as const) expect(form(draft({ device_type: t }))).not.toContain('>Style</label>')
  })
  it('shows Cable kind only for cable', () => {
    expect(form(draft({ device_type: 'cable' }))).toContain('>Cable kind</label>')
    expect(form(draft({ device_type: 'camera' }))).not.toContain('>Cable kind</label>')
  })
  it('shows Includes storage for an NVR and Self-powered for locks and controllers', () => {
    expect(form(draft({ device_type: 'nvr' }))).toContain('>Includes storage</label>')
    for (const t of ['electric_strike', 'maglock', 'access_controller'] as const) expect(form(draft({ device_type: t }))).toContain('>Self-powered</label>')
    const camera = form(draft({ device_type: 'camera' }))
    expect(camera).not.toContain('>Includes storage</label>')
    expect(camera).not.toContain('>Self-powered</label>')
  })
  it('shows the error for a negative unit cost, and marks the field', () => {
    const d = draft({ unit_cost_cents: -500 })
    const html = form(d, { errors: validateItem(d) })
    expect(html).toContain('Unit cost must be 0 or more')
    expect(html).toMatch(/aria-invalid="true"[^>]*value="-\$5\.00"|value="-\$5\.00"[^>]*aria-invalid="true"/)
  })
  it('shows labor per unit in minutes under an hour, with an example of each form', () => {
    const html = form(draft({ labour_hours_per_unit: 0.25 }), { hints: { labour_hours_per_unit: 'This line: 10 min' } })
    expect(html).toMatch(/value="15 min"/)
    expect(html).toContain('This line: 10 min · e.g. 1.5 or 15m')
    expect(form(draft())).toContain('e.g. 1.5 or 15m')
  })
  it('shows a hint under its field', () => expect(form(draft(), { hints: { unit_cost_cents: 'This line: $135.75' } })).toContain('This line: $135.75'))
  it('offers box or reel pricing only for a Length item, and shows the box price from the cost per foot', () => {
    expect(form(draft())).not.toContain('Feet per box/reel')
    const html = form(draft({ measure: 'length', unit: 'ft', package_feet: 1000, unit_cost_cents: 9.749 }))
    expect(html).toContain('>Sold by the box or reel</h4>')
    expect(html).toContain('>Feet per box/reel</label>')
    expect(html).toMatch(/value="\$97\.49"/)
    expect(form(draft({ measure: 'length', package_feet: null }))).not.toContain('>Box/reel price</label>')
  })
  it('shows the box price to the cent when the feet do not divide it, so a typed price is kept', () => {
    // $1.00 typed with 1001 ft is 0.0999 per foot; unrounded that shows as $0.999999 and replaces the typing.
    expect(form(draft({ measure: 'length', unit: 'ft', package_feet: 1001, unit_cost_cents: perFootFromPackage(100, 1001) }))).toMatch(/value="\$1\.00"/)
    expect(form(draft({ measure: 'length', unit: 'ft', package_feet: 1001, unit_cost_cents: perFootFromPackage(12500, 1001) }))).toMatch(/value="\$125\.00"/)
  })
  it('shows the chosen vendor', () => expect(form(draft({ supplier_id: 'v1' }))).toContain('ADI'))
})

describe('VendorCombobox', () => {
  it('offers to add a new name', () => expect(addVendorOption(vendors, ' Anixter ')).toBe('Add vendor “Anixter”'))
  it('does not offer to add a name that exists in another case', () => expect(addVendorOption(vendors, 'adi')).toBeNull())
  it('does not offer to add a blank name', () => expect(addVendorOption(vendors, '  ')).toBeNull())
  it('says No vendor when none is chosen', () => expect(withData(<VendorCombobox value={null} onChange={() => {}} />)).toContain('No vendor'))
})
