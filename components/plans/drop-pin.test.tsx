import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { nextLabel } from '@/lib/devices'
import type { PlanDevice } from '@/lib/plan-devices'
import { canDropPin, devicePinArgs, dropKinds, type PlanPin } from '@/lib/plans'
import { readOnlyClient } from '@/lib/supabase/read-only'
import { deviceCardRows } from './device-card'
import { DeviceOptions, DROP_TYPES, hasStyles } from './device-layer'
import { usedDeviceLabels } from './drop-pin'

vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }))

describe('+ Pin → Device', () => {
  it('builds create_pinned_device\'s arguments from the picker: type, style, the spot, label and note', () => {
    expect(devicePinArgs({ jobId: 'j1', sheetId: 's1', x: 310, y: 1180 }, { type: 'camera', style: 'dome', label: 'CAM-25', note: '' })).toEqual({
      p_job: 'j1', p_sheet: 's1', p_x: 310, p_y: 1180, p_type: 'camera', p_style: 'dome', p_label: 'CAM-25', p_note: '' })
  })
  it('asks the style only of a type that has styles', () => {
    expect(hasStyles('camera')).toBe(true); expect(hasStyles('card_reader')).toBe(true)
    expect(hasStyles('wap')).toBe(false); expect(hasStyles('access_controller')).toBe(false)
  })
  it('lists every type with an icon, then a type\'s styles', () => {
    expect(DROP_TYPES).toEqual(expect.arrayContaining(['camera', 'card_reader', 'wap', 'access_controller']))
    const types = renderToStaticMarkup(<DeviceOptions type={null} onType={() => {}} onStyle={() => {}} />)
    expect(types).toContain('aria-label="Device type"'); expect(types).toContain('Card reader'); expect(types).toContain('>CAM<')
    const styles = renderToStaticMarkup(<DeviceOptions type="camera" onType={() => {}} onStyle={() => {}} />)
    for (const w of ['Dome', 'Bullet', 'PTZ', 'Fisheye 360']) expect(styles).toContain(w)
    expect(styles).not.toContain('Keypad reader')
  })
  it('suggests the next label past the registry, the takeoff\'s devices and the dropped ones', () => {
    const plans = {
      devices: [{ label: 'CAM-01' }, { label: 'CAM-04' }] as PlanDevice[],
      pins: [{ kind: 'device', label: 'CAM-07' }, { kind: 'task', label: 'CAM-99' }] as PlanPin[],
    }
    expect(nextLabel('camera', usedDeviceLabels(['CAM-05'], plans))).toBe('CAM-08')
    expect(nextLabel('camera', usedDeviceLabels(['CAM-12'], plans))).toBe('CAM-13')
    expect(nextLabel('card_reader', usedDeviceLabels([], undefined))).toBe('RDR-01')
  })
  it('read only: no Device on a closed job, and View as refuses create_pinned_device', () => {
    expect(dropKinds('tech')).toContain('device')
    for (const status of ['complete', 'cancelled']) expect(canDropPin('tech', { status }, 'device')).toBe(false)
    const db = readOnlyClient({ rpc: () => 'rpc' } as never, 'Sam')
    expect(() => (db as { rpc: (f: string, a: object) => unknown }).rpc('create_pinned_device', {})).toThrow('Read only while viewing as Sam.')
  })
})

describe('the device card', () => {
  it('shows type, style, label, sheet and note, and never money', () => {
    const rows = deviceCardRows({ label: 'CAM-02', device_type: 'camera', device_style: 'ptz', item_name: 'PTZ 30x', note: 'By the gate' }, 'E-101')
    expect(rows.map(([k, v]) => [k, v])).toEqual([['Type', 'Camera'], ['Style', 'PTZ'], ['Label', 'CAM-02'], ['Sheet', 'E-101'], ['Note', 'By the gate']])
    expect(rows.flat().join(' ')).not.toMatch(/\$|cost|price|cents/i)
  })
})
