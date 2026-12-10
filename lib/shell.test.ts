import { describe, expect, it } from 'vitest'
import {
  barItems, crumbFor, filterCommands, filterNav, goHref, isActive, isTypingTarget, navFor, navGroups, openJobId, paletteCommands, parsePins, shortcutLabel, togglePin,
} from '@/lib/shell'

const items = navGroups.flatMap((g) => g.items)
const item = (label: string) => items.find((i) => i.label === label)!

describe('isActive', () => {
  it('Home only on exactly /', () => {
    expect(isActive('/', item('Home'))).toBe(true)
    expect(isActive('/jobs', item('Home'))).toBe(false)
  })
  it('matches a prefix and its children, not a longer word', () => {
    expect(isActive('/estimates/abc', item('Estimates'))).toBe(true)
    expect(isActive('/estimatesx', item('Estimates'))).toBe(false)
  })
  it('Jobs stays lit on Job walks (reached from the Jobs page)', () => {
    expect(isActive('/walks', item('Jobs'))).toBe(true)
    expect(isActive('/walks/abc', item('Jobs'))).toBe(true)
    expect(items.some((i) => i.href === '/walks')).toBe(false)
  })
  it('Tasks is active on /tasks though its href has a query', () => {
    expect(item('Tasks').href).toBe('/tasks?assignee=me')
    expect(isActive('/tasks', item('Tasks'))).toBe(true)
  })
})

describe('crumbFor', () => {
  it('names the group and page', () => {
    expect(crumbFor('/')).toEqual({ page: 'Home' })
    expect(crumbFor('/estimates/123')).toEqual({ section: 'Sales', page: 'Estimates' })
    expect(crumbFor('/library/items')).toEqual({ section: 'Catalog', page: 'Items' })
    expect(crumbFor('/purchasing')).toEqual({ section: 'Money & supplies', page: 'Purchasing' })
    expect(crumbFor('/service')).toEqual({ section: 'Jobs', page: 'Service calls' })
    expect(crumbFor('/unknown')).toEqual({ page: 'LVE' })
  })
  it('Job walks sits under Jobs though it is off the nav', () => {
    expect(crumbFor('/walks')).toEqual({ section: 'Jobs', page: 'Job walks' })
    expect(crumbFor('/walks/abc')).toEqual({ section: 'Jobs', page: 'Job walks' })
  })
  it('a page named like its group shows once (not Jobs › Jobs)', () => {
    expect(crumbFor('/jobs')).toEqual({ page: 'Jobs' })
  })
})

describe('paletteCommands / filterCommands', () => {
  const cmds = paletteCommands()
  it('one per nav item plus Job walks (off the nav, still searchable), unique ids', () => {
    expect(cmds).toHaveLength(items.length + 1)
    expect(cmds.filter((c) => !items.some((i) => i.href === c.href)).map((c) => c.label)).toEqual(['Job walks'])
    expect(paletteCommands(new Set()).map((c) => c.label)).toContain('Job walks')
    expect(new Set(cmds.map((c) => c.id)).size).toBe(cmds.length)
  })
  it('filters case-insensitively; blank is all', () => {
    expect(filterCommands(cmds, 'est').map((c) => c.label)).toEqual(['Estimates'])
    expect(filterCommands(cmds, 'FIELD').map((c) => c.label)).toEqual(expect.arrayContaining(['From the field', 'Field guide']))
    expect(filterCommands(cmds, '')).toHaveLength(cmds.length)
    expect(filterCommands(cmds, '  ')).toHaveLength(cmds.length)
  })
})

describe('shortcutLabel', () => {
  it('⌘K on Apple, Ctrl K elsewhere', () => {
    expect(shortcutLabel('MacIntel')).toBe('⌘K')
    expect(shortcutLabel('iPhone')).toBe('⌘K')
    expect(shortcutLabel('Win32')).toBe('Ctrl K')
    expect(shortcutLabel('Linux x86_64')).toBe('Ctrl K')
  })
})

describe('isTypingTarget', () => {
  it('inputs, textareas, selects and contenteditable are typing targets', () => {
    expect(isTypingTarget({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(true)
    expect(isTypingTarget({ tagName: 'TEXTAREA' } as unknown as EventTarget)).toBe(true)
    expect(isTypingTarget({ tagName: 'SELECT' } as unknown as EventTarget)).toBe(true)
    expect(isTypingTarget({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget)).toBe(true)
    expect(isTypingTarget({ tagName: 'BUTTON' } as unknown as EventTarget)).toBe(false)
    expect(isTypingTarget(null)).toBe(false)
    expect(isTypingTarget({ tagName: 'DIV', closest: (sel: string) => (sel.includes('grid') ? {} : null) } as unknown as EventTarget)).toBe(true)
  })
})

describe('navGroups (the approved order)', () => {
  it('every page in its group, in order; Vault and Settings last', () => {
    expect(navGroups.map((g) => [g.label ?? g.id, g.items.map((i) => i.label)])).toEqual([
      ['top', ['Home']],
      ['Sales', ['Requests', 'Estimates', 'Customers', 'Sites']],
      ['Jobs', ['Jobs', 'Schedule', 'Service calls', 'Tasks', 'Meeting reports', 'From the field']],
      ['Money & supplies', ['Purchasing', 'Inventory', 'Time', 'Job costs']],
      ['Catalog', ['Items', 'Assemblies', 'Field guide']],
      ['bottom', ['Vault', 'Settings']],
    ])
    expect(item('Service calls').href).toBe('/service')
    expect(item('From the field').badgeKey).toBe('field')
  })
  it('G keys on Home, Jobs, Schedule, Estimates only', () => {
    expect(items.filter((i) => i.goKey).map((i) => [i.label, i.goKey])).toEqual([['Home', 'H'], ['Estimates', 'E'], ['Jobs', 'J'], ['Schedule', 'S']])
  })
})

describe('barItems (phone bottom bar)', () => {
  it('Home, Jobs, Schedule, Estimates in that order', () => {
    expect(barItems().map((i) => i.label)).toEqual(['Home', 'Jobs', 'Schedule', 'Estimates'])
  })
  it('follows the permission gates', () => {
    expect(barItems(navFor(new Set())).map((i) => i.label)).toEqual(['Home', 'Jobs', 'Schedule'])
  })
})

describe('filterNav (Menu sheet search)', () => {
  const labels = (t: string) => filterNav(navGroups, t).map((g) => [g.id, g.items.map((i) => i.label)])
  it('blank keeps every group', () => expect(filterNav(navGroups, ' ')).toEqual(navGroups))
  it('matches word starts, case-insensitive, and drops empty groups', () => {
    expect(labels('ser')).toEqual([['jobs', ['Service calls']]])
    expect(labels('CALLS')).toEqual([['jobs', ['Service calls']]])
    expect(labels('field')).toEqual([['jobs', ['From the field']], ['catalog', ['Field guide']]])
    expect(labels('zzz')).toEqual([])
  })
})

describe('goHref', () => {
  it('maps G-chord letters, either case; unknown is undefined', () => {
    expect(goHref('j')).toBe('/jobs')
    expect(goHref('H')).toBe('/')
    expect(goHref('e')).toBe('/estimates')
    expect(goHref('x')).toBeUndefined()
  })
  it('never opens a page the person cannot see (G E without the money permissions)', () => {
    expect(goHref('e', navFor(new Set()))).toBeUndefined()
    expect(goHref('j', navFor(new Set()))).toBe('/jobs')
  })
})

describe('openJobId', () => {
  it('finds the job id on a job page only', () => {
    expect(openJobId('/jobs/abc-123')).toBe('abc-123')
    expect(openJobId('/jobs/abc-123/anything')).toBe('abc-123')
    expect(openJobId('/jobs')).toBeNull()
    expect(openJobId('/jobs/')).toBeNull()
    expect(openJobId('/jobber-jobs/x')).toBeNull()
    expect(openJobId('/')).toBeNull()
  })
})

describe('pins', () => {
  it('parses stored pins and drops junk', () => {
    expect(parsePins(null)).toEqual([])
    expect(parsePins('not json')).toEqual([])
    expect(parsePins('{"id":"a"}')).toEqual([])
    expect(parsePins('[{"id":"a","label":"J-1"},{"id":2},null]')).toEqual([{ id: 'a', label: 'J-1' }])
  })
  it('toggles a pin on and off', () => {
    const a = { id: 'a', label: 'J-1' }
    const b = { id: 'b', label: 'J-2' }
    expect(togglePin([], a)).toEqual([a])
    expect(togglePin([a], b)).toEqual([a, b])
    expect(togglePin([a, b], a)).toEqual([b])
  })
})

describe('navFor (permissions)', () => {
  const all = new Set(['money.costs', 'money.labor', 'money.sell', 'purchasing.requests', 'purchasing.po'] as const)
  const hrefs = (p: ReadonlySet<import('@/lib/permissions').Permission>) => navFor(p).flatMap((g) => g.items.map((i) => i.href))
  it('shows every page with the default office set', () => expect(hrefs(all)).toEqual(navGroups.flatMap((g) => g.items.map((i) => i.href))))
  it('hides Estimates and Job costs from a costs-and-purchasing role', () => {
    const h = hrefs(new Set(['money.costs', 'purchasing.requests', 'purchasing.po']))
    expect(h).not.toContain('/estimates')
    expect(h).not.toContain('/costs')
    expect(h).toContain('/purchasing')
    expect(h).toContain('/settings')
  })
  it('hides Purchasing without requests or POs', () => expect(hrefs(new Set(['money.costs', 'money.labor', 'money.sell']))).not.toContain('/purchasing'))
  it('the palette follows the nav', () => expect(paletteCommands(new Set()).map((c) => c.href)).not.toContain('/estimates'))
})
