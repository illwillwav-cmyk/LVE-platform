import { describe, expect, it } from 'vitest'
import { crewNote, iconKind, medianPoint, nwsUserAgent, roundPoint, summariseWeather, weatherMood, windMph } from '@/lib/weather'
// Real NWS answers for Phoenix (33.45,-112.07), fetched 6 Dec 2026 ~11:00 AZ; hourly trimmed to 30 periods.
import forecast from '@/lib/weather-fixtures/forecast.json'
import hourly from '@/lib/weather-fixtures/hourly.json'
import alerts from '@/lib/weather-fixtures/alerts.json'
import points from '@/lib/weather-fixtures/points.json'

const at = new Date('2026-12-06T18:20:00Z')   // 11:20 AZ
// Shaped like an NWS alert feature (Phoenix had none active when the samples were saved).
const alert = (event: string, ends: string | null, expires = '2026-12-07T03:00:00-07:00') =>
  ({ properties: { event, ends, expires, headline: `${event} issued for Phoenix`, severity: 'Severe' } })

describe('summariseWeather', () => {
  it('reads now from the hourly period on the clock, high/low from today, rain as today\'s top chance', () => {
    expect(summariseWeather('Phoenix office', hourly, forecast, alerts, at)).toEqual({
      place: 'Phoenix office',
      tempF: 58,
      condition: 'Sunny',
      icon: 'sun',
      highF: 63,
      lowF: 42,
      rainPct: 0,
      windMph: 5,
      updatedAt: at.toISOString(),
      alerts: [],
    })
  })
  it('falls back to the first hour when the clock is before every period', () => {
    expect(summariseWeather('x', hourly, forecast, alerts, new Date('2026-12-06T08:00:00Z')).tempF).toBe(53)
  })
  it('has no high once today\'s daytime period is gone (evening: first period is Tonight)', () => {
    const evening = { properties: { periods: forecast.properties.periods.slice(1) } }
    const s = summariseWeather('x', hourly, evening, alerts, at)
    expect([s.highF, s.lowF]).toEqual([null, 42])
  })
  it('takes the top rain chance of the hours left today only', () => {
    const wet = structuredClone(hourly)
    wet.properties.periods[3].probabilityOfPrecipitation.value = 40   // 13:00 today
    wet.properties.periods[20].probabilityOfPrecipitation.value = 90  // tomorrow
    expect(summariseWeather('x', wet, forecast, alerts, at).rainPct).toBe(40)
  })
  it('lists warnings before watches/advisories, with the end time, never the message expiry', () => {
    const s = summariseWeather('x', hourly, forecast, { features: [
      alert('Wind Advisory', null),
      alert('Excessive Heat Warning', '2026-12-06T20:00:00-07:00'),
    ] }, at)
    expect(s.alerts).toEqual([
      { event: 'Excessive Heat Warning', ends: '2026-12-06T20:00:00-07:00', headline: 'Excessive Heat Warning issued for Phoenix', warning: true },
      { event: 'Wind Advisory', ends: null, headline: 'Wind Advisory issued for Phoenix', warning: false },
    ])
  })
})

describe('helpers', () => {
  it('wind: the top of a range', () => expect([windMph('0 to 5 mph'), windMph('10 mph'), windMph('')]).toEqual([5, 10, 0]))
  it('icon from the condition words', () => expect([
    iconKind('Sunny', true), iconKind('Clear', false), iconKind('Mostly Cloudy', true), iconKind('Partly Sunny', true),
    iconKind('Chance Showers And Thunderstorms', true), iconKind('Slight Chance Rain Showers', true), iconKind('Blowing Dust', true), iconKind('Breezy', true),
  ]).toEqual(['sun', 'moon', 'cloud', 'partly', 'storm', 'rain', 'haze', 'wind']))
  it('rounds to 2 places and refuses points off the map', () => {
    expect(roundPoint(33.44841, -112.07404)).toEqual({ lat: 33.45, lon: -112.07 })
    expect([roundPoint(91, 0), roundPoint(0, -181), roundPoint(Number.NaN, 0)]).toEqual([null, null, null])
  })
  it('median of check-in fixes, so one bad fix does not drag the pin', () => {
    expect(medianPoint([{ lat: 33.5, lng: -112 }, { lat: 33.6, lng: -112.1 }, { lat: 40, lng: -100 }])).toEqual({ lat: 33.6, lon: -112 })
    expect(medianPoint([])).toBeNull()
  })
  it('User-Agent names the app and the env contact, never a hardcoded address', () => {
    expect(nwsUserAgent('ops@example.com')).toBe('LVE field app (ops@example.com)')
    expect(nwsUserAgent(undefined)).toBe('LVE field app')
  })
  it('the saved points answer carries the URLs the route follows', () => {
    expect(points.properties.forecastHourly).toMatch(/\/forecast\/hourly$/)
  })
})

describe('crewNote and weatherMood (Studio weather card)', () => {
  const base = { icon: 'sun' as const, tempF: 80, highF: 85, lowF: 60, rainPct: 0, windMph: 5, alerts: [] as { event: string; ends: string | null; headline: string; warning: boolean }[] }
  it('says nothing on an ordinary day', () => { expect(crewNote(base)).toBeNull() })
  it('leads with the most severe alert and its end time', () => {
    const n = crewNote({ ...base, alerts: [{ event: 'Wind Advisory', ends: null, headline: '', warning: false }, { event: 'Excessive Heat Warning', ends: '2026-12-06T20:00:00-07:00', headline: '', warning: true }] }, () => ' until 8:00 pm')
    expect(n).toEqual({ lead: 'Excessive Heat Warning until 8:00 pm.', advice: expect.stringMatching(/Water on the truck/), alert: true })
  })
  it('warns about extreme heat, rain, wind, hot days and cold starts from the forecast', () => {
    expect(crewNote({ ...base, highF: 112 })?.lead).toBe('Extreme heat: high of 112°.')
    expect(crewNote({ ...base, rainPct: 60 })?.lead).toBe('Rain likely (60%).')
    expect(crewNote({ ...base, windMph: 30 })?.lead).toBe('Gusty: wind 30 mph.')
    expect(crewNote({ ...base, highF: 98 })?.lead).toBe('Hot day: high of 98°.')
    expect(crewNote({ ...base, lowF: 35 })?.lead).toBe('Cold start: low of 35°.')
    expect(crewNote({ ...base, icon: 'storm' })?.lead).toBe('Storms possible today.')
  })
  it('picks a warm, cool or night card', () => {
    expect(weatherMood({ icon: 'sun', tempF: 90 })).toBe('warm')
    expect(weatherMood({ icon: 'rain', tempF: 60 })).toBe('cool')
    expect(weatherMood({ icon: 'moon', tempF: 60 })).toBe('night')
  })
})
