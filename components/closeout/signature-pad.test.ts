import { expect, it } from 'vitest'
import { canvasPoint } from './signature-pad'

// Mounted 300 px wide at 2x (backing 600 x 360), then shown 600 px wide after a rotation.
it('maps a touch to the drawing at the size it was mounted, whatever the size shown', () => {
  expect(canvasPoint(110, 60, { left: 10, top: 20, width: 300, height: 180 }, 600, 360, 2)).toEqual([100, 40])
  expect(canvasPoint(310, 60, { left: 10, top: 20, width: 600, height: 180 }, 600, 360, 2)).toEqual([150, 40])
  expect(canvasPoint(610, 200, { left: 10, top: 20, width: 600, height: 180 }, 600, 360, 2)).toEqual([300, 180])
})
