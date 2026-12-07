import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { DeviceIcon, DeviceMarker } from '@/components/device-icon'
import { iconFor, LVE_DEVICE_ICONS } from './device-icons'
import { DEVICE_TYPES, fittingStyle, STYLES_FOR, type DeviceType } from './device-types'

// Types drawn with the generic icon on purpose: cabling, parts and labour that are not a device on the drawing.
const GENERIC_TYPES: DeviceType[] = ['fire_alarm_interface', 'cable', 'poe_injector', 'camera_power_supply', 'nvr_licence', 'hard_drive',
  'cable_support', 'conduit', 'firestop', 'mount', 'programming_labour', 'other']

describe('LVE_DEVICE_ICONS', () => {
  it('has the sheet\'s 35 icons with unique keys', () => {
    expect(LVE_DEVICE_ICONS).toHaveLength(35)
    expect(new Set(LVE_DEVICE_ICONS.map((i) => i.key)).size).toBe(35)
  })
  it('gives every device type its own icon, or generic on purpose', () => {
    for (const { id } of DEVICE_TYPES) expect(iconFor(id, null).key === 'generic', id).toBe(GENERIC_TYPES.includes(id))
  })
  it('has an icon for every style', () => {
    for (const [type, styles] of Object.entries(STYLES_FOR)) for (const s of styles!) {
      const icon = iconFor(type as DeviceType, s)
      expect(icon.type, s).toBe(type)
    }
    expect(iconFor('card_reader', 'reader_keypad').key).toBe('card_reader_keypad')
    expect(iconFor('card_reader', 'reader_standard').key).toBe('card_reader')
  })
  it('resolves type and style, then the type, then generic', () => {
    expect(iconFor('camera', 'ptz').key).toBe('camera_ptz')
    expect(iconFor('camera', null).key).toBe('camera_dome')   // the sheet has no plain camera: its first camera icon is the dome
    expect(iconFor('other', null).key).toBe('generic')
    expect(iconFor(null, null).key).toBe('generic')
    expect(iconFor('wap', 'dome').key).toBe('wap')            // a style that does not fit falls back to the type
  })
  it('has well-formed markup in every icon', () => {
    for (const { key, svgInner } of LVE_DEVICE_ICONS) {
      const stack: string[] = []
      for (const [, close, name, self] of svgInner.matchAll(/<(\/?)([a-z]+)\b[^>]*?(\/?)>/g)) {
        if (self) continue
        if (close) expect(stack.pop(), key).toBe(name)
        else stack.push(name)
      }
      expect(stack, key).toEqual([])
      expect(svgInner, key).not.toMatch(/<(script|foreignObject)|on[a-z]+=/i)
    }
  })
})

describe('fittingStyle', () => {
  it('keeps a style that fits the type and clears one that does not', () => {
    expect(fittingStyle('camera', 'ptz')).toBe('ptz')
    expect(fittingStyle('card_reader', 'ptz')).toBeNull()
    expect(fittingStyle('wap', 'dome')).toBeNull()
    expect(fittingStyle(null, 'dome')).toBeNull()
  })
})

describe('DeviceIcon and DeviceMarker', () => {
  it('draws the icon as a hidden 24 x 24 svg in the text colour', () => {
    const html = renderToStaticMarkup(<DeviceIcon type="camera" style="dome" />)
    expect(html).toMatch(/^<svg viewBox="0 0 24 24"[^>]*stroke="currentColor"[^>]*aria-hidden="true">/)
    expect(html).toContain(iconFor('camera', 'dome').svgInner)
  })
  it('draws the marker filled, with a white glyph, a white ring and the label chip', () => {
    const html = renderToStaticMarkup(<svg><DeviceMarker type="card_reader" style="reader_keypad" fill="#14275a" label="CR-03" /></svg>)
    expect(html).toContain('<circle r="15" fill="#14275a" stroke="white" stroke-width="2">')
    expect(html).toContain('color="white"')
    expect(html).toContain(iconFor('card_reader', 'reader_keypad').svgInner)
    expect(html).toContain('>CR-03</text>')
    expect(renderToStaticMarkup(<svg><DeviceMarker type="camera" style={null} fill="red" /></svg>)).not.toContain('<text')
  })
})
