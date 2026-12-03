import { createClient } from '@supabase/supabase-js'
import type { Database } from '../lib/database.types'
import type { GuideCategory } from '../lib/guides'

// A published guide, made as the dev office login through supabase-js: the same path, row-level security and triggers
// as the office's own screen, with no SQL client and no secret key. Call it after the suite's db:dev reset.
export async function publishGuideAsOffice(a: { title: string; category: GuideCategory; steps: string[]; folder?: string | null; submitOnly?: boolean }): Promise<{ guideId: string; revisionId: string }> {
  const db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } })
  const must = <T>({ data, error }: { data: T | null; error: { message: string } | null }): T => {
    if (error || data === null) throw new Error(`publishGuideAsOffice: ${error?.message ?? 'no answer'}`)
    return data
  }
  const signedIn = await db.auth.signInWithPassword({ email: process.env.SEED_OFFICE_EMAIL!, password: process.env.SEED_OFFICE_PASSWORD! })
  if (signedIn.error) throw new Error(`publishGuideAsOffice: ${signedIn.error.message}`)
  const revisionId = must(await db.rpc('start_guide', { p_title: a.title, p_category: a.category }))
  const { guide_id: guideId } = must<{ guide_id: string }>(await db.from('guide_revisions')
    .update({ summary: `How we do it: ${a.title}.`, tools: 'Crimper\nCable tester', done_looks_like: 'Every run tests clean', folder: a.folder ?? null })
    .eq('id', revisionId).select('guide_id').single())
  const steps = await db.from('guide_steps').insert(a.steps.map((body, i) => ({ revision_id: revisionId, sort_order: i + 1, body })))
  // submitOnly: sent for approval instead, so it waits in the approvals
  const published = steps.error ? steps : a.submitOnly
    ? await db.from('guide_revisions').update({ status: 'submitted' }).eq('id', revisionId)
    : await db.rpc('publish_guide_revision', { p_revision_id: revisionId })
  if (published.error) throw new Error(`publishGuideAsOffice: ${published.error.message}`)
  return { guideId, revisionId }
}
