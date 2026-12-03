import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { fieldDraftKey, loadFieldDraft, saveFieldDraft } from '@/lib/field-draft'

const store = new Map<string, string>()
beforeEach(() => {
  store.clear()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v) },
    removeItem: (k: string) => { store.delete(k) },
  })
})
afterEach(() => vi.unstubAllGlobals())

test('a typed note comes back after the screen is dropped, for that tech and job only', () => {
  saveFieldDraft(fieldDraftKey('note', 'u1', 'j1'), { body: 'Ceiling tiles in room 4 are cracked' })
  expect(loadFieldDraft(fieldDraftKey('note', 'u1', 'j1'))).toEqual({ body: 'Ceiling tiles in room 4 are cracked' })
  expect(loadFieldDraft(fieldDraftKey('note', 'u2', 'j1'))).toEqual({})
  expect(loadFieldDraft(fieldDraftKey('note', 'u1', 'j2'))).toEqual({})
  expect(loadFieldDraft(fieldDraftKey('request', 'u1', 'j1'))).toEqual({})
})

test('a sent (cleared) form removes its draft', () => {
  const key = fieldDraftKey('request', 'u1', 'j1')
  saveFieldDraft(key, { description: 'Cat6 box', quantity: '2', neededBy: null })
  saveFieldDraft(key, { description: '', quantity: '', neededBy: null })
  expect(store.has(key)).toBe(false)
})

test('a broken or odd stored value, or storage that throws, gives an empty form', () => {
  store.set('k', '{not json')
  expect(loadFieldDraft('k')).toEqual({})
  store.set('k', '[1,2]')
  expect(loadFieldDraft('k')).toEqual({})
  store.set('k', '{"body":"ok","n":5}')
  expect(loadFieldDraft('k')).toEqual({ body: 'ok' })
  vi.stubGlobal('localStorage', { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('full') } })
  expect(loadFieldDraft('k')).toEqual({})
  expect(() => saveFieldDraft('k', { body: 'x' })).not.toThrow()
})
