import { describe, expect, it, vi } from 'vitest'
import { WALK_STATUSES, copyWalkPhotosToSite, deleteJobWalkPhoto, fetchJobWalks, saveJobWalkPhotoMarkup, walkTone } from './job-walks'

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

describe('photo markup storage', () => {
  // Records every storage and row call, in order.
  function recorder(updateError: Error | null = null, row: Record<string, unknown> = {}) {
    const calls: string[] = []
    const db = {
      from: () => ({
        select: () => ({ eq: () => ({ single: async () => ({ data: row, error: null }) }) }),
        update: (patch: Record<string, unknown>) => ({
          eq: async () => { calls.push(`update ${JSON.stringify(patch)}`); return { error: updateError } },
        }),
        delete: () => ({ eq: async () => { calls.push('delete row'); return { error: null } } }),
      }),
      storage: {
        from: () => ({
          upload: async (path: string) => { calls.push(`upload ${path.replace(/[0-9a-f-]{36}/, 'ID')}`); return { error: null } },
          remove: async (paths: string[]) => { calls.push(`remove ${paths.join(',')}`); return { error: null } },
        }),
      },
    }
    return { db: db as never, calls }
  }
  const box = { kind: 'box' as const, color: '#ef4444', thick: false, points: [[0.1, 0.1], [0.5, 0.5]] as [number, number][] }
  const plain = { id: 'p1', walk_id: 'w1', storage_path: 'w1/a.jpg', original_path: null, markup: null } as never
  const onDisk = { storage_path: 'w1/old-marked.jpg', original_path: 'w1/a.jpg' }
  const marked = { id: 'p1', walk_id: 'w1', storage_path: 'w1/old-marked.jpg', original_path: 'w1/a.jpg', markup: [box] } as never

  it('marks a plain photo: uploads the copy, then points the row at it, keeping the original', async () => {
    const { db, calls } = recorder(null, { storage_path: 'w1/a.jpg', original_path: null })
    await saveJobWalkPhotoMarkup(db, plain, new Blob(['x']), [box])
    expect(calls).toHaveLength(2)
    expect(calls[0]).toBe('upload w1/ID-marked.jpg')
    expect(calls[1]).toMatch(/^update \{"storage_path":"w1\/[0-9a-f-]+-marked\.jpg","original_path":"w1\/a\.jpg","markup":\[/)
  })

  it('re-marks a marked photo and removes the old copy only after the row points at the new one', async () => {
    const { db, calls } = recorder(null, onDisk)
    await saveJobWalkPhotoMarkup(db, marked, new Blob(['x']), [box])
    expect(calls[0]).toBe('upload w1/ID-marked.jpg')
    expect(calls[1]).toContain('"original_path":"w1/a.jpg"')
    expect(calls[2]).toBe('remove w1/old-marked.jpg')
  })

  it('with every mark removed, puts the original back and removes the marked copy', async () => {
    const { db, calls } = recorder(null, onDisk)
    await saveJobWalkPhotoMarkup(db, marked, null, [])
    expect(calls).toEqual(['update {"storage_path":"w1/a.jpg","original_path":null,"markup":null}', 'remove w1/old-marked.jpg'])
  })

  it('a failed row update removes the new copy and leaves the photo as it was', async () => {
    const { db, calls } = recorder(new Error('denied'), onDisk)
    await expect(saveJobWalkPhotoMarkup(db, marked, new Blob(['x']), [box])).rejects.toThrow('denied')
    expect(calls.at(-1)).toMatch(/^remove w1\/[0-9a-f-]+-marked\.jpg$/)
    expect(calls.join()).not.toContain('old-marked')
  })

  it('works from the row as saved now, not as the screen last loaded it', async () => {
    const { db, calls } = recorder(null, { storage_path: 'w1/newer-marked.jpg', original_path: 'w1/a.jpg' })
    await saveJobWalkPhotoMarkup(db, marked, new Blob(['x']), [box])
    expect(calls.at(-1)).toBe('remove w1/newer-marked.jpg')
  })

  it('deleting a marked photo removes the row, then both files', async () => {
    const { db, calls } = recorder()
    await deleteJobWalkPhoto(db, marked)
    expect(calls).toEqual(['delete row', 'remove w1/old-marked.jpg,w1/a.jpg'])
  })
})

describe('walkTone', () => {
  it('walkTone covers WALK_STATUSES and falls back to todo', () => {
    expect(WALK_STATUSES.map((s) => walkTone(s.value))).toEqual(['prog', 'review', 'done'])
    expect(walkTone('mystery')).toBe('todo')
  })
})
