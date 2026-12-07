import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { iconFor } from '@/lib/device-icons'
import { styleOf } from '@/lib/takeoff/style'
import { MarksLayer, MarkSymbol, type MarkView } from './marks-layer'

const svg = (el: React.ReactNode) => renderToStaticMarkup(<svg>{el}</svg>)
const layer = (marks: MarkView[]) => svg(<MarksLayer marks={marks} selectedId={null} draft={null} readOnly onSelect={() => {}} onMove={() => {}} />)

describe('MarkSymbol', () => {
  // The snapshot was taken before device icons: an untyped line's marker is exactly as it was.
  it('draws every untyped style as before', () => {
    expect([null, ...Array.from({ length: 72 }, (_, i) => i)].map((s) => svg(<MarkSymbol style={s} />))).toMatchSnapshot()
  })
  it('draws a typed line\'s marker as its device icon in the line\'s colour', () => {
    const html = svg(<MarkSymbol style={3} deviceType="camera" deviceStyle="dome" />)
    expect(html).toContain(`fill="${styleOf(3).colour}"`)
    expect(html).toContain(iconFor('camera', 'dome').svgInner)
    expect(html).toContain('data-device-marker')
  })
})

describe('MarksLayer', () => {
  const run: MarkView = { id: 'r1', lineId: 'l1', points: [[0, 0], [10, 10]], style: 3, label: 'Cat6 run, 12 ft' }
  it('draws untyped markers and runs, selected or not, as before', () => {
    const marker: MarkView = { id: 'm0', lineId: 'l0', points: [[5, 5]], style: 7, label: 'Anchor marker' }
    const props = { draft: null, readOnly: false, onSelect: () => {}, onMove: () => {} }
    expect(svg(<MarksLayer marks={[marker, run]} selectedId={null} {...props} />)).toMatchSnapshot()
    expect(svg(<MarksLayer marks={[marker, run]} selectedId="m0" {...props} />)).toMatchSnapshot()
    expect(svg(<MarksLayer marks={[marker, run]} selectedId="r1" {...props} />)).toMatchSnapshot()
  })
  it('draws a run on a typed line as before', () => {
    expect(layer([{ ...run, deviceType: 'cable', deviceStyle: null }])).toBe(layer([run]))
  })
  it('draws a count mark on a typed line as its device marker', () => {
    const html = layer([{ id: 'm1', lineId: 'l2', points: [[5, 5]], style: 3, label: 'Dome marker', deviceType: 'camera', deviceStyle: 'dome' }])
    expect(html).toContain(iconFor('camera', 'dome').svgInner)
  })
})
