// Arizona's clock. The office and crews work in Phoenix, which is UTC-7 all year (no daylight saving), so every
// "today", day key (YYYY-MM-DD) and wall time in LVE is Phoenix's, whatever zone the phone, PC or server is set to.
// Crew-safe: no imports.
export const PHOENIX = 'America/Phoenix'
const OFFSET_MS = 7 * 3_600_000
const pad = (n: number) => String(n).padStart(2, '0')
// The moment shifted so its UTC fields read as Phoenix wall time.
const wall = (d: Date) => new Date(d.getTime() - OFFSET_MS)

export const phoenixDay = (d: Date): string => wall(d).toISOString().slice(0, 10)
export const phoenixToday = (): string => phoenixDay(new Date())

// HH:MM on Phoenix's clock, for <input type="time">.
export function phoenixHhmm(d: Date): string {
  const w = wall(d)
  return `${pad(w.getUTCHours())}:${pad(w.getUTCMinutes())}`
}

// The moment it is hh:mm in Phoenix on that day.
export function phoenixTime(day: string, hh = 0, mm = 0): Date {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d, hh, mm) + OFFSET_MS)
}
export const azMidnight = (day: string): Date => phoenixTime(day)

export function addCalendarDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

// <input type="datetime-local"> value (YYYY-MM-DDTHH:MM) on Phoenix's clock, and back. A value that already names
// its zone (an ISO moment such as check-out's sentAt) is read as it is.
export const phoenixInput = (d: Date): string => `${phoenixDay(d)}T${phoenixHhmm(d)}`
export function fromPhoenixInput(v: string): Date {
  if (/(z|[+-]\d\d:\d\d)$/i.test(v)) return new Date(v)
  return new Date(`${v.length === 16 ? `${v}:00` : v}-07:00`)
}

// Times shown to people, on Phoenix's clock: "8:30 am".
const clockFmt = new Intl.DateTimeFormat('en-US', { timeZone: PHOENIX, hour: 'numeric', minute: '2-digit' })
export const phoenixClockText = (d: Date): string => clockFmt.format(d).toLowerCase().replace(/\s/g, ' ')
