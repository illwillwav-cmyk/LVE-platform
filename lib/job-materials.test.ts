import { expect, it } from 'vitest'
import { materialTotals } from './job-materials'

const row = (item_id: string | null, description: string, part_number: string, unit: string, quantity: number) =>
  ({ item_id, description, manufacturer: '', part_number, unit, quantity })
const cam = (q: number) => row('i-cam', 'Dome camera', 'DC-4', 'ea', q)
const cable = (q: number) => row('i-cable', 'Cat6 plenum', 'C6P', 'ft', q)
const free = (description: string, unit: string, q: number) => row(null, description, '', unit, q)

it('adds the same item across tasks', () => expect(materialTotals([cam(12), cable(1430), cam(4)]))
  .toEqual([expect.objectContaining({ description: 'Cat6 plenum', quantity: 1430 }), expect.objectContaining({ description: 'Dome camera', quantity: 16 })]))
it('nets a deduct against the same item and hides what nets to nothing', () => {
  expect(materialTotals([cam(12), cam(-2)])[0].quantity).toBe(10); expect(materialTotals([cam(2), cam(-2)])).toEqual([]) })
it('keeps rows with no library item apart by description and unit', () =>
  expect(materialTotals([free('Conduit', 'ft', 10), free('Conduit', 'ea', 2), free('Conduit', 'ft', 5)]).map((m) => [m.unit, m.quantity]))
    .toEqual([['ea', 2], ['ft', 15]]))
it('has no float noise', () => expect(materialTotals([cam(0.1), cam(0.2)])[0].quantity).toBe(0.3))

const mark = (id: string, q: number, ordered_at: string | null, by = 'Will') =>
  ({ ...cam(q), id, ordered_at, ordered_by_name: ordered_at ? by : '', ordered_note: '' })
it('collects the member ids and is ordered only when every member is', () => {
  const [all] = materialTotals([mark('a', 1, '2026-12-05T10:00:00Z'), mark('b', 2, '2026-12-06T10:00:00Z', 'Ana')])
  expect(all.ids).toEqual(['a', 'b'])
  expect(all.ordered).toEqual({ at: '2026-12-06T10:00:00Z', by: 'Ana', note: '' })
  expect(all.partly).toBeNull()
  const [part] = materialTotals([mark('a', 1, '2026-12-05T10:00:00Z'), mark('b', 2, null)])
  expect(part.ordered).toBeNull()
  expect(part.partly).toEqual({ ordered: 1, of: 3 })
  expect(part.openIds).toEqual(['b'])
  expect(part.sample.id).toBe('a')
})
it('a deduct added after the mark keeps the part ordered', () => {
  const [m] = materialTotals([mark('a', 3, '2026-12-05T10:00:00Z'), mark('d', -1, null)])
  expect(m.quantity).toBe(2)
  expect(m.ordered?.at).toBe('2026-12-05T10:00:00Z')
  expect(m.partly).toBeNull()
})
it('a change order adding to a part already bought shows it partly ordered, and only the new row is open', () => {
  const [m] = materialTotals([mark('a', 2, '2026-12-05T10:00:00Z'), mark('co', 1, null)])
  expect(m.ordered).toBeNull()
  expect(m.partly).toEqual({ ordered: 2, of: 3 })
  expect(m.openIds).toEqual(['co'])
})
