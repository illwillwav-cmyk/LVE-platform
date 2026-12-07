import { describe, expect, it } from 'vitest'
import { hhmm, saveFieldRules, workday } from '@/lib/field-rules'

describe('field rules', () => {
  it('the work day is today\'s 8 to 4 until the row loads', () => expect(workday(undefined)).toEqual({ starts: '08:00', ends: '16:00' }))
  it('reads the row\'s times as time-input values', () => {
    expect(workday({ workday_starts: '07:00:00', workday_ends: '15:30:00' })).toEqual({ starts: '07:00', ends: '15:30' })
    expect(hhmm('junk', '08:00')).toBe('08:00')
  })
  it('a save that changes no row (no permission) says so', async () => {
    const db = { from: () => ({ update: () => ({ eq: () => ({ select: async () => ({ data: [], error: null }) }) }) }) }
    await expect(saveFieldRules(db as never, { overtime_after_hours: 45 })).rejects.toThrow('Only people who can change settings')
  })
})
