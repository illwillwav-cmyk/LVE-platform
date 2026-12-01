import { expect, it } from 'vitest'
import type { Pt } from './geometry'
import { polylineLength, replacesTypedQuantity, takeoffQuantity } from './quantity'

// The same worked example as supabase/tests/10_takeoff_marks.test.sql
const runs: { sheet_id: string; points: Pt[] }[] = [{ sheet_id: 's1', points: [[0, 0], [300, 400], [300, 1000]] }, { sheet_id: 's2', points: [[0, 0], [0, 90]] }]

it('measures a run along its points', () => expect(polylineLength(runs[0].points)).toBe(1100))

it('counts markers', () => expect(takeoffQuantity('count', [{ sheet_id: 's1', points: [[5, 5]] }, { sheet_id: 's2', points: [[9, 9]] }], {})).toBe(2))

it('totals runs in feet across sheets, each at its own scale', () => {
  expect(takeoffQuantity('length', [runs[0]], { s1: 0.11111111 })).toBe(122.22)
  expect(takeoffQuantity('length', runs, { s1: 0.11111111, s2: 0.25 })).toBe(144.72)
  expect(takeoffQuantity('length', runs, { s1: 0.22222222, s2: 0.25 })).toBe(266.94)
})

it('rounds each run to the hundredth before adding', () => {   // 4.5 units at 0.11 is 0.495 ft: each run is 0.50, so two are 1.00 (rounding the sum would give 0.99)
  const half = { sheet_id: 's1', points: [[0, 0], [0, 4.5]] as Pt[] }
  expect(takeoffQuantity('length', [half], { s1: 0.11 })).toBe(0.5)
  expect(takeoffQuantity('length', [half, half], { s1: 0.11 })).toBe(1)
})

it('is 0 with no marks', () => expect(takeoffQuantity('count', [], {})).toBe(0))

it('adds 0 for a run on a sheet with no scale', () => expect(takeoffQuantity('length', runs, { s1: 0.11111111, s2: null })).toBe(122.22))

// Review Focus 5
it('asks before the first mark replaces a typed quantity', () => {
  expect(replacesTypedQuantity({ quantity: 40 }, false)).toBe(true); expect(replacesTypedQuantity({ quantity: 1 }, false)).toBe(false)
  expect(replacesTypedQuantity({ quantity: 0 }, false)).toBe(false); expect(replacesTypedQuantity({ quantity: 40 }, true)).toBe(false)
})
