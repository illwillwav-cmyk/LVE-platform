import { describe, expect, it } from 'vitest'
import { newItem } from './library'
import { packagesToOrder, parsePackageFeet, perFootFromPackage, toOrderText, toPerFoot } from './package-feet'

describe('parsePackageFeet', () => {
  it.each([
    ['Cat6 riser 1000ft box', 1000],
    ['Cat6 riser 1000 ft', 1000],
    ['Cat6 plenum 1,000\' box', 1000],
    ['RG6 500\' reel', 500],
    ['CAT6 1M BOX', 1000],
    ['CAT6 1M', 1000],
    ['Cat6 305m', 1001],
    ['Cat6 305 m reel', 1001],
    ['Cat6 patch cable 7ft 6pk', 7],
    ['Cat6 1000FT riser, 1000 ft box', 1000],
  ])('%s → %d ft', (text, feet) => expect(parsePackageFeet(text)).toBe(feet))

  it.each([['Dome camera'], ['1000ft or 500ft'], ['2.5mm patch'], ['5 MP camera'], ['']])('%s → null', (text) =>
    expect(parsePackageFeet(text)).toBeNull())
})

describe('per foot', () => {
  it('turns a box price into a cost per foot, kept to 4 decimals of a cent', () => {
    expect(perFootFromPackage(9749, 1000)).toBe(9.749)
    expect(perFootFromPackage(6000, 500)).toBe(12)
    expect(perFootFromPackage(10000, 3)).toBe(3333.3333)
  })

  it('orders whole boxes', () => {
    expect(packagesToOrder(2340, 1000)).toBe(3)
    expect(packagesToOrder(2000, 1000)).toBe(2)
    expect(packagesToOrder(5, null)).toBeNull()
    expect(toOrderText(2340, 1000)).toBe('3 boxes (3,000 ft)')
    expect(toOrderText(400, 1000)).toBe('1 box (1,000 ft)')
    expect(toOrderText(400, null)).toBe('')
  })

  it('switches a $97.49, 2 h box to per foot', () => {
    const item = { ...newItem(), name: 'Cat5e riser 1000ft box', unit: 'ea', unit_cost_cents: 9749, labour_hours_per_unit: 2 }
    expect(toPerFoot(item, 1000)).toEqual({
      measure: 'length', unit: 'ft', package_feet: 1000, unit_cost_cents: 9.749, labour_hours_per_unit: 0.002,
    })
  })
})
