import { expect, test } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { sheetPath } from '@/lib/takeoff/sheet-images'
import { officeClient, seedTakeoff } from './takeoff-helpers'

// No browser: two supabase-js sessions of the one seeded office login are enough to exercise the line lock.
test('25 markers placed at the same moment from two sessions are all counted', async () => {      // Review Focus 2
  const { db: a, versionId, domeId, sheetIds } = await seedTakeoff(); const b = await officeClient()
  const results = await Promise.all(Array.from({ length: 25 }, (_, i) =>
    (i % 2 ? a : b).from('takeoff_marks').insert({ version_id: versionId, line_id: domeId, sheet_id: sheetIds[0], points: [[100 + i, 100]] })))
  expect(results.filter((r) => r.error)).toEqual([])
  const { data } = await a.from('estimate_lines').select('quantity').eq('id', domeId).single(); expect(data!.quantity).toBe(25)
  const { count } = await a.from('takeoff_marks').select('*', { count: 'exact', head: true }).eq('line_id', domeId); expect(count).toBe(25) })

test('a signed-out client cannot list, download or sign a sheet image through the storage API', async () => {
  const { estimateId, sheetIds } = await seedTakeoff(); const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!)
  const path = sheetPath(estimateId, sheetIds[0], 0)
  expect((await (await officeClient()).storage.from('drawings').download(path)).error).toBeNull()
  expect((await anon.storage.from('drawings').list(`${estimateId}/${sheetIds[0]}/0`)).data ?? []).toEqual([])
  expect((await anon.storage.from('drawings').download(path)).error).not.toBeNull()
  expect((await anon.storage.from('drawings').createSignedUrl(path, 60)).error).not.toBeNull() })

test('the storage API will not remove the images of a recorded sheet, only of a deleted one', async () => {
  const { db, estimateId, sheetIds } = await seedTakeoff(); const path = sheetPath(estimateId, sheetIds[0], 0)
  await db.storage.from('drawings').remove([path])
  expect((await db.storage.from('drawings').download(path)).error).toBeNull()
  const { data: d } = await db.from('takeoff_sheets').select('drawing_id').eq('id', sheetIds[0]).single()
  expect((await db.rpc('delete_drawing', { p_id: d!.drawing_id })).error).toBeNull()
  await db.storage.from('drawings').remove([path])
  expect((await db.storage.from('drawings').download(path)).error).not.toBeNull() })
