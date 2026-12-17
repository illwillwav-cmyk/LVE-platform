import { describe, expect, it } from 'vitest'
import { jobIdFrom, keepParams, moreLinks, phoneTabs, quickActions } from './phone-nav'

const active = (tabs: ReturnType<typeof phoneTabs>) => tabs.filter((t) => t.active).map((t) => t.id)

describe('jobIdFrom', () => {
  it('reads the job id from a job page only', () => {
    expect(jobIdFrom('tech', '/my/jobs/j1')).toBe('j1')
    expect(jobIdFrom('field', '/field/jobs/j1')).toBe('j1')
    expect(jobIdFrom('tech', '/my/schedule')).toBeNull()
    expect(jobIdFrom('field', '/field/jobs')).toBeNull()
  })
})

describe('phoneTabs', () => {
  it('has the four tabs; Inbox is not a link', () => {
    for (const app of ['field', 'tech'] as const) {
      const tabs = phoneTabs(app, app === 'field' ? '/field' : '/my', null, '')
      expect(tabs.map((t) => t.label)).toEqual(['Today', 'Jobs', 'Plans', 'Inbox'])
      expect(tabs[3].href).toBeUndefined()
    }
  })
  it('points Jobs and Plans at the right place', () => {
    const href = (app: 'field' | 'tech', p: string, id: string) => phoneTabs(app, p, null, '').find((t) => t.id === id)?.href
    expect(href('field', '/field', 'jobs')).toBe('/field/jobs')
    expect(href('tech', '/my', 'jobs')).toBe('/my/schedule')
    expect(href('field', '/field', 'plans')).toBe('/field/jobs')
    expect(href('tech', '/my', 'plans')).toBe('/my/schedule')
    expect(href('tech', '/my/jobs/j1', 'plans')).toBe('/my/jobs/j1?view=plans')
    expect(href('field', '/field/jobs/j1', 'plans')).toBe('/field/jobs/j1#plans')
  })
  it('marks exactly one tab active', () => {
    expect(active(phoneTabs('tech', '/my', null, ''))).toEqual(['today'])
    expect(active(phoneTabs('tech', '/my/jobs/j1', 'tasks', ''))).toEqual(['today'])
    expect(active(phoneTabs('tech', '/my/jobs/j1', null, ''))).toEqual(['today'])
    expect(active(phoneTabs('field', '/field', null, ''))).toEqual(['today'])
    expect(active(phoneTabs('field', '/field', null, '#review'))).toEqual(['today'])
    expect(active(phoneTabs('tech', '/my/schedule', null, ''))).toEqual(['jobs'])
    expect(active(phoneTabs('field', '/field/jobs', null, ''))).toEqual(['jobs'])
    expect(active(phoneTabs('field', '/field/jobs/j1', null, ''))).toEqual(['jobs'])
    expect(active(phoneTabs('tech', '/my/jobs/j1', 'plans', ''))).toEqual(['plans'])
    expect(active(phoneTabs('field', '/field/jobs/j1', null, '#plans'))).toEqual(['plans'])
  })
  it('marks nothing on pages that live in More', () => {
    expect(active(phoneTabs('field', '/field/tasks', null, ''))).toEqual([])
    expect(active(phoneTabs('tech', '/my/inventory', null, ''))).toEqual([])
  })
})

describe('quickActions', () => {
  it('hides the + when read only', () => {
    expect(quickActions('tech', '/my/jobs/j1', true)).toBeNull()
    expect(quickActions('field', '/field/jobs/j1', true)).toBeNull()
  })
  it('offers the job actions on a job page', () => {
    const t = quickActions('tech', '/my/jobs/j1', false)!
    expect(t.map((a) => a.id)).toEqual(['problem', 'material', 'pin'])
    expect(t.map((a) => a.href)).toEqual(['/my/jobs/j1?sheet=problem', '/my/jobs/j1?sheet=material', '/my/jobs/j1?view=plans'])
    const f = quickActions('field', '/field/jobs/j1', false)!
    expect(f).toEqual([{ id: 'pin', label: 'Drop a pin, photo or problem', href: '/field/jobs/j1#plans' }])
  })
  it('is empty off a job', () => {
    expect(quickActions('tech', '/my', false)).toEqual([])
    expect(quickActions('tech', '/my', false, null)).toEqual([])
    expect(quickActions('field', '/field/tasks', false)).toEqual([])
  })
  it('on the tech\'s Today, targets the job they are checked in at; never elsewhere or read only', () => {
    expect(quickActions('tech', '/my', false, 'j9')!.map((a) => a.href)).toEqual(['/my/jobs/j9?sheet=problem', '/my/jobs/j9?sheet=material', '/my/jobs/j9?view=plans'])
    expect(quickActions('tech', '/my/schedule', false, 'j9')).toEqual([])
    expect(quickActions('field', '/field', false, 'j9')).toEqual([])
    expect(quickActions('tech', '/my', true, 'j9')).toBeNull()
  })
})

describe('keepParams', () => {
  it('keeps the open segment and swaps the sheet on the same page only', () => {
    expect(keepParams('/my/jobs/j1?sheet=problem', '/my/jobs/j1', 'view=plans')).toBe('/my/jobs/j1?view=plans&sheet=problem')
    expect(keepParams('/my/jobs/j1?view=plans', '/my/jobs/j1', 'view=tasks&sheet=material')).toBe('/my/jobs/j1?view=plans')
    expect(keepParams('/my/jobs/j1?sheet=problem', '/my', 'view=plans')).toBe('/my/jobs/j1?sheet=problem')
    expect(keepParams('/field/jobs/j1#plans', '/field/jobs/j1', 'x=1')).toBe('/field/jobs/j1#plans')
  })
})

describe('moreLinks', () => {
  it('field keeps the drawer links plus the tabs that left the bar', () => {
    expect(moreLinks('field')).toEqual([
      { href: '/field/meetings', label: 'Meetings' },
      { href: '/field/tasks', label: 'Tasks' },
      { href: '/field/roadblocks', label: 'Problems', badge: 'problems' },
      { href: '/field#review', label: 'Review', badge: 'review' },
      { href: '/field/schedule', label: 'Schedule' },
      { href: '/field/walks', label: 'Job walks' },
      { href: '/field/inventory', label: 'Inventory' },
      { href: '/guides', label: 'Field guide' },
      { href: '/field/settings', label: 'Company standards' },
    ])
  })
  it('tech is Schedule, Stock and Guide', () => {
    expect(moreLinks('tech').map((l) => [l.label, l.href])).toEqual([['Schedule', '/my/schedule'], ['Stock', '/my/inventory'], ['Guide', '/guides']])
  })
  it('never links into the office app', () => {
    for (const l of [...moreLinks('field'), ...moreLinks('tech')]) {
      expect(l.href).not.toBe('/')
      expect(l.href).not.toMatch(/^\/(jobs|estimates)(\/|$)/)
    }
  })
})
