// Crew-safe: no money import. Turns National Weather Service answers into the field weather strip's small report.
// Pure: the route (app/api/weather/route.ts) fetches, this summarises, components/field/weather-strip.tsx draws.
import { phoenixDay } from '@/lib/az-clock'

export type IconKind = 'sun' | 'moon' | 'partly' | 'cloud' | 'rain' | 'storm' | 'snow' | 'haze' | 'wind'

export interface WeatherAlert { event: string; ends: string | null; headline: string; warning: boolean }

export interface Weather {
  place: string
  tempF: number
  condition: string
  icon: IconKind
  highF: number | null
  lowF: number | null
  rainPct: number
  windMph: number
  updatedAt: string
  alerts: WeatherAlert[]
}

export const weatherKey = ['weather'] as const
export const PHOENIX_OFFICE = { lat: 33.4484, lon: -112.074 }

// Just the fields read from NWS JSON (api.weather.gov, GeoJSON).
interface Period {
  startTime: string
  endTime: string
  isDaytime: boolean
  temperature: number
  shortForecast: string
  windSpeed: string
  probabilityOfPrecipitation: { value: number | null }
}
interface Periods { properties: { periods: Period[] } }
interface Alerts { features: { properties: { event: string; ends: string | null; headline: string | null } }[] }

export function summariseWeather(place: string, hourly: Periods, forecast: Periods, alerts: Alerts, now: Date): Weather {
  const hours = hourly.properties.periods
  const t = now.getTime()
  const current = hours.find((p) => Date.parse(p.startTime) <= t && t < Date.parse(p.endTime)) ?? hours[0]
  const today = phoenixDay(now)
  // NWS times carry Arizona's -07:00 offset, so the first 10 characters are the Arizona date.
  const leftToday = hours.filter((p) => Date.parse(p.endTime) > t && p.startTime.slice(0, 10) === today)
  const days = forecast.properties.periods
  const day = days[0]?.isDaytime && days[0].startTime.slice(0, 10) === today ? days[0] : null
  return {
    place,
    tempF: current.temperature,
    condition: current.shortForecast,
    icon: iconKind(current.shortForecast, current.isDaytime),
    highF: day?.temperature ?? null,
    lowF: days.find((p) => !p.isDaytime)?.temperature ?? null,
    rainPct: Math.max(0, ...(leftToday.length ? leftToday : [current]).map((p) => p.probabilityOfPrecipitation.value ?? 0)),
    windMph: windMph(current.windSpeed),
    updatedAt: now.toISOString(),
    alerts: alerts.features
      .map(({ properties: a }) => ({ event: a.event, ends: a.ends ?? null, headline: a.headline ?? a.event, warning: /warning/i.test(a.event) }))
      .sort((a, b) => Number(b.warning) - Number(a.warning)),
  }
}

// "0 to 5 mph" -> 5: the top of the range is what a lift or ladder cares about.
export const windMph = (s: string): number => Math.max(0, ...(s.match(/\d+/g) ?? []).map(Number))

export function iconKind(words: string, daytime: boolean): IconKind {
  if (/thunder/i.test(words)) return 'storm'
  if (/snow|sleet|ice|freezing/i.test(words)) return 'snow'
  if (/rain|shower|drizzle/i.test(words)) return 'rain'
  if (/fog|haze|smoke|dust|sand/i.test(words)) return 'haze'
  if (/wind|breezy|blustery/i.test(words)) return 'wind'
  if (/partly|mostly sunny|mostly clear/i.test(words)) return 'partly'
  if (/cloud|overcast/i.test(words)) return 'cloud'
  return daytime ? 'sun' : 'moon'
}

export function roundPoint(lat: number, lon: number): { lat: number; lon: number } | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null
  return { lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100 }
}

// A site's point from its check-in GPS fixes: the median, as the Sites map's pins (site_summaries()) start from.
export function medianPoint(fixes: { lat: number; lng: number }[]): { lat: number; lon: number } | null {
  if (!fixes.length) return null
  const mid = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b)
    const i = s.length >> 1
    return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2
  }
  return { lat: mid(fixes.map((f) => f.lat)), lon: mid(fixes.map((f) => f.lng)) }
}

// NWS asks for a User-Agent with a contact; it comes from the deploy's env, never a hardcoded address.
export const nwsUserAgent = (contact: string | undefined): string => (contact ? `LVE field app (${contact})` : 'LVE field app')

// The card's colour, as in the Studio mockup: warm amber for sun and heat, cool blue for wet or grey days, slate at night.
export type WeatherMood = 'warm' | 'cool' | 'night'
export function weatherMood(w: Pick<Weather, 'icon' | 'tempF'>): WeatherMood {
  if (w.icon === 'moon') return 'night'
  if (w.icon === 'rain' || w.icon === 'storm' || w.icon === 'snow' || w.icon === 'cloud') return 'cool'
  return 'warm'
}

// The mockup's "weather is a real job note": one bold line and what to do about it, from alerts first, then the forecast.
export interface CrewNote { lead: string; advice: string; alert: boolean }
const HEAT = /heat/i, WIND = /wind|dust/i, STORM = /thunder|storm|flood/i
export function crewNote(w: Pick<Weather, 'icon' | 'highF' | 'lowF' | 'rainPct' | 'windMph' | 'alerts'>, untilText: (iso: string) => string = () => ''): CrewNote | null {
  const top = [...w.alerts].sort((a, b) => Number(b.warning) - Number(a.warning))[0]
  if (top) {
    const lead = `${top.event}${top.ends ? untilText(top.ends) : ''}.`
    const advice = HEAT.test(top.event) ? 'Water on the truck, shade break every hour, and check on each other.'
      : WIND.test(top.event) ? 'Secure ladders and boxes, and keep lifts down in strong gusts.'
      : STORM.test(top.event) ? 'Stop roof and lift work when lightning is near; keep gear dry.'
      : 'Read the full alert before heading out.'
    return { lead, advice, alert: true }
  }
  if (w.highF !== null && w.highF >= 105) return { lead: `Extreme heat: high of ${w.highF}°.`, advice: 'Water on the truck, shade break every hour, and do attic and roof work early.', alert: false }
  if (w.icon === 'storm') return { lead: 'Storms possible today.', advice: 'Stop roof and lift work when lightning is near; keep gear dry.', alert: false }
  if (w.rainPct >= 50) return { lead: `Rain likely (${w.rainPct}%).`, advice: 'Cover open boxes and keep cable and devices dry.', alert: false }
  if (w.windMph >= 25) return { lead: `Gusty: wind ${w.windMph} mph.`, advice: 'Secure ladders and keep lifts down in strong gusts.', alert: false }
  if (w.highF !== null && w.highF >= 95) return { lead: `Hot day: high of ${w.highF}°.`, advice: 'Water on the truck and shade breaks.', alert: false }
  if (w.lowF !== null && w.lowF <= 40) return { lead: `Cold start: low of ${w.lowF}°.`, advice: 'Batteries and adhesives slow down in the cold.', alert: false }
  return null
}
