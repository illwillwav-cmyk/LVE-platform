import { expect, test } from 'vitest'
import type { DeviceType } from '@/lib/device-types'
import { cantCheckList, DEVICE_TYPES, deviceLabel, guessCableKind, guessDeviceType, medianHoursByType } from '@/lib/device-types'

test.each([
  ['Axis P3245 dome camera', 'count', 'camera', null],
  ['Cat6 plenum', 'length', 'cable', 'cat_copper'],
  ['HES 5000 strike', 'count', 'electric_strike', null],
  ['24-port PoE switch', 'count', 'poe_switch', null],
  ['NVR 16 channel licence', 'count', 'nvr_licence', null],
  ['Altronix lock power supply', 'count', 'lock_power_supply', null],
  ['Programming and commissioning', 'count', 'programming_labour', null],
  ['Widget', 'count', 'other', null],
  ['OM4 fiber', 'count', 'cable', 'fiber'],
] as const)('%s (%s) is guessed as %s / %s', (name, measure, type, kind) => {
  const item = { name, category: '', measure }
  expect(guessDeviceType(item)).toBe(type)
  expect(guessCableKind(item)).toBe(kind)
})

test('the category counts toward the guess', () => {
  expect(guessDeviceType({ name: 'P3245', category: 'Dome', measure: 'count' })).toBe('camera')
})

test('labels follow the spec list, and an untyped item reads as Other', () => {
  expect(DEVICE_TYPES).toHaveLength(38)
  expect(DEVICE_TYPES[0]).toEqual({ id: 'camera', label: 'Camera' })
  expect(deviceLabel('cable_support')).toBe('Cable support (J-hook, tray)')
  expect(deviceLabel(null)).toBe('Other')
})

test('medianHoursByType takes the middle value of active, typed items with hours', () => {
  const it = (device_type: 'camera' | 'wap' | 'rex' | null, labour_hours_per_unit: number, is_active = true) =>
    ({ device_type, labour_hours_per_unit, is_active })
  expect(medianHoursByType([
    it('camera', 4), it('camera', 1), it('camera', 2),
    it('wap', 1), it('wap', 3),
    it('camera', 100, false), it('camera', 0), it('rex', 0), it(null, 5),
  ])).toEqual({ camera: 2, wap: 2 })
})

test('cantCheckList names each active item missing a number a capacity check needs', () => {
  const item = (name: string, device_type: DeviceType | null, facts: Partial<Record<'ports' | 'poe_watts' | 'poe_draw_w'
    | 'channels' | 'outputs' | 'amps' | 'doors', number>> = {}, self_powered: boolean | null = null, is_active = true) => ({
    name, device_type, is_active, self_powered, ports: null, poe_watts: null, poe_draw_w: null, channels: null, outputs: null,
    amps: null, doors: null, ...facts,
  })
  expect(cantCheckList([item('24-port switch', 'poe_switch', { poe_watts: 370 })])).toEqual(['Can\'t check: set ports on 24-port switch'])
  expect(cantCheckList([item('24-port switch', 'poe_switch', { ports: 24, poe_watts: 370 })])).toEqual([])
  expect(cantCheckList([item('Injector', 'poe_injector')])).toEqual(['Can\'t check: set PoE watts on Injector'])
  expect(cantCheckList([item('ACU 2 door', 'access_controller', { doors: 2, outputs: 2 }, true)]))
    .toEqual(['Can\'t check: set amps on ACU 2 door'])
  // Not self-powered: outputs and amps are not needed; a self-powered strike needs no amps.
  expect(cantCheckList([item('ACU', 'access_controller', { doors: 2 }, false), item('Strike', 'electric_strike', {}, true)])).toEqual([])
  expect(cantCheckList([item('Old switch', 'poe_switch', {}, null, false), item('Thing', null), item('Mount', 'mount')])).toEqual([])
  expect(cantCheckList([item('Dome', 'camera'), item('Maglock', 'maglock'), item('LPS', 'lock_power_supply', { amps: 4 })])).toEqual([
    'Can\'t check: set PoE draw (W) on Dome', 'Can\'t check: set amps on Maglock', 'Can\'t check: set outputs on LPS',
  ])
})
