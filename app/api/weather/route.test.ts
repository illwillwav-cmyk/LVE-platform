import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import forecast from '@/lib/weather-fixtures/forecast.json'
import hourly from '@/lib/weather-fixtures/hourly.json'
import alerts from '@/lib/weather-fixtures/alerts.json'
import points from '@/lib/weather-fixtures/points.json'

const state = vi.hoisted(() => ({ user: true }))
// No site found (the query throws), so every request falls back to the Phoenix office point.
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user ? { id: 'u1' } : null } }) },
    from: () => { throw new Error('no db in this test') },
  }),
}))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({}) }))

let calls: string[] = []
let down = false
let pointsAnswer: unknown = points
const fetchStub = vi.fn(async (url: string) => {
  calls.push(url)
  if (down) throw new Error('NWS down')
  const body = url.includes('/points/') ? pointsAnswer : url.includes('/alerts/') ? alerts : url.endsWith('/hourly') ? hourly : forecast
  return Response.json(body)
})

let GET: typeof import('./route').GET
beforeEach(async () => {
  vi.resetModules()   // a fresh in-memory cache per test
  GET = (await import('./route')).GET
  vi.stubGlobal('fetch', fetchStub)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-06T18:20:00Z'))
  Object.assign(state, { user: true })
  calls = []
  down = false
  pointsAnswer = points
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('GET /api/weather', () => {
  it('401 with no signed-in person, and NWS is never asked', async () => {
    state.user = false
    expect((await GET()).status).toBe(401)
    expect(calls).toEqual([])
  })

  it('asks NWS once per point per 30 min, only with rounded coordinates and real alerts', async () => {
    const [a, b] = await Promise.all([GET(), GET()])   // arriving together share one refresh
    await GET()
    expect([a.status, b.status]).toEqual([200, 200])
    expect((await a.json()).place).toBe('Phoenix office')
    expect(calls).toHaveLength(4)
    expect(calls[0]).toBe('https://api.weather.gov/points/33.45,-112.07')
    expect(calls.find((u) => u.includes('/alerts/'))).toContain('status=actual&message_type=alert,update')
    vi.setSystemTime(new Date('2026-12-06T18:51:00Z'))
    await GET()
    expect(calls).toHaveLength(8)
  })

  it('refuses to follow a points answer that names a non-NWS URL', async () => {
    pointsAnswer = { properties: { ...points.properties, forecastHourly: 'https://evil.example/hourly' } }
    expect((await GET()).status).toBe(502)
    expect(calls.some((u) => u.startsWith('https://evil.example'))).toBe(false)
  })

  it('keeps the last reading when NWS fails, then waits 5 min before asking again', async () => {
    await GET()
    vi.setSystemTime(new Date('2026-12-06T18:51:00Z'))
    down = true
    const stale = await GET()
    expect(stale.status).toBe(200)
    expect((await stale.json()).updatedAt).toBe('2026-12-06T18:20:00.000Z')
    const asked = calls.length
    vi.setSystemTime(new Date('2026-12-06T18:55:00Z'))
    expect((await GET()).status).toBe(200)
    expect(calls).toHaveLength(asked)
    vi.setSystemTime(new Date('2026-12-06T18:57:00Z'))
    await GET()
    expect(calls).toHaveLength(asked + 1)
  })

  it('with no reading yet, a failure is remembered for 5 min', async () => {
    down = true
    expect((await GET()).status).toBe(502)
    expect((await GET()).status).toBe(502)
    expect(calls).toHaveLength(1)
  })
})
