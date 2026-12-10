import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { DueToday, dueKind, tickStarts } from '@/components/tech/due-today'
import type { MyTaskRow } from '@/lib/tech'

vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }))

const row = (o: Partial<MyTaskRow>): MyTaskRow => ({ id: 't1', title: 'Pull cable', status: 'todo', priority: 'normal', due_date: '2026-12-08',
  requires_photo: false, progress_total: null, jobId: 'j1', jobNumber: 1007, jobPhase: null, when: 'today', ...o })

describe('Due today', () => {
  it('ticks only what Finished needs nothing more for: not blocked, not photo-first, not counted', () => {
    expect(dueKind(row({}))).toBe('tick')
    expect(dueKind(row({ status: 'blocked' }))).toBe('blocked')
    expect(dueKind(row({ requires_photo: true }))).toBe('photo')
    expect(dueKind(row({ progress_total: 12 }))).toBe('count')
    expect(dueKind(row({ status: 'review', progress_total: 12 }))).toBe('tick')   // finished: can be unticked
  })
  it('draws a checked box for a task in review, counts it, and hides the rest of the week', () => {
    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <DueToday rows={[row({ id: 'a', status: 'review' }), row({ id: 'b', title: 'Mount', status: 'blocked' }), row({ id: 'c', title: 'Later', when: 'later' })]} />
      </QueryClientProvider>,
    )
    expect(html).toContain('role="checkbox" aria-checked="true" aria-label="Finished: Pull cable"')
    expect(html).not.toContain('aria-label="Finished: Mount"')
    expect(html).toContain('>Blocked</span>')
    expect(html).not.toContain('Later')
    expect(html).toContain('1 of 2')
  })
  it('is not drawn when nothing is due', () => {
    expect(renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}><DueToday rows={[row({ when: 'later' })]} /></QueryClientProvider>)).toBe('')
  })
})

describe('Due today and special instructions', () => {
  it('ticking a task not yet started passes its instruction popup first; finishing one in progress does not', () => {
    expect(tickStarts(row({ status: 'todo' }))).toBe(true)
    expect(tickStarts(row({ status: 'scheduled' }))).toBe(true)
    expect(tickStarts(row({ status: 'in_progress' }))).toBe(false)
  })
})
