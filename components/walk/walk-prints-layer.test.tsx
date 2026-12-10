import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { WalkMark } from '@/lib/walk-prints'
import { WalkPrintsLayer } from './walk-prints-layer'

const mark = (id: string, extra: Partial<WalkMark>): WalkMark => ({
  id, created_at: '2026-12-09T00:00:00Z', updated_at: '2026-12-09T00:00:00Z', created_by: null, walk_id: 'w', print_id: 'p',
  kind: 'note', points: [[10, 10]], color: '#ef4444', device_type: null, device_style: null, item_id: null, label: '', note: '',
  fov_dir: null, fov_angle: null, fov_range: null, lens_mm: null, mount_height_ft: null, ...extra,
})
const cam = mark('c', { kind: 'device', device_type: 'camera', device_style: 'bullet', fov_dir: 0, fov_range: 100 })
const run = mark('r', { kind: 'cable', points: [[0, 0], [30, 40]] })
const draw = (o: { showCones?: boolean; ftPerPt?: number | null; hfov?: number | null }) => renderToStaticMarkup(
  <svg><WalkPrintsLayer marks={[cam, run, mark('q', { kind: 'question', note: 'Where is the IDF?' })]} codes={new Map([['c', 'CAM-01']])}
    turn={0} ftPerPt={o.ftPerPt ?? null} pageBox={[0, 0, 800, 600]} showCones={o.showCones ?? true} hfov={() => o.hfov ?? null}
    selectedId={null} placing={false} photoCount={(id) => (id === 'q' ? 2 : 0)} onSelect={() => {}} /></svg>)

describe('WalkPrintsLayer', () => {
  it("draws a camera's view cone, and hides it when Camera views is off", () => {
    expect(draw({})).toContain('data-cone="c"')
    expect(draw({ showCones: false })).not.toContain('data-cone')
  })
  it("the cone is the catalogue model's width when the pin has none", () => {
    const wide = draw({ hfov: 170 }), normal = draw({})
    expect(wide).not.toEqual(normal)
  })
  it('a cable run shows its feet from the scale, or asks for the scale', () => {
    expect(draw({ ftPerPt: 0.5 })).toContain('25 ft')
    expect(draw({})).toContain('set scale')
  })
  it('names each pin for a screen reader, with the question and its photo count', () => {
    const html = draw({})
    expect(html).toContain('aria-label="CAM-01"')
    expect(html).toContain('aria-label="Question, Where is the IDF?"')
    expect(html).toMatch(/>2<\/text>/)
  })
})
