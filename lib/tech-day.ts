// The tech's day: map links, phone links and the "On my way" text. Crew-safe: no imports.
// Everything here only builds links that open the phone's own Maps, Phone and Messages apps; LVE sends nothing.

export const COMPANY_NAME = 'Acme Low Voltage'
export const ON_MY_WAY_MINUTES = [15, 30, 45, 60] as const

// iPhone and iPad (an iPad says "Macintosh" but has a touch screen).
export const isIOS = (ua: string, touchPoints = 0): boolean =>
  /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)

export const deviceIsIOS = (): boolean =>
  typeof navigator !== 'undefined' && isIOS(navigator.userAgent, navigator.maxTouchPoints)

// Driving directions to an address: Apple Maps on iOS, Google Maps everywhere else.
export function directionsUrl(address: string, ios: boolean): string {
  const to = encodeURIComponent(address.trim())
  return ios ? `https://maps.apple.com/?daddr=${to}` : `https://www.google.com/maps/dir/?api=1&destination=${to}`
}

// A text with the body filled in. iOS reads "&body=", Android "?body=".
export function smsUrl(phone: string, body: string | undefined, ios: boolean): string {
  return body ? `sms:${phone}${ios ? '&' : '?'}body=${encodeURIComponent(body)}` : `sms:${phone}`
}

export function onMyWayText(techName: string | null | undefined, minutes: number): string {
  const first = techName?.trim().split(/\s+/)[0]
  return `${first || 'Your technician'} from ${COMPANY_NAME} is on the way, about ${minutes} min.`
}

// Site notes that tell a tech how to get in: door and gate codes, keys, alarm, parking.
const ACCESS = /\b(codes?|gate|doors?|locks?|lockbox|keys?|keypad|alarm|pass(word|code)?|pin|combo|combination|parking|park|access|badge|fob|entry|entrance|knox|buzz(er)?|call box)\b/i
export const isAccessNote = (body: string): boolean => ACCESS.test(body)
