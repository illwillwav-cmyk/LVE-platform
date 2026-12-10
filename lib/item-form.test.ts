import { describe, expect, it } from 'vitest'
import { newItem } from '@/lib/library'
import { cleanCapacities, foldedErrorMessage, itemPatchFromLine, lineDifferences, linePatchFromItem, toItemPatch, toNewItem, validateItem, type ItemDraft } from '@/lib/item-form'
import type { LineRow } from '@/lib/estimate-data'

const draft = (extra: Partial<ItemDraft> = {}): ItemDraft => ({ ...newItem(), name: 'Dome camera', ...extra })
const line = (extra: Partial<LineRow> = {}) => ({ unit_cost_cents: 100, labour_hours_per_unit: 1, labour_class_id: null, unit: 'ea', ...extra }) as LineRow

describe('validateItem', () => {
  it('a camera takes a horizontal field of view from 1° to 360°, or none', () => {
    expect(validateItem(draft({ device_type: 'camera', hfov_deg: 98.3 })).hfov_deg).toBeUndefined()
    expect(validateItem(draft({ device_type: 'camera', hfov_deg: null })).hfov_deg).toBeUndefined()
    expect(validateItem(draft({ device_type: 'camera', hfov_deg: 400 })).hfov_deg).toBe('Horizontal field of view must be 1° to 360°, or empty')
    expect(cleanCapacities(draft({ device_type: 'nvr', hfov_deg: 99 })).hfov_deg).toBeNull()
  })
  it('asks for a name', () => expect(validateItem(draft({ name: '  ' })).name).toBe('Give the item a name'))
  it('refuses a negative cost', () => expect(validateItem(draft({ unit_cost_cents: -1 })).unit_cost_cents).toBe('Unit cost must be 0 or more'))
  it('refuses hours that are not a number', () =>
    expect(validateItem(draft({ labour_hours_per_unit: NaN })).labour_hours_per_unit).toBe('Labor per unit must be 0 or more, in hours like 1.5 or minutes like 15m'))
  it('refuses 0 or a non-number feet per box, and allows none', () => {
    expect(validateItem(draft({ measure: 'length', package_feet: 0 })).package_feet).toBe('Feet per box/reel must be more than 0')
    expect(validateItem(draft({ measure: 'length', package_feet: NaN })).package_feet).toBe('Feet per box/reel must be more than 0')
    expect(validateItem(draft({ measure: 'length', package_feet: null })).package_feet).toBeUndefined()
  })
  it('passes a valid draft', () => expect(validateItem(draft())).toEqual({}))
  it('takes MSRP as whole cents 0 or more, or empty', () => {
    for (const msrp_cents of [null, 0, 124000]) expect(validateItem(draft({ msrp_cents })).msrp_cents).toBeUndefined()
    for (const msrp_cents of [-1, NaN, 1.5]) expect(validateItem(draft({ msrp_cents })).msrp_cents).toBe('MSRP must be 0 or more, to the cent, or empty')
  })
  it('takes warranty months as a whole number 0 to 240, or empty', () => {
    for (const ok of [null, 0, 36, 240]) expect(validateItem(draft({ warranty_months: ok })).warranty_months).toBeUndefined()
    for (const bad of [-1, 241, 1.5, NaN]) expect(validateItem(draft({ warranty_months: bad })).warranty_months).toBe('Warranty must be a whole number of months, 0 to 240')
  })
  it('takes Check price every as whole days 1 to 3650, or empty for the company setting', () => {
    for (const ok of [null, 1, 30, 3650]) expect(validateItem(draft({ price_check_days: ok })).price_check_days).toBeUndefined()
    for (const bad of [0, 3651, 1.5, NaN]) expect(validateItem(draft({ price_check_days: bad })).price_check_days).toMatch(/^Check price every must be/)
  })
  it('refuses a capacity typed as a non-number, a negative or a part port', () => {
    expect(validateItem(draft({ device_type: 'poe_switch', poe_watts: NaN })).poe_watts).toBe('PoE watts must be 0 or more')
    expect(validateItem(draft({ device_type: 'maglock', amps: -1 })).amps).toBe('Amps must be 0 or more')
    expect(validateItem(draft({ device_type: 'poe_switch', ports: 1.5 })).ports).toBe('Ports must be a whole number, 0 or more')
    expect(validateItem(draft({ device_type: 'access_controller', doors: 4, amps: 1.25 }))).toEqual({})
  })
  it('ignores a bad number in a capacity the device type does not show', () =>
    expect(validateItem(draft({ device_type: 'camera', ports: NaN, amps: -1 }))).toEqual({}))
})

describe('cleanCapacities', () => {
  it('drops numbers the device type does not use', () => expect(cleanCapacities(draft({ device_type: 'camera', ports: 8 })).ports).toBeNull())
  it('keeps numbers the device type uses', () => expect(cleanCapacities(draft({ device_type: 'poe_switch', ports: 8 })).ports).toBe(8))
  it('keeps grid-typed numbers on an untyped item when only the cost changed', () => {
    const before = { ...newItem(), name: 'PoE switch 24', device_type: null, ports: 24, poe_watts: 370 }
    expect(toItemPatch(before, cleanCapacities({ ...before, unit_cost_cents: 500 }, before))).toEqual({ unit_cost_cents: 500 })
  })
  it('clears hidden numbers when the type is changed in the form', () => {
    const before = { ...newItem(), device_type: null, ports: 24 }
    expect(cleanCapacities({ ...before, device_type: 'camera' }, before).ports).toBeNull()
  })
})

describe('toNewItem', () => {
  it('confirms a type that is set', () => expect(toNewItem(draft({ device_type: 'camera' })).device_type_confirmed).toBe(true))
  it('leaves no type unconfirmed', () => expect(toNewItem(draft({ device_type: null })).device_type_confirmed).toBe(false))
})

describe('toItemPatch', () => {
  const before = { ...newItem(), name: 'Dome camera' }
  // Review Focus 3: only the item row changes. Without device_type_confirmed in the patch, the fill-on-confirm trigger never
  // runs, so no estimate line (a locked version's included) is written: a line's own style stays null and reads the item's.
  it('sends a style change as the style alone', () =>
    expect(toItemPatch({ ...before, device_type: 'camera' }, { ...before, device_type: 'camera', device_style: 'dome' })).toEqual({ device_style: 'dome' }))
  it('is empty when nothing changed', () => expect(toItemPatch(before, { ...before })).toEqual({}))
  it('confirms a changed device type', () =>
    expect(toItemPatch(before, { ...before, device_type: 'camera' })).toEqual({ device_type: 'camera', device_type_confirmed: true }))
})

describe('lineDifferences', () => {
  it('lists a cost that differs', () => {
    const item = { ...newItem(), unit_cost_cents: 100, labour_hours_per_unit: 1 }
    expect(lineDifferences(line({ unit_cost_cents: 250 }), item)).toEqual([{ field: 'unit_cost_cents', line: 250, item: 100 }])
  })
  it('gives the line the item\'s cost, hours and labor class', () =>
    expect(linePatchFromItem(draft({ unit_cost_cents: 5, labour_hours_per_unit: 2, labour_class_id: 'c1' })))
      .toEqual({ unit_cost_cents: 5, labour_hours_per_unit: 2, labour_class_id: 'c1' }))
  it('never takes the customer\'s special cost into the catalog, and gives it back to the line (finding 1)', () => {
    const item = { ...newItem(), unit_cost_cents: 200, labour_hours_per_unit: 1 }
    const special = line({ unit_cost_cents: 150, labour_hours_per_unit: 2 })
    const diffs = lineDifferences(special, item, 150)
    expect(diffs.map((d) => d.field)).toEqual(['labour_hours_per_unit'])
    expect(itemPatchFromLine(diffs)).toEqual({ labour_hours_per_unit: 2 })
    // a hand price that is not the special cost is still a difference
    expect(lineDifferences(line({ unit_cost_cents: 180 }), item, 150).map((d) => d.field)).toContain('unit_cost_cents')
    expect(linePatchFromItem(draft({ unit_cost_cents: 200, labour_hours_per_unit: 1, labour_class_id: null }), 150).unit_cost_cents).toBe(150)
  })
})

describe('foldedErrorMessage', () => {
  it('names an error a phone keeps under More details, and nothing for an essential field (finding 6)', () => {
    expect(foldedErrorMessage(validateItem(draft({ price_check_days: 0 })))).toBe('Fix Check price every in More details')
    expect(foldedErrorMessage(validateItem(draft({ name: '', unit_cost_cents: -1 })))).toBeNull()
    expect(foldedErrorMessage({ warranty_months: 'x', ports: 'y' })).toBe('Fix Warranty, Ports in More details')
  })
})
