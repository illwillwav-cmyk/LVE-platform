// Crew-safe: reads a serial and a MAC out of a scanned barcode or QR code. Pure; imports nothing.

const MAC_RE = /^[0-9a-f]{12}$/i

// 12 hex digits with any of : - . (or none) -> 'AA:BB:CC:DD:EE:FF'; anything else null.
export function normalizeMac(raw: string): string | null {
  const hex = raw.trim().replace(/[:\-.]/g, '')
  if (!MAC_RE.test(hex)) return null
  return hex.toUpperCase().match(/../g)!.join(':')
}

const LABELLED_MAC = /\bMAC(?:\s*[:=]\s*|\s+)((?:[0-9a-f]{2}[:\-.]?){5}[0-9a-f]{2}|[0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4})/i
const LABELLED_SERIAL = /(?:^|[^A-Za-z0-9])(?:SERIAL|SER|S\/N|SN)(?:\s*[:=]\s*|\s+)([A-Za-z0-9\-]+)/i

export function parseScan(raw: string): { serial: string | null; mac: string | null } {
  const code = raw.trim()
  if (/^https?:\/\//i.test(code)) {
    let params: URLSearchParams
    try { params = new URL(code).searchParams } catch { return { serial: null, mac: null } }
    const get = (...keys: string[]) => {
      for (const [k, v] of params) if (keys.includes(k.toLowerCase()) && v.trim()) return v.trim()
      return null
    }
    const mac = get('mac')
    return { serial: get('sn', 'serial'), mac: mac ? normalizeMac(mac) : null }
  }
  const labelledMac = code.match(LABELLED_MAC)
  const labelledSerial = code.match(LABELLED_SERIAL)
  if (labelledMac || labelledSerial) {
    return { serial: labelledSerial ? labelledSerial[1] : null, mac: labelledMac ? normalizeMac(labelledMac[1]) : null }
  }
  const mac = normalizeMac(code)
  // a bare 12-hex code may be either (Axis serials are the MAC): Scan serial and Scan MAC each take their half
  if (mac) return { serial: MAC_RE.test(code) ? code : null, mac }
  const serial = !/\s/.test(code) && code.length >= 4 && code.length <= 40 ? code : null
  return { serial, mac: null }
}
