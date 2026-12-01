import { expect, it } from 'vitest'
import { parseFeet, scaleFromCalibration, standardScaleFtPerPt } from './scale'

// Review Focus 3
it.each([['100', 100], ['100.5', 100.5], ["100'", 100], ['12\' 6"', 12.5], ['12\'-6"', 12.5], ["12'6", 12.5], ['6"', 0.5], ['12 ft', 12], ['12ft 6in', 12.5], ['12 ft 6 in', 12.5]])(
  'reads %s as feet', (t, ft) => expect(parseFeet(t)).toBe(ft))

it.each(['', 'abc', '0', '-5', '12\' 6 1/2"'])('refuses %s', (t) => expect(parseFeet(t)).toBeNull())

it('turns two points and a distance into a scale', () => {
  expect(scaleFromCalibration([300, 300], [1200, 300], 100)).toBe(0.11111111)
  expect(scaleFromCalibration([300, 300], [300.5, 300], 100)).toBeNull()
  expect(scaleFromCalibration([0, 0], [900, 0], 0)).toBeNull()
})

it('knows the standard scales', () => {
  expect(standardScaleFtPerPt(8, 1)).toBe(0.11111111)
  expect(standardScaleFtPerPt(8, 2)).toBe(0.22222222)
})
