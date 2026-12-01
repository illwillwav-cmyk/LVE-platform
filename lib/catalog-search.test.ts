import { expect, test } from 'vitest'
import { catalogMakers, filterCatalog, type CatalogQuery } from '@/lib/catalog-search'
import { newItem, type ItemRow } from '@/lib/library'
import type { SupplierRow } from '@/lib/suppliers'

const suppliers: SupplierRow[] = [
  { id: 'adi', name: 'ADI', created_at: '2026-01-01T00:00:00Z' } as SupplierRow,
  { id: 'wesco', name: 'Wesco', created_at: '2026-01-01T00:00:00Z' } as SupplierRow,
]
const item = (name: string, patch: Partial<ItemRow> = {}): ItemRow => ({ ...newItem(), id: name, name, ...patch })
const items = [
  item('Dome camera', { supplier_id: 'adi', manufacturer: 'Axis', unit_cost_cents: 30000 }),
  item('Bullet camera', { supplier_id: 'wesco', manufacturer: 'Hanwha', unit_cost_cents: 20000 }),
  item('Cat6 plenum', { supplier_id: null, manufacturer: 'axis', part_number: 'C6-P', unit_cost_cents: 50 }),
  item('Radio', { supplier_id: null, manufacturer: '', unit_cost_cents: 9000 }),
]
const q = (patch: Partial<CatalogQuery>): CatalogQuery => ({ text: '', supplierId: null, manufacturer: null, sort: 'best', ...patch })
const names = (rows: ItemRow[]) => rows.map((r) => r.name)

test('the vendor filter keeps only that vendor\'s items, and none keeps items with no vendor', () => {
  expect(names(filterCatalog(items, q({ supplierId: 'wesco' }), suppliers))).toEqual(['Bullet camera'])
  expect(names(filterCatalog(items, q({ supplierId: 'none' }), suppliers))).toEqual(['Cat6 plenum', 'Radio'])
})

test('the manufacturer filter ignores capitals', () => {
  expect(names(filterCatalog(items, q({ manufacturer: 'axis' }), suppliers))).toEqual(['Dome camera', 'Cat6 plenum'])
})

test('every typed word must match the name, part number, manufacturer or vendor', () => {
  expect(names(filterCatalog(items, q({ text: 'adi dome' }), suppliers))).toEqual(['Dome camera'])
  expect(names(filterCatalog(items, q({ text: 'ADI' }), suppliers))).toEqual(['Dome camera', 'Radio'])
  expect(names(filterCatalog(items, q({ text: 'c6-p' }), suppliers))).toEqual(['Cat6 plenum'])
  expect(names(filterCatalog(items, q({ text: 'dome wesco' }), suppliers))).toEqual([])
})

test('best match keeps the catalog order; lowest cost sorts low to high', () => {
  expect(names(filterCatalog(items, q({}), suppliers))).toEqual(names(items))
  expect(names(filterCatalog(items, q({ sort: 'cost' }), suppliers))).toEqual(['Cat6 plenum', 'Radio', 'Bullet camera', 'Dome camera'])
})

test('vendor and manufacturer sorts go by that name then item name, blanks last', () => {
  expect(names(filterCatalog(items, q({ sort: 'vendor' }), suppliers))).toEqual(['Dome camera', 'Bullet camera', 'Cat6 plenum', 'Radio'])
  expect(names(filterCatalog(items, q({ sort: 'manufacturer' }), suppliers))).toEqual(['Cat6 plenum', 'Dome camera', 'Bullet camera', 'Radio'])
})

test('catalogMakers lists each manufacturer once under its first spelling', () => {
  expect(catalogMakers(items)).toEqual([['axis', 'Axis'], ['hanwha', 'Hanwha']])
})
