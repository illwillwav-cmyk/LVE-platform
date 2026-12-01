import { describe, expect, it, vi } from 'vitest'
import { copyWalkPhotosToSite, fetchJobWalks } from './job-walks'

// A stand-in for the Supabase client: two walk photos, the second one's download fails.
function stubDb() {
  const inserted: unknown[] = []
  const uploads: string[] = []
  const db = {
    from: (table: string) => table === 'job_walk_photos'
      ? { select: () => ({ eq: () => ({ order: async () => ({ data: [
          { storage_path: 'w1/a.jpg', file_name: 'a.jpg' }, { storage_path: 'w1/b.jpg', file_name: 'b.jpg' }], error: null }) }) }) }
      : { insert: vi.fn(async (row: unknown) => { inserted.push(row); return { error: null } }) },
    storage: {
      from: (bucket: string) => ({
        download: async (path: string) => path.endsWith('b.jpg')
          ? { data: null, error: new Error('gone') } : { data: new Blob(['x'], { type: 'image/jpeg' }), error: null },
        upload: async (path: string) => { uploads.push(`${bucket}:${path}`); return { error: null } },
      }),
    },
  }
  return { db, inserted, uploads }
}

describe('copyWalkPhotosToSite', () => {
  it('copies each photo into the site crew files and lists the ones that failed', async () => {
    const { db, inserted, uploads } = stubDb()
    const r = await copyWalkPhotosToSite(db as never, 'w1', 'p1')
    expect(r).toEqual({ copied: 1, failed: ['b.jpg'] })
    expect(uploads).toHaveLength(1)
    expect(uploads[0]).toMatch(/^job-files:sites\/p1\/[0-9a-f-]+\/a\.jpg$/)
    expect(inserted).toEqual([expect.objectContaining({ property_id: 'p1', kind: 'crew', file_name: 'a.jpg' })])
  })
})

describe('fetchJobWalks', () => {
  it('pages past 1,000 rows using fetchAll', async () => {
    const ranges: [number, number][] = []
    const orders: [string, unknown][] = []
    const chain = {
      select: () => chain,
      order: (col: string, opts?: unknown) => { orders.push([col, opts]); return chain },
      range: async (from: number, to: number) => {
        ranges.push([from, to])
        const count = from === 0 ? 1000 : 5
        return { data: Array.from({ length: count }, (_, i) => ({ id: `w-${from + i}` })), error: null }
      },
    }
    const db = { from: () => chain }

    const rows = await fetchJobWalks(db as never)
    expect(rows).toHaveLength(1005)
    expect(ranges).toEqual([[0, 999], [1000, 1999]])
    expect(orders.slice(0, 2)).toEqual([['created_at', { ascending: false }], ['id', undefined]])
  })
})
