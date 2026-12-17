'use server'

import { randomBytes, randomInt } from 'node:crypto'
import { viewingAsRefusal } from '@/lib/view-as'
import { ForbiddenError, requireOffice, requirePerm } from '@/lib/auth'
import { phoenixToday } from '@/lib/az-clock'
import type { Json } from '@/lib/database.types'
import { fetchEstimateData, toPricingInput } from '@/lib/estimate-data'
import { priceEstimate } from '@/lib/pricing'
import { fetchProject, isOpen } from '@/lib/project'
import { buildProjectProposalSnapshot, buildProposalSnapshot, fetchProposalParts, needsParts, resolveShow } from '@/lib/proposal'
import { createAdminClient } from '@/lib/supabase/admin'

type Result = { ok: true } | { ok: false; message: string }

type PasswordResult = { ok: true; password: string } | { ok: false; message: string }

// No look-alikes (0/o, 1/l/i), so it can be read aloud or copied off a screen. 12 picks from 31 is about 59 bits.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
function startingPassword(): string {
  const pick = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
  return [pick(), pick(), pick()].join('-')
}

// No email is sent: the office hands the starting password over in person, and the person must replace it the
// first time they sign in. It is returned once and never stored or logged by the app.
export async function addPerson(input: { email: string; fullName: string; roleId: string }): Promise<PasswordResult> {
  const readOnly = await viewingAsRefusal()
  if (readOnly) return readOnly
  let db
  try {
    db = (await requirePerm('people.manage')).supabase
  } catch (e) {
    if (e instanceof ForbiddenError) return { ok: false, message: 'Only people who can manage people can add people.' }
    throw e
  }
  const admin = createAdminClient()
  const password = startingPassword()
  const { data, error } = await admin.auth.admin.createUser({
    email: input.email,
    password,
    email_confirm: true,
    app_metadata: { must_change_password: true },
  })
  if (error?.code === 'email_exists') return { ok: false, message: `${input.email} already has a login. Use Reset password on their page.` }
  if (error || !data.user) return { ok: false, message: error?.message ?? 'Could not add them.' }
  // The role comes from the form, never from user metadata. The profile is written as the signed-in admin (the
  // database checks Manage people again and records who added them); the login above is brand new, so a refusal
  // deletes it rather than leaving a login with no profile.
  const { error: profileError } = await db.rpc('add_person_profile', { p_id: data.user.id, p_name: input.fullName, p_role: input.roleId })
  if (profileError) {
    await admin.auth.admin.deleteUser(data.user.id)
    return { ok: false, message: profileError.message }
  }
  return { ok: true, password }
}

// Also how someone invited by email before starting passwords existed gets in. Leaves a ban alone: a removed person
// gets a password ready for when access is restored, but still cannot sign in.
export async function resetPassword(userId: string): Promise<PasswordResult> {
  const readOnly = await viewingAsRefusal()
  if (readOnly) return readOnly
  let session
  try {
    session = await requirePerm('people.manage')
  } catch (e) {
    if (e instanceof ForbiddenError) return { ok: false, message: 'Only people who can manage people can reset passwords.' }
    throw e
  }
  if (userId === session.userId) return { ok: false, message: 'You cannot reset your own password here.' }
  const password = startingPassword()
  const { error } = await createAdminClient().auth.admin.updateUserById(userId, {
    password,
    email_confirm: true,
    app_metadata: { must_change_password: true },
  })
  if (error) return { ok: false, message: error.message }
  // Done: into the history. A failed record must not lose the password just made, so it is reported and the reset stands.
  const { error: recordError } = await session.supabase.rpc('record_access_event', { p_user: userId, p_event: 'password_reset' })
  if (recordError) console.error(`Password reset for ${userId} not recorded: ${recordError.message}`)
  return { ok: true, password }
}

// Remove access bans the login (about 100 years; Supabase refuses a banned user's sign-in, refresh and getUser)
// and takes them off every task, so row-level security closes every job at once. Never deletes the auth user:
// their notes, reports and time entries reference them. Restore lifts the ban; the office reassigns tasks.
// The database checks first (record_access_change, check only): not Manage people, yourself, or the last person who can
// manage people stops it. After the ban or restore it records it, checking the last-manager rule again with the ban in
// place; if that fails (two admins removing each other at once) the ban is undone.
export async function setAccess(userId: string, restore: boolean): Promise<Result> {
  const readOnly = await viewingAsRefusal()
  if (readOnly) return readOnly
  let session
  try {
    session = await requirePerm('people.manage')
  } catch (e) {
    if (e instanceof ForbiddenError) return { ok: false, message: 'Only people who can manage people can remove or restore access.' }
    throw e
  }
  if (userId === session.userId) return { ok: false, message: 'You cannot remove your own access.' }
  const { error: checkError } = await session.supabase.rpc('record_access_change', { p_user: userId, p_removed: !restore, p_check_only: true })
  if (checkError) return { ok: false, message: checkError.message }
  const admin = createAdminClient()
  // Unassign before banning: if the ban then fails, the person still offers Remove, so it can be tried again.
  if (!restore) {
    const { error: unassignError } = await admin.from('task_assignees').delete().eq('user_id', userId)
    if (unassignError) return { ok: false, message: unassignError.message }
    // A removed person's devices stop getting notices.
    const { error: pushError } = await admin.from('push_subscriptions').delete().eq('user_id', userId)
    if (pushError) return { ok: false, message: pushError.message }
  }
  const { error } = await admin.auth.admin.updateUserById(userId, { ban_duration: restore ? 'none' : '876000h' })
  if (error) return { ok: false, message: error.message }
  const { error: recordError } = await session.supabase.rpc('record_access_change', { p_user: userId, p_removed: !restore })
  if (recordError) {
    await admin.auth.admin.updateUserById(userId, { ban_duration: restore ? '876000h' : 'none' })
    return { ok: false, message: recordError.message }
  }
  return { ok: true }
}

// The date printed on the proposal is the sender's. Trusted only if it is YYYY-MM-DD and within a day of today in
// Arizona; otherwise today in Arizona (the server's own clock is UTC).
function proposalDate(sent: string | undefined): string {
  const server = phoenixToday()
  const ok = !!sent && /^\d{4}-\d{2}-\d{2}$/.test(sent) && Math.abs(Date.parse(sent) - Date.parse(server)) <= 86_400_000
  return ok ? sent : server
}

export type SendResult = { ok: true; url: string } | { ok: false; message: string } | { ok: false; needsConfirm: number }

// Prices the current version with the caller's own session, freezes what the customer may see, and sends it.
export async function sendProposal(estimateId: string, opts?: { confirmWarnings?: boolean; today?: string }): Promise<SendResult> {
  const readOnly = await viewingAsRefusal()
  if (readOnly) return readOnly
  let db
  try {
    db = (await requireOffice()).supabase
  } catch (e) {
    if (e instanceof ForbiddenError) return { ok: false, message: 'Only office users can send proposals.' }
    throw e
  }
  const d = await fetchEstimateData(db, estimateId)
  if (d.version.locked_at) return { ok: false, message: 'This version is locked. Revise this estimate to send a proposal.' }
  const base = new Set(d.sections.filter((s) => !s.is_alternate).map((s) => s.id))
  if (!d.lines.some((l) => base.has(l.section_id))) return { ok: false, message: 'Add at least one line before sending a proposal.' }

  const { sections, settings } = toPricingInput(d)
  const totals = priceEstimate(sections, settings)
  const warnings = totals.warnings.zeroCost + totals.warnings.missingRate
  if (warnings > 0 && !opts?.confirmWarnings) return { ok: false, needsConfirm: warnings }

  // Ruling R7: the wording, display level and switches come from the saved proposal row.
  const [proposal, company] = await Promise.all([
    db.from('proposals').select('price_display, options, scope, inclusions, exclusions, terms').eq('version_id', d.version.id).maybeSingle(),
    db.from('company_settings').select('company_name, address, phone, email').single(),
  ])
  if (proposal.error || company.error) return { ok: false, message: 'Could not load the proposal.' }
  if (!proposal.data) return { ok: false, message: 'Open the Proposal tab to set up the proposal first.' }
  const p = proposal.data
  const c = company.data
  let parts
  try {
    parts = needsParts(resolveShow(p.price_display, p.options)) ? await fetchProposalParts(db, d.version.id) : {}
  } catch {
    return { ok: false, message: 'Could not load the proposal.' }
  }
  const snapshot = buildProposalSnapshot(d, totals,
    { priceDisplay: p.price_display, options: p.options, scope: p.scope, inclusions: p.inclusions, exclusions: p.exclusions, terms: p.terms },
    { name: c.company_name, address: c.address, phone: c.phone, email: c.email }, proposalDate(opts?.today), parts)

  const value = await db.from('estimates').update({ value_cents: totals.selected.sellCents }).eq('id', estimateId).select('id')
  if (value.error || !value.data.length) return { ok: false, message: 'Could not update the estimate. Nothing was sent.' }
  const token = randomBytes(32).toString('base64url') // 256 bits; compared only in the database
  const { error } = await db.rpc('publish_proposal', { p_version_id: d.version.id, p_token: token, p_snapshot: snapshot as unknown as Json })
  if (error) {
    return { ok: false, message: error.message === 'cannot publish a locked version'
      ? 'This version is locked. Revise this estimate to send a proposal.' : 'Could not send the proposal.' }
  }
  return { ok: true, url: `${process.env.NEXT_PUBLIC_SITE_URL}/p/${token}` }
}

// The database's refusals of a project send, in words (the Accept project dialog words the same ones).
const PROJECT_REFUSALS: Record<string, string> = {
  'cannot publish a locked version': 'This version is locked. Revise the project to send a new proposal.',
  'project not found': 'This project no longer exists.',
  'project has no open phase': 'Add a phase before sending a proposal.',
  "phases do not match the project's open phases": 'A phase changed while you were sending. Reload and try again.',
  'a phase has a different customer from the project': 'A phase has a different customer from the project. Set it to match first.',
}

// sendProposal for a whole project: every open phase priced with the caller's own session, one link on the project's version.
export async function sendProjectProposal(projectId: string, opts?: { confirmWarnings?: boolean; today?: string }): Promise<SendResult> {
  const readOnly = await viewingAsRefusal()
  if (readOnly) return readOnly
  let db
  try {
    db = (await requireOffice()).supabase
  } catch (e) {
    if (e instanceof ForbiddenError) return { ok: false, message: 'Only office users can send proposals.' }
    throw e
  }
  const [d, project] = await Promise.all([fetchEstimateData(db, projectId), fetchProject(db, projectId)])
  if (d.version.locked_at) return { ok: false, message: PROJECT_REFUSALS['cannot publish a locked version'] }
  const open = project.phases.filter((p) => isOpen(p.status)).sort((a, b) => a.phase_no - b.phase_no)
  if (!open.length) return { ok: false, message: 'Add a phase before sending a proposal.' }
  const phases = await Promise.all(open.map((p) => fetchEstimateData(db, p.id)))
  for (const ph of phases) {
    const base = new Set(ph.sections.filter((s) => !s.is_alternate).map((s) => s.id))
    if (!ph.lines.some((l) => base.has(l.section_id))) return { ok: false, message: `Phase ${ph.estimate.phase_no} has no lines. Add a line or mark it Declined.` }
  }
  const priced = phases.map((data) => { const { sections, settings } = toPricingInput(data); return { data, totals: priceEstimate(sections, settings) } })
  const warnings = priced.reduce((n, x) => n + x.totals.warnings.zeroCost + x.totals.warnings.missingRate, 0)
  if (warnings > 0 && !opts?.confirmWarnings) return { ok: false, needsConfirm: warnings }

  // Ruling R7: the wording, display level and switches come from the project version's saved proposal row.
  const [proposal, company] = await Promise.all([
    db.from('proposals').select('price_display, options, scope, inclusions, exclusions, terms').eq('version_id', d.version.id).maybeSingle(),
    db.from('company_settings').select('company_name, address, phone, email').single(),
  ])
  if (proposal.error || company.error) return { ok: false, message: 'Could not load the proposal.' }
  if (!proposal.data) return { ok: false, message: 'Open the Proposal tab to set up the proposal first.' }
  const p = proposal.data
  const c = company.data
  let withParts
  try {
    const partNumbers = needsParts(resolveShow(p.price_display, p.options))
    withParts = await Promise.all(priced.map(async (x) => ({ ...x, parts: partNumbers ? await fetchProposalParts(db, x.data.version.id) : {} })))
  } catch {
    return { ok: false, message: 'Could not load the proposal.' }
  }
  const snapshot = buildProjectProposalSnapshot(d, withParts,
    { priceDisplay: p.price_display, options: p.options, scope: p.scope, inclusions: p.inclusions, exclusions: p.exclusions, terms: p.terms },
    { name: c.company_name, address: c.address, phone: c.phone, email: c.email }, proposalDate(opts?.today))

  // A phase locked earlier (sent on its own) keeps the value it was sent with.
  for (const x of priced.filter((x) => !x.data.version.locked_at)) {
    const value = await db.from('estimates').update({ value_cents: x.totals.selected.sellCents }).eq('id', x.data.estimate.id).select('id')
    if (value.error || !value.data.length) return { ok: false, message: 'Could not update a phase. Nothing was sent.' }
  }
  const token = randomBytes(32).toString('base64url') // 256 bits; compared only in the database
  const { error } = await db.rpc('publish_project_proposal',
    { p_project_id: projectId, p_phase_ids: open.map((x) => x.id), p_token: token, p_snapshot: snapshot as unknown as Json })
  if (error) return { ok: false, message: PROJECT_REFUSALS[error.message] ?? 'Could not send the proposal.' }
  return { ok: true, url: `${process.env.NEXT_PUBLIC_SITE_URL}/p/${token}` }
}
