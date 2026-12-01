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
