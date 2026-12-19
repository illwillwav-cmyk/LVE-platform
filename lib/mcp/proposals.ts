import { emailProposalCore, sendProjectProposalCore, sendProposalCore } from '@/lib/proposal-send'
import type { Tool } from './rpc'

const str = { type: 'string' }

export const proposalTools: Record<'proposal_send' | 'proposal_email', Tool> = {
  proposal_send: {
    description: "Send an estimate's (or project's) proposal to the customer: prices it, freezes what the customer sees, publishes the link. The link itself is not returned; it is on the estimate's Proposal tab.",
    inputSchema: {
      type: 'object',
      properties: { estimate_id: str, confirm_warnings: { type: 'boolean', description: 'Send even if some lines have zero cost or no labour rate.' } },
      required: ['estimate_id'],
    },
    annotations: { destructiveHint: true },
    run: async (ctx, a) => {
      if (typeof a.estimate_id !== 'string') throw new Error('Give estimate_id.')
      const est = await ctx.db.from('estimates').select('is_project').eq('id', a.estimate_id).maybeSingle()
      if (est.error || !est.data) throw new Error('Estimate not found.')
      const core = est.data.is_project ? sendProjectProposalCore : sendProposalCore
      const r = await core(ctx.db, a.estimate_id, { confirmWarnings: a.confirm_warnings === true })
      if (r.ok) return { sent: true, note: "Sent. The customer link is on the estimate's Proposal tab." }
      if ('needsConfirm' in r) {
        return { sent: false, warnings: r.needsConfirm, note: `${r.needsConfirm} lines have zero cost or no labour rate. Call again with confirm_warnings: true to send anyway.` }
      }
      throw new Error(r.message)
    },
  },
  proposal_email: {
    description: "Email an already-sent proposal (PDF attached, plus the review-and-sign link) to the customer. One To address; CC optional (comma separated, at most 10).",
    inputSchema: { type: 'object', properties: { estimate_id: str, to: str, cc: str, message: str }, required: ['estimate_id', 'to'] },
    annotations: { destructiveHint: true, openWorldHint: true },
    run: async (ctx, a) => {
      if (typeof a.estimate_id !== 'string' || typeof a.to !== 'string') throw new Error('Give estimate_id and to.')
      const r = await emailProposalCore(ctx.db, ctx.userId, a.estimate_id, {
        to: a.to, cc: typeof a.cc === 'string' ? a.cc : '', message: typeof a.message === 'string' ? a.message : '',
      })
      if (!r.ok) throw new Error(r.message)
      return { emailed: true, to: r.to }
    },
  },
}
