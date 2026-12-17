import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import type { Database } from '@/lib/database.types'
import {
  addWidget, DEFAULT_LAYOUT, fetchLayout, hiddenWidgets, LayoutChangedError, moveWidget, nextSize, parseLayout, removeWidget, resizeWidget, saveLayout,
  serializeLayout, WIDGETS,
} from '@/lib/dashboard-layout'

describe('parseLayout', () => {
  it('is the default when there is no saved row', () => expect(parseLayout(null)).toEqual(DEFAULT_LAYOUT))
  it('reads a saved row in its order', () =>
    expect(parseLayout(['schedule:f', 'labor:f', 'todo:l', 'studio:v', 'actions:v'])).toEqual([{ id: 'schedule', size: 'f' }, { id: 'labor', size: 'f' }, { id: 'todo', size: 'l' }]))
  it('drops unknown widgets, unknown or disallowed sizes, repeats and junk, never throwing', () =>
    expect(parseLayout(['chart:l', 'todo:xl', 'todo', 'schedule:s', ':', '', 'money:m', 'money:l', 'hours:s:x', 'hours:s', 42 as unknown as string, 'studio:v', 'actions:v']))
      .toEqual([{ id: 'money', size: 'm' }, { id: 'hours', size: 's' }]))
  it('keeps an emptied layout empty (the person removed everything)', () => expect(parseLayout(['studio:v', 'actions:v'])).toEqual([]))
  it('adds the Studio widgets once to a row saved before them, at their default places', () =>
    expect(serializeLayout(parseLayout(['todo:m', 'onsite:s', 'week:m', 'actions:v']))).toEqual(['problems:l', 'todo:m', 'risk:l', 'onsite:s', 'week:m', 'backlog:s', 'studio:v', 'actions:v']))
  it('keeps a Studio widget removed after that save', () =>
    expect(parseLayout(['todo:m', 'studio:v', 'actions:v'])).toEqual([{ id: 'todo', size: 'm' }]))
  it('puts My action items at the top, once, of a row saved before it', () =>
    expect(serializeLayout(parseLayout(['todo:m', 'studio:v']))).toEqual(['actions:f', 'todo:m', 'studio:v', 'actions:v']))
  it('keeps My action items where it was moved, or gone once removed after that save', () => {
    expect(parseLayout(['todo:m', 'actions:m', 'studio:v', 'actions:v'])).toEqual([{ id: 'todo', size: 'm' }, { id: 'actions', size: 'm' }])
    expect(parseLayout(['todo:m', 'studio:v', 'actions:v'])).toEqual([{ id: 'todo', size: 'm' }])
  })
  it('round-trips through serializeLayout', () => expect(parseLayout(serializeLayout(DEFAULT_LAYOUT))).toEqual(DEFAULT_LAYOUT))
})

describe('default layout', () => {
  it('is the spec order and sizes', () =>
    expect(serializeLayout(DEFAULT_LAYOUT)).toEqual(['actions:f', 'problems:l', 'todo:s', 'risk:l', 'onsite:s', 'labor:l', 'backlog:s', 'hours:m', 'money:m', 'margins:m', 'week:m', 'schedule:f', 'studio:v', 'actions:v']))
  it('shows every widget at an allowed size', () => {
    expect(hiddenWidgets(DEFAULT_LAYOUT)).toEqual([])
    for (const w of DEFAULT_LAYOUT) expect(WIDGETS[w.id].sizes).toContain(w.size)
  })
})

describe('editing', () => {
  const l = DEFAULT_LAYOUT
  it('moves a widget to the top', () => expect(moveWidget(l, 3, 0).map((w) => w.id).slice(0, 4)).toEqual(['risk', 'actions', 'problems', 'todo']))
  it('ignores a move out of range', () => expect(moveWidget(l, 0, 99)).toBe(l))
  it('resizes only to an allowed size', () => {
    expect(resizeWidget(l, 'labor', 'f').find((w) => w.id === 'labor')!.size).toBe('f')
    expect(resizeWidget(l, 'schedule', 's')).toBe(l)
  })
  it('steps through the sizes and wraps', () => {
    expect(nextSize({ id: 'todo', size: 's' })).toBe('m')
    expect(nextSize({ id: 'todo', size: 'f' })).toBe('s')
    expect(nextSize({ id: 'schedule', size: 'f' })).toBe('m')
  })
  it('removes and adds back at the end, once, at its default size', () => {
    const without = removeWidget(l, 'money')
    expect(hiddenWidgets(without)).toEqual(['money'])
    const back = addWidget(without, 'money')
    expect(back.at(-1)).toEqual({ id: 'money', size: 'm' })
    expect(addWidget(back, 'money')).toBe(back)
  })
})

describe('fetchLayout and saveLayout', () => {
  it('reads the caller\'s row (or the default) and drops unknowns', async () => {
    const db = (widgets: string[] | null) => ({ from: () => ({ select: () => ({ maybeSingle: async () => ({ data: widgets && { widgets, updated_at: 'T1' }, error: null }) }) }) }) as unknown as SupabaseClient<Database>
    expect(await fetchLayout(db(null))).toEqual({ widgets: DEFAULT_LAYOUT, updatedAt: null })
    expect(await fetchLayout(db(['gone:l', 'week:s', 'studio:v', 'actions:v']))).toEqual({ widgets: [{ id: 'week', size: 's' }], updatedAt: 'T1' })
  })

  // A fake that records each call and answers maybeSingle with `result`.
  const fake = (result: { data: unknown; error: unknown }) => {
    const calls: unknown[][] = []
    const chain: Record<string, unknown> = {}
    for (const m of ['insert', 'update', 'eq', 'select']) chain[m] = (...a: unknown[]) => { calls.push([m, ...a]); return chain }
    chain.maybeSingle = async () => result
    return { calls, db: { from: (t: string) => { calls.push(['from', t]); return chain } } as unknown as SupabaseClient<Database> }
  }
  it('inserts the first layout and updates a later one only if it is still as read', async () => {
    const first = fake({ data: { updated_at: 'T2' }, error: null })
    expect(await saveLayout(first.db, 'u1', [{ id: 'labor', size: 'f' }], null)).toEqual({ widgets: [{ id: 'labor', size: 'f' }], updatedAt: 'T2' })
    expect(first.calls[1]).toEqual(['insert', expect.objectContaining({ user_id: 'u1', widgets: ['labor:f', 'studio:v', 'actions:v'] })])
    const later = fake({ data: { updated_at: 'T3' }, error: null })
    await saveLayout(later.db, 'u1', [{ id: 'todo', size: 's' }], 'T2')
    expect(later.calls).toContainEqual(['eq', 'updated_at', 'T2'])
    expect(later.calls).toContainEqual(['eq', 'user_id', 'u1'])
  })
  it('refuses when another tab saved since it was read', async () => {
    await expect(saveLayout(fake({ data: null, error: null }).db, 'u1', [], 'T2')).rejects.toBeInstanceOf(LayoutChangedError)
    await expect(saveLayout(fake({ data: null, error: { code: '23505' } }).db, 'u1', [], null)).rejects.toBeInstanceOf(LayoutChangedError)
    await expect(saveLayout(fake({ data: null, error: { code: '42501' } }).db, 'u1', [], null)).rejects.toEqual({ code: '42501' })
  })
})
