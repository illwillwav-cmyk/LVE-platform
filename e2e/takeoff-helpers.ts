import { readFileSync, statSync } from 'node:fs'
import { expect, type Locator, type Page } from '@playwright/test'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { pageToScreen, type PageGeom, type Pt, type Rotation, type View } from '@/lib/takeoff/geometry'
import { importPlan } from '@/lib/takeoff/render-plan'
import { sheetPath } from '@/lib/takeoff/sheet-images'
import { signIn } from './helpers'

// Every takeoff browser test starts from its own seeded estimate; no test depends on another.
export const E: PageGeom = { view: [0, 0, 3456, 2592], rotate: 0, userUnit: 1 }   // fixture page 1
export const P2: PageGeom = { ...E, rotate: 90 }                                   // page 2
export const O: PageGeom = { view: [100, 100, 1324, 892], rotate: 0, userUnit: 1 } // page 3

const FIXTURE = 'e2e/fixtures/takeoff-set.pdf'

export async function officeClient(): Promise<SupabaseClient<Database>> {
  const db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false } })
  const { error } = await db.auth.signInWithPassword({ email: process.env.SEED_OFFICE_EMAIL!, password: process.env.SEED_OFFICE_PASSWORD! })
  if (error) throw error
  return db
}

const ok = <T>({ data, error }: { data: T; error: unknown }): NonNullable<T> => {
  if (error) throw error
  return data as NonNullable<T>
}

// Through the office login only (no service key). The sheets get a blank overview and no tile levels: a valid sheet that
// keeps PDF.js and a hundred uploads out of every test but the two that test import itself.
export async function seedTakeoff(o: { drawing?: boolean; scale?: boolean; domes?: Pt[] } = {}) {
  const db = await officeClient()
  const customer = ok(await db.from('customers').upsert({ jobber_id: 'e2e-takeoff', name: 'Takeoff Test' }, { onConflict: 'jobber_id' }).select('id').single())
  const estimateId = ok(await db.rpc('create_estimate', { p_title: `Takeoff ${Math.random().toString(36).slice(2, 8)}`, p_customer_id: customer.id }))
  const versionId = ok(await db.from('estimates').select('current_version_id').eq('id', estimateId).single()).current_version_id!
  const sectionId = ok(await db.from('estimate_sections').select('id').eq('version_id', versionId).order('sort_order').limit(1).single()).id
  const line = { version_id: versionId, section_id: sectionId, quantity: 0 }
  const [dome, cable] = ok(await db.from('estimate_lines').insert([
    { ...line, description: 'Dome camera', unit: 'ea', measure: 'count' as const, unit_cost_cents: 18950, sort_order: 1 },
    { ...line, description: 'Cat6 plenum', unit: 'ft', measure: 'length' as const, unit_cost_cents: 18.5, sort_order: 2 },
  ]).select('id, sort_order').order('sort_order'))
  const sheetIds: string[] = []
  if (o.drawing !== false) {
    const blank = readFileSync('e2e/fixtures/blank.png')
    for (const [i, g] of [E, P2, O].entries()) {
      const id = crypto.randomUUID()
      for (const level of [0, 'thumb'] as const) {
        ok(await db.storage.from('drawings').upload(sheetPath(estimateId, id, level), blank, { contentType: 'image/png' }))
      }
      sheetIds.push(ok(await db.rpc('add_sheet', {
        p_id: id, p_estimate_id: estimateId, p_file_name: 'takeoff-set.pdf', p_size_bytes: statSync(FIXTURE).size, p_page_count: 3,
        p_page_no: i + 1, p_name: `E-10${i + 1}`, p_page_box: g.view, p_page_rotate: g.rotate, p_user_unit: g.userUnit,
        p_images: { tile: 1024, levels: [importPlan(g).levels[0]] } as never,
      })))
    }
    if (o.scale) ok(await db.from('takeoff_sheet_states').insert({ version_id: versionId, sheet_id: sheetIds[0], ft_per_pt: 0.11111111 }).select())
    for (const p of o.domes ?? []) {
      ok(await db.from('takeoff_marks').insert({ version_id: versionId, line_id: dome.id, sheet_id: sheetIds[0], points: [p] }).select())
    }
  }
  return { db, estimateId, versionId, sectionId, domeId: dome.id, cableId: cable.id, sheetIds }
}

// Signs in, opens the estimate and its Takeoff tab; returns the viewer, settled when the estimate has a drawing.
export async function openTakeoff(page: Page, estimateId: string): Promise<Locator> {
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/estimates/${estimateId}`)
  await page.getByRole('tab', { name: 'Takeoff' }).click()
  const viewer = page.getByTestId('sheet-viewer')
  await expect(page.getByText('No drawings yet.').or(viewer.and(page.locator('[data-zoom]')))).toBeVisible()
  return viewer
}

// Add drawings → takeoff-set.pdf → tick `names` → Import → waits until the dialog has closed.
export async function importFixture(page: Page, names: string[]): Promise<void> {
  await page.getByLabel('Add drawings').setInputFiles(FIXTURE)
  const dialog = page.getByRole('dialog')
  for (const name of names) await dialog.getByRole('checkbox', { name, exact: true }).check()
  await dialog.getByRole('button', { name: /^Import \d+ sheets?$/ }).click()
  await expect(dialog).toBeHidden({ timeout: 150_000 })
}

// From the viewer's data attributes (Task 7).
export async function settledView(page: Page): Promise<View> {
  const v = page.getByTestId('sheet-viewer')
  const n = async (a: string) => Number(await v.getAttribute(a))
  return { zoom: await n('data-zoom'), panX: await n('data-pan-x'), panY: await n('data-pan-y'), rotation: (await n('data-rotation')) as Rotation }
}

// Clicks page point p on the sheet on screen.
export async function clickPage(page: Page, p: Pt, g: PageGeom = E): Promise<void> {
  const box = (await page.getByTestId('sheet-viewer').boundingBox())!
  const [x, y] = pageToScreen(p, g, await settledView(page))
  await page.mouse.click(box.x + x, box.y + y)
}

// The save indicator (the sidebar, or the phone's top bar) holds two spans and the locked banner is also a status, so it is
// scoped and matched loosely.
export const expectSaved = (page: Page) => expect(page.locator('nav, header').getByRole('status')).toContainText('All changes saved')
