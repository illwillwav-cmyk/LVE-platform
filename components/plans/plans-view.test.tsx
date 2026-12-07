import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { PlanDevice } from '@/lib/plan-devices'
import { pageToView, planPinsKey, type JobSheet, type PlanPin } from '@/lib/plans'
import { viewMatrix, type Rotation } from '@/lib/takeoff/geometry'
import { geomOf } from '@/lib/takeoff/render-plan'
import { DeviceLayer } from './device-layer'
import { filterPins, PinList } from './pin-list'
import { PinLayer, pinTransform } from './pin-layer'
import { isDropShortcut, PlansView } from './plans-view'

vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }))

// No DOM in this suite (node environment): screens render to markup, and the viewer's matrix is composed by hand.
const sheet = (o: Partial<JobSheet> = {}) => ({
  id: 's1', job_id: 'j1', takeoff_sheet_id: null, page_box: [0, 0, 3456, 2592], page_rotate: 0, rotation: 0, user_unit: 1, page_no: 1,
  sheet_number: 'T-101', title: 'Site plan', archived: false, images: { tile: 512, levels: [{ scale: 0.1, width: 346, height: 259 }] }, ...o,
}) as JobSheet
const device = (d: Partial<PlanDevice> = {}): PlanDevice => ({ mark_id: 'm1', job_sheet_id: 's1', x: 100, y: 200, device_type: 'camera', device_style: 'ptz',
  item_name: 'Axis Q6075 PTZ', slot_label: null, label: 'CAM-03', ...d })
const pin = (p: Partial<PlanPin>) => ({ id: 'p1', sheet_id: 's1', kind: 'task', status: 'todo', label: 'Mount reader', x: 100, y: 200, created_at: '2026-12-01', ...p }) as PlanPin

type M = [number, number, number, number, number, number]   // CSS matrix(a b c d e f)
const mul = (m: M, n: M): M => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]]
// The pin's own CSS transform, read back from the string the layer writes, with --k = 1 / zoom.
function pinMatrix(css: string, k: number): M {
  const t = /translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(var\(--k\), calc\(-1 \* var\(--k\)\)\) rotate\(([-\d.]+)deg\)/.exec(css)!
  const [x, y, deg] = t.slice(1).map(Number), r = (deg * Math.PI) / 180, c = Math.round(Math.cos(r)), s = Math.round(Math.sin(r))
  return mul(mul([1, 0, 0, 1, x, y], [k, 0, 0, -k, 0, 0]), [c, s, -s, c, 0, 0])
}

describe('pin placement through the viewer', () => {
  const sheets = [sheet(), sheet({ page_rotate: 90 }), sheet({ page_box: [10, 20, 1210, 920], page_rotate: 270 }), sheet({ page_rotate: 90, page_box: [0, 0, 612, 792] })]
  it.each([0, 90, 180, 270] as const)('sits on pageToView\'s point, upright and the same size, at viewing turn %i', (rotation: Rotation) => {
    for (const s of sheets) for (const zoom of [0.05, 0.4, 1, 3.5, 8]) for (const [x, y] of [[100, 200], [0.5, 611.25], [400, 10]]) {
      const view = { zoom, panX: -123.5, panY: 77, rotation }
      const m = mul(viewMatrix(geomOf(s), view), pinMatrix(pinTransform(x, y, (s.page_rotate + rotation) % 360), 1 / zoom))
      const [sx, sy] = pageToView(x, y, s, view)
      expect(m[4]).toBeCloseTo(sx, 6); expect(m[5]).toBeCloseTo(sy, 6)                       // where pageToView says
      for (const [got, want] of m.slice(0, 4).map((v, i) => [v, [1, 0, 0, 1][i]])) expect(got).toBeCloseTo(want, 9)   // 1:1 on screen, glyph upright
    }
  })
  it('writes the pin\'s page point and draws it at least 32 px with a 44 px target', () => {
    const html = renderToStaticMarkup(<svg><PinLayer pins={[pin({ x: 12.5, y: 40 })]} codes={new Map([['p1', 'T-1']])} turn={90} selectedId={null} placing={false} onSelect={() => {}} /></svg>)
    expect(html).toContain('transform:translate(12.5px, 40px) scale(var(--k), calc(-1 * var(--k))) rotate(-90deg)')
    expect(html).toContain('r="16"'); expect(html).toContain('r="22"')
    expect(html).toContain('aria-label="Task T-1: Mount reader, To do"'); expect(html).toContain('fill="#6b7280"')
  })
})

describe('device placement through the viewer (Review Focus 4)', () => {
  it('draws a device on a 90° sheet where pageToView says, upright, navy, 32 px with a 44 px target and its label', () => {
    const s = sheet({ page_rotate: 90 }), view = { zoom: 0.4, panX: -50, panY: 30, rotation: 0 as Rotation }
    const html = renderToStaticMarkup(<svg><DeviceLayer devices={[device({ x: 12.5, y: 40 })]} turn={90} labels selectedId={null} placing={false} onSelect={() => {}} /></svg>)
    const css = /transform:([^"]+)"/.exec(html)![1]
    expect(css).toBe(pinTransform(12.5, 40, 90))
    const m = mul(viewMatrix(geomOf(s), view), pinMatrix(css, 1 / view.zoom))
    const [sx, sy] = pageToView(12.5, 40, s, view)
    expect(m[4]).toBeCloseTo(sx, 6); expect(m[5]).toBeCloseTo(sy, 6)
    for (const [got, want] of m.slice(0, 4).map((v, i) => [v, [1, 0, 0, 1][i]])) expect(got).toBeCloseTo(want, 9)
    expect(html).toContain('data-device-marker'); expect(html).toContain('fill="var(--navy)"')
    expect(html).toContain('r="15"'); expect(html).toContain('r="22"'); expect(html).toContain('>CAM-03<')
    expect(renderToStaticMarkup(<svg><DeviceLayer devices={[device()]} turn={0} labels={false} selectedId={null} placing={false} onSelect={() => {}} /></svg>)).not.toContain('>CAM-03<')
  })
})

describe('pin list', () => {
  const pins = [pin({ id: 'a' }), pin({ id: 'b', kind: 'problem', status: 'open', label: 'No power' }), pin({ id: 'c', status: 'done', label: 'Core drill' })]
  it('filters by kind and by status', () => {
    expect(filterPins(pins, { kind: 'problem', status: 'all' }).map((p) => p.id)).toEqual(['b'])
    expect(filterPins(pins, { kind: 'all', status: 'Done' }).map((p) => p.id)).toEqual(['c'])
    expect(filterPins(pins, { kind: 'task', status: 'Open' })).toEqual([])
  })
  it('shows each pin with its code, label and status chip', () => {
    const html = renderToStaticMarkup(<PinList pins={pins} codes={new Map([['a', 'T-1'], ['b', 'P-1'], ['c', 'T-2']])} filter={{ kind: 'all', status: 'all' }}
      onFilter={() => {}} selectedId="b" onSelect={() => {}} />)
    for (const t of ['T-1', 'P-1', 'No power', 'Core drill', '>Open<', '>Done<', '>To do<']) expect(html).toContain(t)
    expect(html).toContain('data-pin-row="b" aria-pressed="true"')
  })
})

describe('PlansView', () => {
  const page = (props: Partial<Parameters<typeof PlansView>[0]>, data: { sheets: JobSheet[]; pins: PlanPin[]; devices?: PlanDevice[] } = { sheets: [sheet()], pins: [pin({})] }) => {
    const client = new QueryClient()
    client.setQueryData(planPinsKey('j1'), { devices: [], ...data })
    const ui: ReactNode = <PlansView jobId="j1" estimateId={null} role="tech" readOnly={false} {...props} />
    return renderToStaticMarkup(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
  }
  it('offers + Pin only when it can drop one', () => {
    expect(page({ onDropPin: () => {}, kinds: ['task'] })).toContain('aria-label="Drop a pin"')
    expect(page({ onDropPin: () => {}, kinds: ['task'], readOnly: true })).not.toContain('Drop a pin')
    expect(page({ onDropPin: () => {}, kinds: [] })).not.toContain('Drop a pin')
    expect(page({})).not.toContain('Drop a pin')
    expect(page({ onDropPin: () => {}, kinds: ['task'] }, { sheets: [sheet({ archived: true })], pins: [] })).not.toContain('Drop a pin')   // superseded sheet
  })
  it('lays out by its own width, not the window\'s (it sits in narrow columns on /field and /my), with 44 px zoom buttons on phones', () => {
    const html = page({})
    expect(html).toMatch(/class="@container /)
    expect(html).toContain('@4xl:grid-cols-[200px_minmax(0,1fr)_330px]')
    expect(html).not.toMatch(/[ "]lg:grid-cols/)
    expect(html).toContain('max-lg:[&amp;_button]:size-11')
  })
  it('moving a pin: says how, drops + Pin, and makes that pin the one that takes the pointer', () => {
    const html = page({ onDropPin: () => {}, kinds: ['task'], moving: pin({}) })
    expect(html).toContain('Drag the pin, or tap the plan where it goes.')
    expect(html).not.toContain('Drop a pin')
    expect(html).toMatch(/data-pin-id="p1"[^>]*class="pointer-events-auto cursor-move/)
  })
  it('shows the sheet, its pins and the Plan / List toggle', () => {
    const html = page({})
    for (const t of ['T-101', 'Site plan', 'aria-label="Task T-1: Mount reader, To do"', '>Plan<', 'List (1)']) expect(html).toContain(t)
  })
  it('shows the sheet\'s devices on the plan and in a Devices list, with the Devices and Labels switches on', () => {
    const html = page({}, { sheets: [sheet()], pins: [pin({})], devices: [device(), device({ mark_id: 'm2', job_sheet_id: 'other', label: 'CAM-04' })] })
    expect(html).toContain('aria-label="CAM-03: PTZ camera, Axis Q6075 PTZ"')
    expect(html).toContain('data-device-row="m1"')
    expect(html).not.toContain('CAM-04')   // another sheet's
    expect(html).toContain('List (2)')
    expect(html).toMatch(/role="switch" aria-checked="true"[^>]*>.*Devices/)
    expect(html).toMatch(/role="switch" aria-checked="true"[^>]*>Labels/)
  })
  it('draws a dropped device as a navy device marker with its label, counts it under Devices with the takeoff\'s and tags it Added', () => {
    const dropped = pin({ id: 'd1', kind: 'device', status: null, label: 'CAM-25', device_type: 'camera', device_style: 'ptz' })
    const html = page({}, { sheets: [sheet()], pins: [pin({}), dropped], devices: [device()] })
    expect(html).toMatch(/data-pin-id="d1"[^>]*aria-label="Device CAM-25: PTZ camera, PTZ camera"/)
    expect(html).toMatch(/data-pin-id="d1".*?data-device-marker="".*?<circle[^>]*fill="var\(--navy\)"/)
    expect(html).toMatch(/Devices <span[^>]*>2<\/span>/)
    expect(html).toContain('ADDED')
    expect(page({}, { sheets: [sheet()], pins: [dropped], devices: [] })).toContain('List (1)')
  })
  it('says so when the job has no drawings', () => expect(page({}, { sheets: [], pins: [] })).toContain('No drawings on this job yet.'))
  it('gives office and supervisors on a writable job the sheet menu and uploads (also when empty); nobody else', () => {
    const uploads = <button type="button">Upload sheets</button>
    for (const role of ['office', 'supervisor'] as const) {
      expect(page({ role, uploads })).toContain('aria-label="Sheet actions"')
      expect(page({ role, uploads })).toContain('Upload sheets')
      expect(page({ role, uploads }, { sheets: [], pins: [] })).toContain('Upload sheets')
      expect(page({ role, uploads, readOnly: true })).not.toMatch(/Sheet actions|Upload sheets/)
    }
    expect(page({ role: 'tech', uploads })).not.toMatch(/Sheet actions|Upload sheets/)
    expect(page({ role: 'tech', uploads }, { sheets: [], pins: [] })).not.toContain('Upload sheets')
  })
  it('puts the kind tabs in the plan\'s toolbar when wide (the list hides its copy there), and the layers in the rail', () => {
    const html = page({})
    const groups = html.match(/role="group" aria-label="Filter pins by kind"/g)!
    expect(groups).toHaveLength(2)
    expect(html).toMatch(/hidden min-h-12[^"]*@4xl:flex"><div role="group" aria-label="Filter pins by kind"/)
    expect(html).toMatch(/role="group" aria-label="Filter pins by kind" class="[^"]*@4xl:hidden/)
    expect(html.match(/role="group" aria-label="Layers"/g)).toHaveLength(2)   // head row chips below @4xl, rail rows at @4xl
  })
  it('has a Pins layer switch, on, beside Devices and Labels', () => {
    const html = page({})
    expect(html).toMatch(/role="switch" aria-checked="true"[^>]*>.*?Pins</)
    expect(html.match(/role="switch"/g)).toHaveLength(6)
  })
  it('the desktop Drop a pin says P; the office panel is not drawn until PlansView is measured wide', () => {
    const html = page({ onDropPin: () => {}, kinds: ['task'], inspect: () => <p>panel</p>, fill: true })
    expect(html).toMatch(/aria-label="Drop a pin"[^>]*>.*?Drop a pin <kbd aria-hidden="true"[^>]*>P<\/kbd>/)
    expect(html).not.toContain('panel</p>')
    expect(html).toContain('@4xl:flex-1')
    expect(html).not.toContain('100dvh-29rem')
  })
})

describe('isDropShortcut', () => {
  const key = (o: Partial<Parameters<typeof isDropShortcut>[0]> = {}) => ({ key: 'p', metaKey: false, ctrlKey: false, altKey: false, target: null, ...o })
  it('P or p starts a pin; not with a modifier, in a field or while a dialog is open', () => {
    expect(isDropShortcut(key(), false)).toBe(true)
    expect(isDropShortcut(key({ key: 'P' }), false)).toBe(true)
    expect(isDropShortcut(key({ key: 'o' }), false)).toBe(false)
    expect(isDropShortcut(key({ metaKey: true }), false)).toBe(false)
    expect(isDropShortcut(key(), true)).toBe(false)
    const field = { closest: (s: string) => (s.includes('input') ? {} : null) } as unknown as EventTarget
    expect(isDropShortcut(key({ target: field }), false)).toBe(false)
    expect(isDropShortcut(key({ target: { isContentEditable: true, closest: () => null } as unknown as EventTarget }), false)).toBe(false)
  })
})
