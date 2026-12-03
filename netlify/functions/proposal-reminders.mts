// Proposal follow-ups (AGENTS.md 4u): every day at 15:00 UTC, which is 8 am in Arizona all year (no daylight saving).
// Sends nothing until RESEND_API_KEY and LVE_EMAIL_FROM are set in Netlify.
import { emailConfigured, emailFromAddress, sendEmail } from '../../lib/email-server'
import { runProposalReminders } from '../../lib/proposal-reminders'
import { createAdminClient } from '../../lib/supabase/admin'

export default async function handler() {
  if (!emailConfigured()) return new Response('email not set up', { status: 200 })
  const result = await runProposalReminders(createAdminClient(), (m) => sendEmail(m), {
    now: new Date(), siteUrl: process.env.NEXT_PUBLIC_SITE_URL!, fromAddress: emailFromAddress(),
  })
  console.log('proposal reminders', result)
  return new Response(JSON.stringify(result), { status: 200 })
}

export const config = { schedule: '0 15 * * *' }
