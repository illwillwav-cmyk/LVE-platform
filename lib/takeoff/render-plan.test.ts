import { expect, it } from 'vitest'
import type { PageGeom } from './geometry'
import { geomOf, importPlan, MAX_LEVEL_PIXELS, pickLevel, tilesOf, visibleTiles } from './render-plan'

// Review Focus 6
const E: PageGeom = { view: [0, 0, 3456, 2592], rotate: 0, userUnit: 1 }
const O: PageGeom = { view: [100, 100, 1324, 892], rotate: 0, userUnit: 1 }
const L: PageGeom = { view: [0, 0, 612, 792], rotate: 0, userUnit: 1 }, plan = importPlan(E)

it("plans the stored images of an E-size sheet, at the page's own rotation", () => {
  expect(plan).toEqual({ tile: 1024, levels: [{ scale: 2048 / 3456, width: 2048, height: 1536 }, { scale: 1.5, width: 5184, height: 3888 }, { scale: 3, width: 10368, height: 7776 }] })
  expect(importPlan({ ...E, rotate: 90 }).levels[2]).toMatchObject({ width: 7776, height: 10368 })
})

it('leaves out a level a small page does not need, and caps a huge page', () => {
  expect(importPlan(L).levels).toEqual([{ scale: 2048 / 792, width: 1583, height: 2048 }, { scale: 3, width: 1836, height: 2376 }])
  const huge = importPlan({ view: [0, 0, 14400, 14400], rotate: 0, userUnit: 1 }).levels
  expect(huge).toHaveLength(3)
  expect(huge[2].scale).toBeCloseTo(10000 / 14400, 6)
  expect(huge[2].width * huge[2].height).toBeLessThanOrEqual(MAX_LEVEL_PIXELS)
})

it('cuts a level into tiles, region by region', () => {
  const t = tilesOf(plan.levels[2], 1024)
  expect(t).toHaveLength(88)
  expect(t[0]).toEqual({ col: 0, row: 0, x: 0, y: 0, w: 1024, h: 1024 })
  expect(t[4]).toMatchObject({ col: 0, row: 1 })
  expect(t[87]).toEqual({ col: 10, row: 7, x: 10240, y: 7168, w: 128, h: 608 })
})

it('picks the level the screen needs', () => {
  expect(pickLevel(plan, 0.28, 2)).toBe(0); expect(pickLevel(plan, 0.5, 2)).toBe(1); expect(pickLevel(plan, 1, 2)).toBe(2)
  expect(pickLevel(plan, 8, 3)).toBe(2); expect(pickLevel(importPlan(L), 2.8, 1)).toBe(1)
})

it('asks only for the tiles on screen', () => {
  expect(visibleTiles(E, { zoom: 3, panX: 0, panY: 0, rotation: 0 }, plan.levels[2], 1024, 1000, 800).map((t) => [t.col, t.row])).toEqual([[0, 0]])
  expect(visibleTiles(E, { zoom: 3, panX: -1000, panY: -1000, rotation: 0 }, plan.levels[2], 1024, 1000, 800)).toHaveLength(4)
  expect(visibleTiles(E, { zoom: 0.3, panX: 0, panY: 0, rotation: 0 }, plan.levels[1], 1024, 4000, 3000)).toHaveLength(24)
})

it('reads a sheet row back into page geometry', () =>
  expect(geomOf({ page_box: [100, 100, 1324, 892], page_rotate: 90, user_unit: 1 })).toEqual({ ...O, rotate: 90 }))
