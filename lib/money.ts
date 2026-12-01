const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export function formatCents(cents: number): string {
  return usd.format(cents / 100)
}

// "12", "-0.5", ".25", "1,000", "1,234.50"; commas only as thousands groups ("1,2,3" is refused). Null if not a number
// or if it has more than maxDecimals decimals.
export function parseNumber(text: string, maxDecimals = Infinity): number | null {
  const t = text.trim()
  if (!/^-?(\d{1,3}(,\d{3})+|\d*)(\.\d+)?$/.test(t) || !/\d/.test(t)) return null
  const plain = t.replace(/,/g, '')
  return (plain.split('.')[1]?.length ?? 0) > maxDecimals ? null : Number(plain)
}

// Accepts "$1,234.50" and formatCents' negative form "-$1.50".
const dropDollar = (text: string) => text.trim().replace(/^(-?)\$/, '$1')

export function parseMoneyToCents(text: string): number | null {
  const n = parseNumber(dropDollar(text), 2)
  return n === null ? null : Math.round(n * 100)
}

// Unit costs carry up to 4 decimals of a cent, shown as dollars: 18.5 → "$0.185".
export function formatUnitCost(cents: number): string {
  const [whole, frac = ''] = (Math.abs(cents) / 100).toFixed(6).replace(/0+$/, '').split('.')
  return `${cents < 0 ? '-' : ''}$${Number(whole).toLocaleString('en-US')}.${frac.padEnd(2, '0')}`
}

export function parseUnitCostToCents(text: string): number | null {
  const n = parseNumber(dropDollar(text), 6)
  return n === null ? null : Number((n * 100).toFixed(4))
}

export function formatBp(bp: number | null): string {
  return bp === null ? '–' : `${(bp / 100).toFixed(2)}%`
}

export function parsePercentToBp(text: string): number | null {
  const n = parseNumber(text.trim().replace(/%$/, ''), 2)
  return n === null ? null : Math.round(n * 100)
}

// Display only: hours are sums of floats, so trim noise to 4 decimals (the stored precision).
export function formatHours(hours: number): string {
  return String(Number(hours.toFixed(4)))
}

// Hours worked or bid, as people read them: at most 1 decimal ("112.3"), never "-0". Stored figures keep 4.
export function formatHoursShort(hours: number): string {
  return String(Math.round(hours * 10) / 10 || 0)
}

// Labor per unit is stored in hours but may be typed in minutes for short tasks: "1.5", "1.5 hrs", "15m", "15 minutes",
// ":15" and "1h 30m". Null for anything else or a negative; kept to 4 decimals, the column's scale ("10m" → 0.1667).
const num = String.raw`(\d+(?:\.\d+)?|\.\d+)`
const hrs = String.raw`\s*(?:h|hr|hrs|hour|hours)`
const mins = String.raw`\s*(?:m|min|mins|minute|minutes)`
const labourForms: [RegExp, (a: number, b: number) => number][] = [
  [new RegExp(`^${num}(?:${hrs})?$`, 'i'), (h) => h],
  [new RegExp(`^(?:${num}${mins}|:(\\d+))$`, 'i'), (m, colon) => (Number.isNaN(m) ? colon : m) / 60],
  [new RegExp(`^${num}${hrs}\\s*${num}${mins}$`, 'i'), (h, m) => h + m / 60],
]
export const labourHint = 'Type 1.5 for hours or 15m for minutes'
export function parseLabourHours(text: string): number | null {
  const t = text.trim()
  for (const [re, toHours] of labourForms) {
    const m = re.exec(t)
    if (m) return roundToScale(toHours(Number(m[1] ?? NaN), Number(m[2] ?? NaN)), 4)
  }
  return null
}

// Under an hour in minutes (0.25 → "15 min"), otherwise in hours ("1.5 h"). Totals stay in hours (formatHours).
// Minutes get the fewest decimals that parse back to the same stored hours (0.0025 → "0.15 min", 0.1667 → "10 min"),
// so opening an editor and pressing Enter never changes the value.
export function formatLabourPerUnit(hours: number): string {
  if (hours === 0) return '0'
  if (!(hours > 0 && hours < 1)) return `${formatHours(hours)} h`
  for (let d = 0; ; d++) {
    const min = roundToScale(hours * 60, d)
    if (d >= 3 || roundToScale(min / 60, 4) === hours) return `${min} min`
  }
}

// Labour difficulty as typed, on the bid or on a line: numeric(4,2), above 0 and at most 5 (the database check). null = refused.
export const difficultyRange = 'Labour difficulty must be a number above 0, up to 5 (1 = normal, 1.25 = 25% more hours)'
export function parseDifficulty(text: string): number | null {
  const v = roundToScale(Number(text), 2)
  return text.trim() !== '' && v > 0 && v <= 5 ? v : null
}

// A line's waste override as typed: a percent from 0 to 100 (the database check, 0 to 10000 bp). null = refused.
export const wasteRange = 'Waste must be a percentage from 0 to 100'
export function parseWasteBp(text: string): number | null {
  const bp = parsePercentToBp(text)
  return bp !== null && bp >= 0 && bp <= 10000 ? bp : null
}

// Rounds a typed number to its database column's scale, half away from zero (toFixed(6) drops float noise like 2.555 → 255.49999…).
export function roundToScale(x: number, scale: number): number {
  const f = 10 ** scale
  return (Math.sign(x) * Math.round(Number((Math.abs(x) * f).toFixed(6)))) / f
}
