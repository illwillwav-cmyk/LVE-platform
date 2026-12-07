import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { fitView, imageMatrix, insidePage, MAX_ZOOM, pageToScreen, pinchView, screenToPage, viewMatrix, zoomAt, type PageGeom, type Pt, type Rotation, type View } from './geometry'

const E: PageGeom = { view: [0, 0, 3456, 2592], rotate: 0, userUnit: 1 }
const O: PageGeom = { view: [100, 100, 1324, 892], rotate: 0, userUnit: 1 }
const v: View = { zoom: 0.5, panX: 10, panY: 20, rotation: 0 }
const TURNS: Rotation[] = [0, 90, 180, 270]
const apply = (m: number[], [x, y]: Pt): Pt => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]

// Review Focus 1
it('puts a page point on the screen at each quarter turn', () => {
  expect(pageToScreen([300, 300], E, v)).toEqual([160, 1166])
  expect(pageToScreen([300, 300], { ...E, rotate: 90 }, v)).toEqual([160, 170])
  expect(pageToScreen([300, 300], { ...E, rotate: 180 }, v)).toEqual([1588, 170])
  expect(pageToScreen([300, 300], { ...E, rotate: 270 }, v)).toEqual([1156, 1598])
})

it("adds the sheet's turn to the page's own", () =>
  expect(pageToScreen([300, 300], { ...E, rotate: 90 }, { ...v, rotation: 90 })).toEqual(pageToScreen([300, 300], { ...E, rotate: 180 }, v)))

it('handles a media box that does not start at the origin', () => {
  expect(pageToScreen([100, 892], O, { zoom: 2, panX: 0, panY: 0, rotation: 0 })).toEqual([0, 0])
  expect(pageToScreen([1324, 100], O, { zoom: 2, panX: 0, panY: 0, rotation: 0 })).toEqual([2448, 1584])
})

it('comes back to the same page point from the screen, at every turn, zoom and pan', () => {
  const p: Pt = [1234.56, 789.01]
  for (const base of [E, O]) for (const rotate of TURNS) for (const rotation of [0, 90] as Rotation[])
    for (const zoom of [0.1, 1, 7.3]) for (const [panX, panY] of [[0, 0], [-812.5, 40.25]]) {
      const g = { ...base, rotate }, view = { zoom, panX, panY, rotation }
      expect(screenToPage(pageToScreen(p, g, view), g, view)).toEqual(p)
    }
})

it('a stored point does not depend on zoom, pan or pixel ratio', () => {
  const a: View = { zoom: 0.37, panX: -120, panY: 55, rotation: 0 }
  const b: View = { zoom: 2.4 * 2, panX: 900.5, panY: -3000, rotation: 90 }   // a zoomed, turned view on a 2x screen
  expect(screenToPage(pageToScreen([500, 500], E, a), E, a)).toEqual(screenToPage(pageToScreen([500, 500], E, b), E, b))
  expect(screenToPage(pageToScreen([500, 500], E, a), E, a)).toEqual([500, 500])
})

it('agrees with PDF.js on where a page point is drawn, on the three pages of the test drawing set', async () => {
  // This is also the only check of the fixture itself.
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const data = new Uint8Array(readFileSync(new URL('../../e2e/fixtures/takeoff-set.pdf', import.meta.url)))
  const task = pdfjs.getDocument({ data }), doc = await task.promise
  expect(doc.numPages).toBe(3)
  expect(await doc.getPageLabels()).toEqual(['E-101', 'E-102', 'E-103'])
  const [p1, p2, p3] = await Promise.all([1, 2, 3].map((n) => doc.getPage(n)))
  expect([p1.view, p1.rotate, p1.userUnit]).toEqual([[0, 0, 3456, 2592], 0, 1])
  expect(p2.rotate).toBe(90)
  expect(p3.view).toEqual([100, 100, 1324, 892])
  for (const page of [p1, p2, p3]) for (const r of TURNS) {
    const g = { view: page.view, rotate: page.rotate, userUnit: page.userUnit } as PageGeom
    const view: View = { zoom: 0.7, panX: 13, panY: -40, rotation: r }
    const viewport = page.getViewport({ scale: 0.7, rotation: (g.rotate + r) % 360, offsetX: 13, offsetY: -40 })
    const p: Pt = [g.view[0] + 300, g.view[1] + 300]
    const want = viewport.convertToViewportPoint(...p)
    expect(pageToScreen(p, g, view)[0]).toBeCloseTo(want[0], 6)
    expect(pageToScreen(p, g, view)[1]).toBeCloseTo(want[1], 6)
  }
  await task.destroy()
})

it('gives the same answer as a matrix', () => {
  for (const g of [E, O]) for (const rotate of TURNS) for (const rotation of [0, 90] as Rotation[]) {
    const geom = { ...g, rotate }, view = { zoom: 0.7, panX: 13, panY: -40, rotation }, p: Pt = [g.view[0] + 300, g.view[1] + 300]
    expect(apply(viewMatrix(geom, view), p)).toEqual(pageToScreen(p, geom, view))
  }
})

// Review Focus 6
it('puts a stored image where page space says it is', () => {
  for (const g of [E, { ...E, rotate: 90 as Rotation }, O]) for (const r of [0, 90] as Rotation[]) for (const s of [2048 / 3456, 3]) {
    const view: View = { zoom: 0.7, panX: 13, panY: -40, rotation: r }, p: Pt = [g.view[0] + 300, g.view[1] + 300]
    const q = pageToScreen(p, g, { zoom: s, panX: 0, panY: 0, rotation: 0 })   // p's pixel in the stored image
    const applied = apply(imageMatrix(g, view, s), q)
    expect(applied[0]).toBeCloseTo(pageToScreen(p, g, view)[0], 6)
    expect(applied[1]).toBeCloseTo(pageToScreen(p, g, view)[1], 6)
  }
})

it('fits a sheet in the box, centred', () => {
  const f = fitView(E, 0, 1000, 800)
  expect(f.zoom).toBeCloseTo(968 / 3456, 9); expect(f.panX).toBeCloseTo(16); expect(f.panY).toBeCloseTo(37)
  const t = fitView(E, 90, 1000, 800)
  expect(t.zoom).toBeCloseTo(768 / 3456, 9); expect(t.panX).toBeCloseTo(212); expect(t.panY).toBeCloseTo(16)
})

it('zooms about the cursor', () => {
  const f = fitView(E, 0, 1000, 800), z = zoomAt(f, [500, 400], 2, 0.05, MAX_ZOOM)
  expect(z.zoom).toBeCloseTo(f.zoom * 2, 9)
  expect(screenToPage([500, 400], E, z)).toEqual(screenToPage([500, 400], E, f))
})

it('stops at the zoom limits', () => expect(zoomAt(v, [0, 0], 1000, 0.05, MAX_ZOOM).zoom).toBe(MAX_ZOOM))

it('knows a click outside the sheet', () => {
  expect(insidePage([50, 50], O)).toBe(false)
  expect(insidePage([100, 892], O)).toBe(true)
})

it('a pinch zooms by the finger spread and keeps the page point under the fingers', () => {
  const v: View = { zoom: 0.5, panX: 10, panY: 20, rotation: 90 }
  const g: PageGeom = { ...E, rotate: 90 }
  const a0: Pt = [100, 100], b0: Pt = [200, 100], a1: Pt = [40, 160], b1: Pt = [240, 160]   // twice as far apart, midpoint moved
  const p = pinchView(v, a0, b0, a1, b1, 0.05, MAX_ZOOM)
  expect(p.zoom).toBeCloseTo(1)
  expect(p.rotation).toBe(90)
  const under = screenToPage([150, 100], g, v)   // under the starting midpoint
  const [x, y] = pageToScreen(under, g, p)
  expect(x).toBeCloseTo(140); expect(y).toBeCloseTo(160)   // now under the new midpoint
  expect(pinchView(v, a0, b0, [0, 0], [1000, 0], 0.05, MAX_ZOOM).zoom).toBe(5)   // 10x spread
  expect(pinchView(v, a0, b0, [0, 0], [10000, 0], 0.05, MAX_ZOOM).zoom).toBe(MAX_ZOOM)
  expect(pinchView(v, a0, a0, a1, b1, 0.05, MAX_ZOOM).zoom).toBe(0.5)   // no spread to start from: pan only
})
