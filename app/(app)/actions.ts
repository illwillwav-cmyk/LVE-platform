'use server'

import { randomInt } from 'node:crypto'
import { viewingAsRefusal } from '@/lib/view-as'
import { ForbiddenError, requireOffice, requirePerm } from '@/lib/auth'
import { sendProjectProposalCore, sendProposalCore, type SendResult } from '@/lib/proposal-send'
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

export type { SendResult }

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
  return sendProposalCore(db, estimateId, opts)
}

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
  return sendProjectProposalCore(db, projectId, opts)
}
