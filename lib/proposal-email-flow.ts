import { checkEmailInput } from '@/lib/proposal-email'
import type { EmailResult, SendResult } from '@/lib/proposal-send'

export type FlowResult = ({ ok: true; to: string } | { ok: false; message: string }) & { published: boolean }

// Email proposal on a bid not sent yet: lock and publish only now that Send email was pressed, then email it.
// `publish` is undefined when the proposal is already out.
export async function publishThenEmail(publish: (() => Promise<SendResult>) | undefined, input: { to: string; cc: string; message: string },
  email: () => Promise<EmailResult>): Promise<FlowResult> {
  let published = false
  // A typo in the address must not lock a bid nobody gets.
  const checked = checkEmailInput(input)
  if (!checked.ok) return { ...checked, published }
  if (publish) {
    const r = await publish()
    if ('needsConfirm' in r) return { ok: false, message: 'Some lines cost $0.00. Close this and press Email proposal again to check them. Nothing was sent.', published }
    if (!r.ok) return { ...r, published }
    published = true
  }
  return { ...(await email()), published }
}
