import { describe, expect, it } from 'vitest'
import { afterSaved, changedFields, liveShown, toSave, walkItemFields, type WalkItemForm } from './walk-live'

const form = (over: Partial<WalkItemForm> = {}): WalkItemForm => ({
  itemId: null, category: 'device', locationLabel: 'Gate', description: 'Camera', manufacturer: 'Axis', partNumber: 'P1',
  unit: 'ea', quantity: '2', cableRunFt: '', mountNotes: '', estHours: '', ...over,
})

describe('a live text field', () => {
  it('shows the saved value until someone types, then the typing, whatever lands from others meanwhile', () => {
    expect(liveShown('Two gates', null)).toBe('Two gates')
    expect(liveShown('Changed by Ana', 'Two gates and a barn')).toBe('Two gates and a barn')
  })
  it('saves on blur only when the typing differs from what is saved', () => {
    expect(toSave('Two gates', null)).toBeNull()
    expect(toSave('Two gates', 'Two gates')).toBeNull()
    expect(toSave('Two gates', 'Three gates')).toBe('Three gates')
    expect(toSave('Changed by Ana', 'Three gates')).toBe('Three gates')
  })
  it('after its save, follows the saved value again, unless it was typed on since', () => {
    expect(afterSaved('Three gates', 'Three gates')).toBeNull()
    expect(afterSaved('Three gates, four', 'Three gates')).toBe('Three gates, four')
    expect(afterSaved(null, 'Three gates')).toBeNull()
  })
})

describe('an item edit saves only what changed', () => {
  it('turns the form into the row fields', () => {
    expect(walkItemFields(form({ quantity: '', unit: ' ', cableRunFt: '40', estHours: 'x', description: ' Camera ' }))).toEqual({
      item_id: null, category: 'device', location_label: 'Gate', description: 'Camera', manufacturer: 'Axis', part_number: 'P1',
      unit: 'ea', quantity: 1, cable_run_ft: 40, mount_notes: '', est_hours: 0,
    })
  })
  it('lists only the fields changed since the edit began', () => {
    const base = walkItemFields(form())
    expect(changedFields(base, walkItemFields(form()))).toEqual({})
    expect(changedFields(base, walkItemFields(form({ quantity: '3', mountNotes: 'Pole' })))).toEqual({ quantity: 3, mount_notes: 'Pole' })
  })
  it('so two people changing different fields of one device both keep their change', () => {
    const row = { ...walkItemFields(form()) }
    const mine = changedFields(walkItemFields(form()), walkItemFields(form({ quantity: '5' })))
    const theirs = changedFields(walkItemFields(form()), walkItemFields(form({ locationLabel: 'Barn' })))
    expect({ ...row, ...theirs, ...mine }).toMatchObject({ quantity: 5, location_label: 'Barn' })
  })
})
