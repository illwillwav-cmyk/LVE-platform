import { describe, expect, it } from 'vitest'
import {
  crumbFor, filterCommands, goHref, isActive, isTypingTarget, navFor, navGroups, openJobId, paletteCommands, parsePins, shortcutLabel, splitNav, togglePin,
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
  it('Tasks is active on /tasks though its href has a query', () => {
    expect(item('Tasks').href).toBe('/tasks?assignee=me')
    expect(isActive('/tasks', item('Tasks'))).toBe(true)
  })
})

describe('crumbFor', () => {
  it('names the group and page', () => {
    expect(crumbFor('/')).toEqual({ page: 'Home' })
    expect(crumbFor('/estimates/123')).toEqual({ section: 'Sell', page: 'Estimates' })
    expect(crumbFor('/library/items')).toEqual({ section: 'Library', page: 'Items' })
    expect(crumbFor('/unknown')).toEqual({ page: 'LVE' })
  })
})

describe('paletteCommands / filterCommands', () => {
  const cmds = paletteCommands()
  it('one per nav item, unique ids', () => {
    expect(cmds).toHaveLength(items.length)
    expect(cmds.every((c) => items.some((i) => i.href === c.href))).toBe(true)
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

// The office layout is office-only (others are redirected), so there is one role and one split.
describe('splitNav', () => {
  const { main, more } = splitNav()
  it('main is the mockup short list, in order, with G keys', () => {
    expect(main.map((i) => i.label)).toEqual(['Home', 'Jobs', 'Schedule', 'Estimates', 'From the field'])
    expect(main.map((i) => i.goKey)).toEqual(['H', 'J', 'S', 'E', undefined])
  })
  it('every other link is under Other pages, none lost or doubled', () => {
    const moreItems = more.flatMap((g) => g.items)
    expect(moreItems.map((i) => i.label)).toEqual(expect.arrayContaining(['Requests', 'Purchasing', 'Job costs', 'Settings', 'Vault']))
    expect([...main, ...moreItems].map((i) => i.href).sort()).toEqual(items.map((i) => i.href).sort())
    expect(more.every((g) => g.items.length > 0)).toBe(true)
  })
})

describe('goHref', () => {
  it('maps G-chord letters, either case; unknown is undefined', () => {
    expect(goHref('j')).toBe('/jobs')
    expect(goHref('H')).toBe('/')
    expect(goHref('e')).toBe('/estimates')
    expect(goHref('x')).toBeUndefined()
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
