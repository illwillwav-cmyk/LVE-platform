import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Constants } from '@/lib/database.types'
import { effectiveRow, lockReason, PERMISSION_ORDER, PERMISSIONS, withoutDependents, withRequirements, type Permission } from '@/lib/permissions'

describe('the catalog', () => {
  it('labels every enum value, once each in the order', () => {
    expect([...PERMISSION_ORDER].sort()).toEqual([...Constants.public.Enums.permission].sort())
    for (const p of PERMISSION_ORDER) expect(PERMISSIONS[p].label).not.toBe('')
  })

  it('bases and requires match the migration seed (private.permission_rules)', () => {
    const sql = readFileSync('supabase/migrations/20261207010000_permissions.sql', 'utf8')
    const seed = sql.slice(sql.indexOf('insert into private.permission_rules'), sql.indexOf('create table public.roles'))
    const rows = [...seed.matchAll(/\('([a-z.]+)',\s*'\{([a-z,]*)\}',\s*'\{([a-z.,]*)\}'\)/g)]
    expect(rows).toHaveLength(PERMISSION_ORDER.length)
    for (const [, perm, bases, requires] of rows) {
      const rule = PERMISSIONS[perm as Permission]
      expect([perm, [...rule.bases].sort()]).toEqual([perm, bases.split(',').sort()])
      expect([perm, rule.requires]).toEqual([perm, requires ? requires.split(',') : []])
    }
  })

  it('no money for the Tech app; field roles get costs only (the tech wall)', () => {
    for (const p of PERMISSION_ORDER) expect(PERMISSIONS[p].bases).not.toContain('tech')
    expect(PERMISSION_ORDER.filter((p) => p.startsWith('money.') && PERMISSIONS[p].bases.includes('supervisor'))).toEqual(['money.costs'])
    expect(lockReason('supervisor', 'money.labor')).toMatch(/never see labor or sell/)
    expect(lockReason('tech', 'money.costs')).toMatch(/crew basics/)
    expect(lockReason('office', 'money.labor')).toBeNull()
  })
})

describe('staging edits', () => {
  it('ticking Send POs ticks See costs too', () => {
    const { set, added } = withRequirements(['purchasing.po'])
    expect([...set].sort()).toEqual(['money.costs', 'purchasing.po'])
    expect(added).toEqual(['money.costs'])
  })
  it('unticking See costs unticks Send POs', () => {
    const { set, dropped } = withoutDependents(['purchasing.po', 'purchasing.requests'])
    expect([...set]).toEqual(['purchasing.requests'])
    expect(dropped).toEqual(['purchasing.po'])
  })
  it('leaves a complete set alone', () => {
    expect(withRequirements(['money.costs', 'purchasing.po']).added).toEqual([])
    expect(withoutDependents(['money.costs', 'purchasing.po']).dropped).toEqual([])
  })
})

describe('effectiveRow', () => {
  const role = new Set<Permission>(['money.costs', 'purchasing.po'])
  it('follows the role without an override', () => expect(effectiveRow('office', role, {}, 'money.costs')).toEqual({ on: true, source: 'role' }))
  it('an Allow turns it on, a Deny off', () => {
    expect(effectiveRow('office', role, { 'money.labor': 'allow' }, 'money.labor')).toEqual({ on: true, source: 'allow' })
    expect(effectiveRow('office', role, { 'money.costs': 'deny' }, 'money.costs')).toEqual({ on: false, source: 'deny' })
  })
  it('a permission whose requirement is off is off', () =>
    expect(effectiveRow('office', role, { 'money.costs': 'deny' }, 'purchasing.po')).toEqual({ on: false, source: 'needs', needs: ['money.costs'] }))
  it('the base wins over any row', () => {
    expect(effectiveRow('supervisor', new Set(['money.labor']), { 'money.sell': 'allow' }, 'money.labor')).toEqual({ on: false, source: 'locked' })
    expect(effectiveRow('tech', role, { 'money.costs': 'allow' }, 'money.costs')).toEqual({ on: false, source: 'locked' })
  })
})
