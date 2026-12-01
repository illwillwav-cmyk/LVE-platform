import { describe, expect, it, vi } from 'vitest'
import { fetchAll, updateInChunks } from './paging'

describe('fetchAll', () => {
  it('pages through 1000 + 1000 + 3 rows and stops at the short page', async () => {
    const rows = Array.from({ length: 2003 }, (_, i) => ({ n: i }))
    const page = vi.fn(async (from: number, to: number) => ({ data: rows.slice(from, to + 1), error: null }))
    expect(await fetchAll(page)).toEqual(rows)
    expect(page.mock.calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]])
  })
  it('asks once more after an exactly full last page', async () => {
    const page = vi.fn(async (from: number) => ({ data: from === 0 ? Array(1000).fill({}) : [], error: null }))
    expect(await fetchAll(page)).toHaveLength(1000)
    expect(page).toHaveBeenCalledTimes(2)
  })
  it('throws the first error instead of returning part of the list', async () => {
    const page = vi.fn(async (from: number) =>
      from === 0 ? { data: Array(1000).fill({}), error: null } : { data: null, error: { message: 'boom' } })
    await expect(fetchAll(page)).rejects.toEqual({ message: 'boom' })
  })
})

describe('updateInChunks', () => {
  const ids = Array.from({ length: 250 }, (_, i) => `id${i}`)
  const ok = async (chunk: string[]) => ({ data: chunk.map((id) => ({ id })), error: null })

  it('sends 100 ids per request, in order', async () => {
    const update = vi.fn(ok)
    await updateInChunks(ids, update)
    expect(update.mock.calls.map(([c]) => c)).toEqual([ids.slice(0, 100), ids.slice(100, 200), ids.slice(200)])
  })
  it('stops at a failed chunk and says how many rows were already updated', async () => {
    const update = vi.fn(async (chunk: string[]) => (chunk[0] === 'id100' ? { data: null, error: { message: 'boom' } } : ok(chunk)))
    await expect(updateInChunks(ids, update)).rejects.toMatchObject({ saved: 100 })
    expect(update).toHaveBeenCalledTimes(2)
  })
  it('counts nothing saved when the first chunk fails', async () => {
    await expect(updateInChunks(ids, async () => ({ data: null, error: { message: 'boom' } }))).rejects.toMatchObject({ saved: 0 })
  })
  it('treats a chunk that updated fewer rows than sent as a failure', async () => {
    await expect(updateInChunks(ids, async (c) => ({ data: c.slice(1).map((id) => ({ id })), error: null }))).rejects.toMatchObject({ saved: 99 })
  })
})
