'use server'

import { viewingAsRefusal } from '@/lib/view-as'
import { ForbiddenError, requireOffice } from '@/lib/auth'
import { emailConfigured } from '@/lib/email-server'
import { emailProposalCore, type EmailResult } from '@/lib/proposal-send'

export type { EmailResult }

// Emails the proposal already published on the estimate's current version (see emailProposalCore).
export async function emailProposal(estimateId: string, input: { to: string; cc: string; message: string }): Promise<EmailResult> {
  const readOnly = await viewingAsRefusal()
  if (readOnly) return readOnly
  let db, me
  try {
    ({ supabase: db, userId: me } = await requireOffice())
  } catch (e) {
    if (e instanceof ForbiddenError) return { ok: false, message: 'Only office users can email proposals.' }
    throw e
  }
  return emailProposalCore(db, me, estimateId, input)
}

// Whether Email proposal shows. Office only; anyone else is told no.
export async function emailIsSetUp(): Promise<boolean> {
  try {
    await requireOffice()
  } catch {
    return false
  }
  return emailConfigured()
}
