import { describe, expect, it } from 'vitest'
import { parseMarkup, type Mark } from '@/lib/walk-markup'
import { sheetSource } from '@/lib/plans'
import { tilePrefix } from '@/lib/takeoff/sheet-images'
import {
  arrowPath, cableFeet, cloudPath, coneAngle, coneFromHandle, coneTip, defaultFov, defaultRange, deviceCodes, feetOf, imageGeom,
  lensPatch, lensToAngle, thinPoints, wedgePath,
} from '@/lib/walk-prints'

const close = (a: number, b: number, d = 0.01) => expect(Math.abs(a - b)).toBeLessThan(d)
const nums = (path: string) => (path.match(/-?\d+(\.\d+)?/g) ?? []).map(Number)

describe('length from the sheet scale', () => {
  it('feet are page units times feet per unit, to the hundredth', () => expect(feetOf(100, 0.5)).toBe(50))
  it('rounds like the takeoff does', () => expect(feetOf(3, 1 / 3)).toBe(1))
  it('no scale, no feet', () => { expect(feetOf(100, null)).toBeNull(); expect(cableFeet([[0, 0], [3, 4]], null)).toBeNull() })
  it('a cable run adds its legs', () => expect(cableFeet([[0, 0], [3, 4], [3, 10]], 2)).toBe(22))
})

describe('camera cones', () => {
  it('type defaults: 99° bullet, dome and turret; 180° multi-sensor; 360° fisheye; 60° PTZ', () => {
    expect(['bullet', 'dome', 'turret'].map((s) => defaultFov(s as 'dome'))).toEqual([99, 99, 99])
    expect(defaultFov('multisensor')).toBe(180)
    expect(defaultFov('fisheye')).toBe(360)
    expect(defaultFov('ptz')).toBe(60)
    expect(defaultFov(null)).toBe(99)
  })
  it("the pin's own angle, then the catalogue item's, then the type's", () => {
    expect(coneAngle({ fov_angle: 45 }, 98.3, 'bullet')).toBe(45)
    expect(coneAngle({ fov_angle: null }, 98.3, 'bullet')).toBe(98.3)
    expect(coneAngle({ fov_angle: null }, null, 'bullet')).toBe(99)
    expect(coneAngle({ fov_angle: null }, undefined, 'fisheye')).toBe(360)
  })
  it('lens mm to a horizontal angle (1/2.8" sensor)', () => {
    close(lensToAngle(2.8)!, 90, 0.1)
    close(lensToAngle(4)!, 70, 0.1)
    expect(lensToAngle(12)).toBeLessThan(30)
    expect(lensToAngle(0)).toBeNull()
  })
  it("a typed lens keeps the camera model's datasheet angle (3 mm Hanwha stays 99°), and sets one only without a model angle", () => {
    expect(lensPatch(3, 99)).toEqual({ lens_mm: 3 })
    expect(lensPatch(2.8, null)).toEqual({ lens_mm: 2.8, fov_angle: lensToAngle(2.8) })
    expect(lensPatch(null, 99)).toEqual({ lens_mm: null })
  })
  it('a 90° wedge facing +x: from the camera to the two edges at the range', () => {
    const p = wedgePath([10, 20], 0, 90, 100)
    expect(p.startsWith('M10 20 L')).toBe(true)
    const n = nums(p)
    close(n[2], 10 + 100 * Math.SQRT1_2); close(n[3], 20 - 100 * Math.SQRT1_2)   // first edge at -45°
    close(n.at(-2)!, 10 + 100 * Math.SQRT1_2); close(n.at(-1)!, 20 + 100 * Math.SQRT1_2)   // second at +45°
    expect(p).toMatch(/A100 100 0 0 1/)   // small arc, counter-clockwise in page space
    expect(p.endsWith('Z')).toBe(true)
  })
  it('a 180°-plus wedge takes the large arc; 360° is a full circle', () => {
    expect(wedgePath([0, 0], 90, 270, 10)).toMatch(/A10 10 0 1 1/)
    const full = wedgePath([0, 0], 0, 360, 10)
    expect(full).not.toMatch(/L/)
    expect(full.match(/A/g)).toHaveLength(2)
  })
  it('the handle sits at the tip and dragging it sets direction and range', () => {
    const tip = coneTip([0, 0], 90, 50)
    close(tip[0], 0); close(tip[1], 50)
    expect(coneFromHandle([10, 10], [10, 0])).toEqual({ fov_dir: 270, fov_range: 10 })
    expect(coneFromHandle([0, 0], [-5, 0])).toEqual({ fov_dir: 180, fov_range: 5 })
  })
  it('a new cone reaches 50 ft on a scaled sheet, an eighth of the page without one', () => {
    expect(defaultRange(0.5, [0, 0, 1000, 1000])).toBe(100)
    expect(defaultRange(null, [0, 0, 800, 600])).toBe(125)
  })
})

describe('markup shapes', () => {
  it('an arrow is its shaft and two head strokes ending at the tip', () => {
    const p = arrowPath([0, 0], [100, 0])
    expect(p.startsWith('M0 0 L100 0')).toBe(true)
    expect(p.match(/L100 0/g)!.length).toBe(2)
  })
  it('a cloud is a closed run of outward bumps round the box, whichever corners were dragged', () => {
    const a = cloudPath([0, 0], [100, 50]), b = cloudPath([100, 50], [0, 0])
    expect(a).toBe(b)
    expect(a.startsWith('M0 0')).toBe(true)
    expect(a.endsWith('Z')).toBe(true)
    expect(a.match(/A/g)!.length).toBeGreaterThanOrEqual(8)
  })
  it('pen strokes drop points closer than the step and keep the last, at most 2000', () => {
    expect(thinPoints([[0, 0], [0.1, 0], [1, 0], [1.2, 0]], 0.5)).toEqual([[0, 0], [1, 0], [1.2, 0]])
    expect(thinPoints(Array.from({ length: 5000 }, (_, i) => [i, 0] as [number, number]), 0.5)).toHaveLength(2000)
  })
  it('device pins are numbered by type in the order dropped', () => {
    const codes = deviceCodes([
      { id: 'b', kind: 'device', device_type: 'camera', created_at: '2026-12-09T02:00:00Z' },
      { id: 'a', kind: 'device', device_type: 'camera', created_at: '2026-12-09T01:00:00Z' },
      { id: 'r', kind: 'device', device_type: 'card_reader', created_at: '2026-12-09T03:00:00Z' },
      { id: 'n', kind: 'note', device_type: null, created_at: '2026-12-09T03:00:00Z' },
    ])
    expect(Object.fromEntries(codes)).toEqual({ a: 'CAM-01', b: 'CAM-02', r: 'RDR-01' })
  })
})

describe('photos and sheets', () => {
  it('a photo of a print is a page a third of its pixels, so the top tile level is the photo itself', () =>
    expect(imageGeom(3000, 2400)).toEqual({ view: [0, 0, 1000, 800], rotate: 0, userUnit: 1 }))
  it('a converted walk sheet reads its tiles where the walk stored them', () => {
    expect(tilePrefix({ tile: 1024, levels: [], prefix: 'walks/w1' }, 'e1')).toBe('walks/w1')
    expect(tilePrefix({ tile: 1024, levels: [] }, 'e1')).toBe('e1')
    expect(sheetSource({ id: 's', job_id: 'j', takeoff_sheet_id: 't', images: { tile: 1024, levels: [], prefix: 'walks/w1' } }, 'e'))
      .toEqual({ prefix: 'walks/w1', id: 't' })
  })
  it('drawings on a photo survive a save and load, clouds included', () => {
    const marks: Mark[] = [
      { kind: 'arrow', color: '#ef4444', thick: false, points: [[0.1, 0.2], [0.5, 0.6]] },
      { kind: 'cloud', color: '#3b82f6', thick: true, points: [[0.2, 0.2], [0.4, 0.3]] },
      { kind: 'pen', color: '#111827', thick: false, points: [[0, 0], [0.1, 0.1], [0.2, 0.15]] },
      { kind: 'text', color: '#facc15', thick: false, points: [[0.3, 0.3]], text: 'Mount here' },
    ]
    expect(parseMarkup(JSON.parse(JSON.stringify(marks)))).toEqual(marks)
  })
})
