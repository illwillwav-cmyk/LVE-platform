import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { MyTaskCard } from '@/components/tech/my-task-card'
import type { TaskRow } from '@/lib/tasks'

vi.mock('next/navigation', () => ({ usePathname: () => '/my/jobs/j1', useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))

const task = (status: TaskRow['status']) =>
  ({ id: 't1', job_id: 'j1', title: 'Pull cable', status, priority: 'normal', progress_done: 0, progress_total: null, progress_unit: null } as unknown as TaskRow)

const card = (status: TaskRow['status'], more: Partial<React.ComponentProps<typeof MyTaskCard>> = {}) =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MyTaskCard task={task(status)} today="2026-12-05" userId="u1" roadblocks={[]} photos={[]} guides={[]} {...more} />
    </QueryClientProvider>,
  )

describe('MyTaskCard status edge', () => {
  it('is red when blocked and green when done', () => {
    expect(card('blocked')).toMatch(/<li class="[^"]*border-l-status-block/)
    expect(card('done')).toMatch(/<li class="[^"]*border-l-status-done/)
    expect(card('in_progress')).toMatch(/<li class="[^"]*border-l-status-prog/)
  })
})

describe('MyTaskCard Studio look', () => {
  it('leads with the status chip word and shows the pin code', () => {
    const html = card('in_progress', { code: 'T-1' })
    expect(html).toContain('>In progress</span>')
    expect(html).toContain('>T-1</span>')
  })
  it('offers no Finished on a blocked task; Start stays, off', () => {
    const html = card('blocked')
    expect(html).not.toContain('Finished')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Start<\/button>|<button[^>]*disabled=""[^>]*>.*Start<\/button>/)
    expect(card('todo')).toContain('Finished')
  })
  it('names a blocking problem by its pin code and links it into Plans', () => {
    const html = card('blocked', { roadblocks: [{ id: 'r1', reason: 'No power', kind: 'problem' }], problemCodes: new Map([['r1', { code: 'P-1', pinId: 'pin1' }]]) })
    expect(html).toContain('Problem P-1 · No power')
    expect(html).toContain('href="?view=plans&amp;pin=pin1"')
  })
})

describe('MyTaskCard special instruction', () => {
  it('shows the instruction in the amber box, apart from the description', () => {
    const html = card('todo', { task: { ...task('todo'), description: 'Pull cable', special_instruction: 'Demo the OpenEye server' } as TaskRow })
    expect(html).toMatch(/aria-label="Special instruction"[^>]*bg-amber-50/)
    expect(html).toContain('Demo the OpenEye server')
  })
  it('has no box without one', () => expect(card('todo')).not.toContain('aria-label="Special instruction"'))
})
