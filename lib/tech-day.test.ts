import { describe, expect, it } from 'vitest'
import { directionsUrl, isAccessNote, isIOS, onMyWayText, smsUrl } from '@/lib/tech-day'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Safari/605.1.15'

describe('isIOS', () => {
  it('knows an iPhone, an iPad that says Macintosh, and not Android or a Mac', () => {
    expect(isIOS(IPHONE)).toBe(true)
    expect(isIOS(MAC, 5)).toBe(true)
    expect(isIOS(MAC, 0)).toBe(false)
    expect(isIOS(ANDROID, 5)).toBe(false)
  })
})

describe('directionsUrl', () => {
  it('opens Apple Maps on iOS and Google Maps otherwise, by address', () => {
    expect(directionsUrl(' 1 Main St, Phoenix, AZ ', true)).toBe('https://maps.apple.com/?daddr=1%20Main%20St%2C%20Phoenix%2C%20AZ')
    expect(directionsUrl('1 Main St #4 & Co', false)).toBe('https://www.google.com/maps/dir/?api=1&destination=1%20Main%20St%20%234%20%26%20Co')
  })
})

describe('smsUrl and onMyWayText', () => {
  it('writes the On my way text with the first name, the company and the minutes', () => {
    expect(onMyWayText('Dev Tech', 30)).toBe('Dev from Acme Low Voltage is on the way, about 30 min.')
    expect(onMyWayText('', 15)).toBe('Your technician from Acme Low Voltage is on the way, about 15 min.')
  })
  it('fills the body the way each phone reads it', () => {
    expect(smsUrl('6025550101', 'On the way & soon', true)).toBe('sms:6025550101&body=On%20the%20way%20%26%20soon')
    expect(smsUrl('6025550101', 'Hi', false)).toBe('sms:6025550101?body=Hi')
    expect(smsUrl('6025550101', undefined, false)).toBe('sms:6025550101')
  })
})

describe('isAccessNote', () => {
  it('picks notes about getting in, not other notes', () => {
    expect(isAccessNote('Gate code 0000, made-up')).toBe(true)
    expect(isAccessNote('Park in back, use the side door')).toBe(true)
    expect(isAccessNote('Lockbox on the meter')).toBe(true)
    expect(isAccessNote('Customer prefers Hanwha cameras')).toBe(false)
    expect(isAccessNote('Decoded the panel wiring')).toBe(false)
  })
})
