import { describe, expect, it } from 'vitest'
import { auditLine, auditWhen, type AuditRow } from '@/lib/settings-audit'

const names = { people: new Map([['u1', 'Dana'], ['a1', 'Alex']]), roles: new Map([['r1', 'Supervisor'], ['r2', 'Purchasing']]) }
const row = (r: Partial<AuditRow>): AuditRow => ({ id: 1, created_at: '2026-12-07T16:14:00Z', area: 'role', actor_id: null, actor_name: 'Alex', role_id: null, user_id: null, perm: null, old: null, new: null, ...r })

describe('auditLine', () => {
  it('roles', () => {
    expect(auditLine(row({ new: { name: 'Purchasing', base: 'office' } }), names)).toBe('Alex made the role Purchasing (Office app)')
    expect(auditLine(row({ old: { name: 'Buyers' }, new: { name: 'Purchasing' } }), names)).toBe('Alex renamed Buyers to Purchasing')
    expect(auditLine(row({ old: { name: 'Temp' } }), names)).toBe('Alex deleted the role Temp')
  })
  it('a role\'s checklist', () => {
    expect(auditLine(row({ area: 'role_permission', role_id: 'r1', perm: 'purchasing.requests', old: { on: false }, new: { on: true } }), names))
      .toBe('Alex gave Supervisor “Answer material requests”')
    expect(auditLine(row({ area: 'role_permission', role_id: 'r2', perm: 'money.costs', old: { on: true }, new: { on: false } }), names))
      .toBe('Alex took “See costs” from Purchasing')
  })
  it('people', () => {
    expect(auditLine(row({ area: 'person_role', user_id: 'u1', old: { name: 'Office' }, new: { name: 'Purchasing' } }), names))
      .toBe('Alex moved Dana to Purchasing (was Office)')
    expect(auditLine(row({ area: 'person_role', user_id: 'u1', new: { name: 'Tech' } }), names)).toBe('Alex added Dana as Tech')
    expect(auditLine(row({ area: 'person_permission', user_id: 'u1', perm: 'money.labor', new: { allowed: true } }), names)).toBe('Alex allowed Dana “See labor rates and labor dollars”')
    expect(auditLine(row({ area: 'person_permission', user_id: 'u1', perm: 'money.costs', old: { allowed: false } }), names)).toBe('Alex cleared Dana’s Deny on “See costs”')
    expect(auditLine(row({ area: 'access', user_id: 'u1', new: { removed: true } }), names)).toBe('Alex removed Dana’s access')
    expect(auditLine(row({ area: 'access', user_id: 'u1', new: { removed: false }, actor_name: '' }), names)).toBe('LVE restored Dana’s access')
  })
  it('names the actor from their profile now, the stored name only when they are gone', () => {
    expect(auditLine(row({ area: 'access', user_id: 'u1', actor_id: 'a1', actor_name: 'Not Alex', new: { removed: true } }), names)).toBe('Alex removed Dana’s access')
    expect(auditLine(row({ area: 'access', user_id: 'u1', actor_id: 'gone', actor_name: 'Old Name', new: { removed: true } }), names)).toBe('Old Name removed Dana’s access')
  })
  it('access events and renames', () => {
    expect(auditLine(row({ area: 'access', user_id: 'u1', new: { event: 'password_reset' } }), names)).toBe('Alex reset Dana’s password')
    expect(auditLine(row({ area: 'access', user_id: 'u1', new: { event: 'devices_removed' } }), names)).toBe('Alex removed Dana’s Face ID devices')
    expect(auditLine(row({ area: 'name', user_id: 'u1', old: { full_name: 'Dan' }, new: { full_name: 'Dana' } }), names)).toBe('Alex renamed Dan to Dana')
  })
  it('says the time in Arizona', () => expect(auditWhen('2026-12-07T16:14:00Z')).toBe('Dec 7, 9:14 AM'))
})
