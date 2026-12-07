import { QueryClient } from '@tanstack/react-query'
import { expect, test } from 'vitest'
import {
  assembliesQuery, catalogChanges, invalidateCatalogue, itemFromLine, itemsQuery, newItem, newItemNamed, patchItemInAssemblies,
  type AssemblyRow,
} from '@/lib/library'
import { queryDefaults } from '@/lib/offline-cache'
import type { LineRow } from '@/lib/estimate-data'

const line: LineRow = {
  id: 'l1', created_at: '2026-01-01T00:00:00Z', version_id: 'v1', section_id: 's1', sort_order: 1, item_id: null,
  assembly_id: null, takeoff_item_id: null, takeoff_style: null, description: '  Cat6 plenum ', unit: 'ft', measure: 'length', quantity: 500,
  run_count: 4, drop_per_run: 10, waste_bp: 500, unit_cost_cents: 23.4567, labour_hours_per_unit: 0.0125,
  labour_class_id: 'c1', labour_rate_cents: 9000, material_markup_bp: 2000, labour_markup_bp: 3000, labour_difficulty: 1.25,
  device_type: null, cable_kind: null, device_style: null,
}

test('itemFromLine copies what the line holds and takes the Items page defaults for the rest', () => {
  const item = itemFromLine(line)
  expect(item).toEqual({
    ...newItem(), id: item.id, created_at: item.created_at, cost_updated_at: item.cost_updated_at, // clock stamps
    name: 'Cat6 plenum', unit: 'ft', measure: 'length', unit_cost_cents: 23.4567, labour_hours_per_unit: 0.0125, labour_class_id: 'c1',
  })
  expect(item.id).not.toBe(line.id)
  expect(item.is_active).toBe(true)
})

test('itemFromLine copies the line\'s device type and cable kind, left unconfirmed', () => {
  const item = itemFromLine({ ...line, device_type: 'cable', cable_kind: 'cat_copper' })
  expect(item).toMatchObject({ device_type: 'cable', cable_kind: 'cat_copper', device_type_confirmed: false })
})

test('catalogChanges holds only the values that differ from the library item', () => {
  const item = { ...itemFromLine(line), name: 'Renamed in the library', unit: 'm' }
  expect(catalogChanges(line, item)).toEqual({})
  expect(catalogChanges({ ...line, unit_cost_cents: 25 }, item)).toEqual({ unit_cost_cents: 25 })
  expect(catalogChanges({ ...line, labour_hours_per_unit: 0.02, labour_class_id: null }, item))
    .toEqual({ labour_hours_per_unit: 0.02, labour_class_id: null })
})

test('newItemNamed gives the Items page defaults under the trimmed name, and nothing for a blank name', () => {
  const item = newItemNamed('  Custom bracket ')!
  expect(item).toEqual({ ...newItem(), id: item.id, created_at: item.created_at, cost_updated_at: item.cost_updated_at, name: 'Custom bracket' }) // clock stamps
  expect(newItemNamed('')).toBeNull()
  expect(newItemNamed('   ')).toBeNull()
})

test('patchItemInAssemblies changes the item in every assembly that holds it and leaves the rest alone', () => {
  const part = (id: string, itemId: string) => ({
    id, created_at: '', assembly_id: 'a', item_id: itemId, quantity: 2, sort_order: 1, items: { ...newItem(), id: itemId, unit_cost_cents: 100 },
  })
  const assembly = (id: string, lines: ReturnType<typeof part>[]): AssemblyRow => ({
    id, created_at: '', name: id, category: '', description: '', is_active: true, device_type: null, tags: [], assembly_items: lines,
  })
  const rows = [assembly('a', [part('l1', 'i1'), part('l2', 'i2')]), assembly('b', [part('l3', 'i1')])]
  const out = patchItemInAssemblies(rows, 'i1', { unit: 'ft', unit_cost_cents: 12.5 })
  expect(out[0].assembly_items[0].items).toMatchObject({ unit: 'ft', unit_cost_cents: 12.5, labour_hours_per_unit: 0 })
  expect(out[1].assembly_items[0].items.unit_cost_cents).toBe(12.5)
  expect(out[0].assembly_items[1]).toBe(rows[0].assembly_items[1])
  expect(out[0].assembly_items[0].quantity).toBe(2)
  expect(patchItemInAssemblies(out, 'i1', { unit: 'ft', unit_cost_cents: 12.5 })).toEqual(out)
})

test('the catalogue is read once while fresh, and a catalogue save makes the next read reload items and assemblies', async () => {
  const qc = new QueryClient({ defaultOptions: { queries: queryDefaults } })
  const reads = { items: 0, assemblies: 0 }
  const items = { ...itemsQuery, queryFn: async () => { reads.items++; return [] } }
  const assemblies = { ...assembliesQuery, queryFn: async () => { reads.assemblies++; return [] } }
  await qc.fetchQuery(items)
  await qc.fetchQuery(assemblies)
  await qc.fetchQuery(items) // opening another estimate: still fresh
  await qc.fetchQuery(assemblies)
  expect(reads).toEqual({ items: 1, assemblies: 1 })
  invalidateCatalogue(qc)
  await qc.fetchQuery(items)
  await qc.fetchQuery(assemblies)
  expect(reads).toEqual({ items: 2, assemblies: 2 })
})

test('other screens count as fresh for a minute, and the catalogue for 10 minutes', () => {
  expect(queryDefaults.staleTime).toBe(60_000)
  expect(itemsQuery.staleTime).toBe(10 * 60_000)
  expect(assembliesQuery.staleTime).toBe(10 * 60_000)
})
