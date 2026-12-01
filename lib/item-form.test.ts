import { describe, expect, it } from 'vitest'
import { newItem } from '@/lib/library'
import { cleanCapacities, lineDifferences, linePatchFromItem, toItemPatch, toNewItem, validateItem, type ItemDraft } from '@/lib/item-form'
import type { LineRow } from '@/lib/estimate-data'

const draft = (extra: Partial<ItemDraft> = {}): ItemDraft => ({ ...newItem(), name: 'Dome camera', ...extra })
const line = (extra: Partial<LineRow> = {}) => ({ unit_cost_cents: 100, labour_hours_per_unit: 1, labour_class_id: null, unit: 'ea', ...extra }) as LineRow

describe('validateItem', () => {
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
  it('takes warranty months as a whole number 0 to 240, or empty', () => {
    for (const ok of [null, 0, 36, 240]) expect(validateItem(draft({ warranty_months: ok })).warranty_months).toBeUndefined()
    for (const bad of [-1, 241, 1.5, NaN]) expect(validateItem(draft({ warranty_months: bad })).warranty_months).toBe('Warranty must be a whole number of months, 0 to 240')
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
})
