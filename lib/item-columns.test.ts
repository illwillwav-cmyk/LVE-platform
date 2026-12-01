import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_ITEM_COLUMNS, loadItemColumns, saveItemColumns } from '@/lib/item-columns'

const memory = () => {
  const store = new Map<string, string>()
  return { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }
}

afterEach(() => vi.unstubAllGlobals())

describe('item columns', () => {
  it('gives the defaults when there is no storage at all (server render)', () => {
    expect(loadItemColumns()).toEqual([...DEFAULT_ITEM_COLUMNS])
  })

  it('gives the defaults when storage throws', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('blocked') } })
    expect(loadItemColumns()).toEqual([...DEFAULT_ITEM_COLUMNS])
    expect(() => saveItemColumns(['name'])).not.toThrow()
  })

  it('gives the defaults when storage holds junk', () => {
    const ls = memory()
    vi.stubGlobal('localStorage', ls)
    for (const junk of ['not json', '{"a":1}', '[1,2]', 'null', '"name"']) {
      ls.setItem('lv.items.columns', junk)
      expect(loadItemColumns(), junk).toEqual([...DEFAULT_ITEM_COLUMNS])
    }
  })

  it('remembers a saved choice', () => {
    vi.stubGlobal('localStorage', memory())
    saveItemColumns(['name', 'category'])
    expect(loadItemColumns()).toEqual(['name', 'category'])
  })
})
