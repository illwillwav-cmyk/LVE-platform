import { describe, expect, it } from 'vitest'
import { sectionForTab, visibleGroups } from '@/lib/settings-nav'

describe('old ?tab= links', () => {
  it('land on the section that holds the tab now', () => {
    expect(sectionForTab('users')).toBe('/settings/people')
    expect(sectionForTab('checks')).toBe('/settings/estimating')
    expect(sectionForTab('labour-classes')).toBe('/settings/estimating')
    expect(sectionForTab('vendors')).toBe('/settings/purchasing')
    expect(sectionForTab('rfi-templates')).toBe('/settings/documents')
    expect(sectionForTab('jobber')).toBe('/settings/integrations')
    expect(sectionForTab('vault')).toBe('/settings/security')
  })
  it('ignore anything else', () => {
    expect(sectionForTab(undefined)).toBeNull()
    expect(sectionForTab('toString')).toBeNull()
    expect(sectionForTab('nope')).toBeNull()
  })
})

describe('visibleGroups', () => {
  const hrefs = (m: boolean) => visibleGroups(m).flatMap((g) => g.sections.map((s) => s.href))
  it('hides People and Roles without Manage people', () => {
    expect(hrefs(false)).not.toContain('/settings/people')
    expect(hrefs(false)).not.toContain('/settings/roles')
    expect(visibleGroups(false).map((g) => g.label)).toEqual(['Company', 'Field', 'Connections', 'Records'])
  })
  it('shows them with it', () => expect(hrefs(true)).toEqual(expect.arrayContaining(['/settings/people', '/settings/roles'])))
  it('ends with the Trash, for everyone in the office', () => expect(hrefs(false).at(-1)).toBe('/settings/trash'))
})
