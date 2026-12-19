import { describe, expect, it } from 'vitest'
import { CO_METHODS } from '@/lib/change-orders'
import { howOptions, signedDefaults } from './approve-change-order-dialog'

describe('approve change order defaults', () => {
  it('fills in from the online signature: their extras ticked, their name, Signed online', () => {
    const d = signedDefaults({ signer_name: 'Jo Buyer', accepted_alternate_ids: ['a1', 'gone'] }, ['a1', 'a2'])
    expect(d.ids).toEqual(['a1'])   // an extra deleted since signing is not ticked
    expect(d.approvedBy).toBe('Jo Buyer')
    expect(CO_METHODS.find((m) => m.id === d.method)?.label).toBe('Signed online')
  })
  it('starts blank when nobody signed online', () => {
    expect(signedDefaults(null, ['a1'])).toEqual({ ids: [], approvedBy: '', method: '' })
  })
})

describe('the How list', () => {
  it('offers Signed online only when the customer signed online', () => {
    expect(howOptions(true).map((m) => m.label)).toContain('Signed online')
    expect(howOptions(false).map((m) => m.id)).toEqual(CO_METHODS.filter((m) => m.id !== 'online').map((m) => m.id))
  })
})
