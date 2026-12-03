import { describe, expect, it } from 'vitest'
import { generatePassword, guessLogin, passwordStrength, readLoginFields, removeLines, secretLines } from './vault'

// Made-up notes only.
describe('note flags', () => {
  it.each([
    'Gate code 1234',
    'gate code: #4455',
    'Code 9876 at the side door',
    'Alarm 5521',
    'pw: Hunter22',
    'Password is blue-Fish9',
    'NVR admin/Abc12345',
    'user/pass admin / Cam2024!',
    'Login: tech, Pass: Fake99',
    'Lockbox 3344 on the meter',
    'wifi password SampleNet99',
    'PIN 0420',
  ])('flags "%s"', (line) => expect(secretLines(line)).toEqual([0]))

  it.each([
    'Park in back',
    'Customer likes the blue faceplates',
    'Call Pat before 9',
    'Use the side door',
    'Passed inspection on 3/4',
    'Code compliance checked',
    'Door 3 is the IDF',
  ])('leaves "%s" alone', (line) => expect(secretLines(line)).toEqual([]))

  it('finds only the secret lines and removes only those', () => {
    const note = 'Park in back\nGate code 1234\nAsk for Pat\nNVR admin/Abc12345'
    expect(secretLines(note)).toEqual([1, 3])
    expect(removeLines(note, [1, 3])).toBe('Park in back\nAsk for Pat')
    expect(removeLines('Gate code 1234', [0])).toBe('')
    expect(removeLines('Gate code 1234\nPark in back', [0])).toBe('Park in back')
  })

  it('guesses the form from the lines', () => {
    expect(guessLogin(['Gate code 1234'])).toEqual({ kind: 'alarm', name: 'Gate code', username: '', secret: '1234' })
    expect(guessLogin(['NVR admin/Abc12345'])).toMatchObject({ kind: 'camera', username: 'admin', secret: 'Abc12345' })
    expect(guessLogin(['wifi password SampleNet99'])).toMatchObject({ kind: 'network', secret: 'SampleNet99' })
  })
})

describe('password generator', () => {
  it('makes 16 characters with every class and no look-alikes, different each time', () => {
    const pw = generatePassword()
    expect(pw).toHaveLength(16)
    expect(pw).toMatch(/[a-z]/)
    expect(pw).toMatch(/[A-Z]/)
    expect(pw).toMatch(/[2-9]/)
    expect(pw).toMatch(/[^A-Za-z0-9]/)
    expect(pw).not.toMatch(/[0O1lI]/)
    expect(generatePassword()).not.toBe(pw)
    expect(generatePassword(12, false)).toMatch(/^[A-Za-z2-9]{12}$/)
    expect(passwordStrength(pw)).toBe('Strong')
  })

  it('rates weak ones', () => {
    expect(passwordStrength('')).toBe('Empty')
    expect(passwordStrength('admin123')).toBe('Weak')
    expect(passwordStrength('1111')).toBe('Weak')
    expect(passwordStrength('Sample2024')).toBe('Fair')
  })
})

describe('login form', () => {
  const ok = { kind: 'camera', name: ' NVR ', username: 'admin', url: '10.0.0.5', secret: 'x', notes: '' }
  it('reads a good form and says what is missing', () => {
    expect(readLoginFields(ok)).toMatchObject({ name: 'NVR' })
    expect(readLoginFields({ ...ok, kind: 'safe' })).toBe('Pick a type.')
    expect(readLoginFields({ ...ok, name: '' })).toBe('Give the login a name.')
    expect(readLoginFields({ ...ok, secret: '' })).toBe('Enter the password or code.')
    expect(readLoginFields({ ...ok, secret: 'x'.repeat(1001) })).toBe('That password or note is too long.')
  })
})

describe('device added, in the office bell', () => {
  it('names the person and the device, for the office only', async () => {
    const { noticeLine } = await import('./notifications')
    const { deviceCode, deviceNameFrom } = await import('./vault')
    const n = { kind: 'vault_device_added', detail: deviceCode(deviceNameFrom('Mozilla/5.0 (Linux; Android 15; Pixel) Mobile')), actor_name: 'Dev Tech', job: null } as never
    expect(deviceCode('Android phone')).toMatch(/^[a-z_]{0,20}$/)
    expect(noticeLine(n, 'office')).toEqual({ text: 'Dev Tech set up Face ID / fingerprint for the vault on a new device: Android phone', href: '/settings?tab=vault' })
    expect(noticeLine(n, 'tech').href).toBeNull()
  })
})
