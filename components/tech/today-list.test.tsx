import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { VisitNotes } from '@/components/tech/today-list'
import type { TodayCard } from '@/lib/today'

vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }))

const card = (o: Partial<TodayCard>): TodayCard => ({ jobId: 'j1', scheduleId: 'v1', jobLabel: 'J-1001', title: 'Lobby cameras', address: '', startsAt: null,
  endsAt: null, allDay: false, phone: null, contact: '', current: false, visitLabel: '', notes: '', ...o })

describe('VisitNotes', () => {
  it('shows the visit label and the dispatch notes, keeping line breaks', () => {
    const html = renderToStaticMarkup(<VisitNotes card={card({ visitLabel: 'Day 2: trim out', notes: 'Gate 4321\nLift on site' })} />)
    expect(html).toContain('From the office')
    expect(html).toContain('Day 2: trim out')
    expect(html).toContain('Gate 4321\nLift on site')
    expect(html).toContain('whitespace-pre-wrap')
  })
  it('draws nothing when the office left neither', () => {
    expect(renderToStaticMarkup(<VisitNotes card={card({})} />)).toBe('')
  })
})
