import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { McpCtx } from './session'

const m = vi.hoisted(() => ({
  isProject: false,
  send: vi.fn(), project: vi.fn(), email: vi.fn(),
}))
vi.mock('@/lib/proposal-send', () => ({
  sendProposalCore: m.send, sendProjectProposalCore: m.project, emailProposalCore: m.email,
}))

const { proposalTools } = await import('./proposals')

const ctx = {
  userId: 'u1',
  db: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { is_project: m.isProject }, error: null }) }) }) }) },
} as unknown as McpCtx

beforeEach(() => { m.isProject = false; m.send.mockReset(); m.project.mockReset(); m.email.mockReset() })

describe('proposal_send', () => {
  it('never returns the url', async () => {
    m.send.mockResolvedValue({ ok: true, url: 'https://x/p/abc' })
    const out = await proposalTools.proposal_send.run(ctx, { estimate_id: 'e1' })
    expect(out).toEqual({ sent: true, note: "Sent. The customer link is on the estimate's Proposal tab." })
    expect(JSON.stringify(out)).not.toContain('/p/')
  })
  it('routes projects to the project core', async () => {
    m.isProject = true
    m.project.mockResolvedValue({ ok: true, url: 'u' })
    await proposalTools.proposal_send.run(ctx, { estimate_id: 'e1', confirm_warnings: true })
    expect(m.project).toHaveBeenCalledWith(ctx.db, 'e1', { confirmWarnings: true })
    expect(m.send).not.toHaveBeenCalled()
  })
  it('asks for confirmation on warnings', async () => {
    m.send.mockResolvedValue({ ok: false, needsConfirm: 3 })
    expect(await proposalTools.proposal_send.run(ctx, { estimate_id: 'e1' })).toEqual({
      sent: false, warnings: 3,
      note: '3 lines have zero cost or no labour rate. Call again with confirm_warnings: true to send anyway.',
    })
  })
  it('throws the core message', async () => {
    m.send.mockResolvedValue({ ok: false, message: 'locked' })
    await expect(proposalTools.proposal_send.run(ctx, { estimate_id: 'e1' })).rejects.toThrow('locked')
  })
})

describe('proposal_email', () => {
  it('emails through the core', async () => {
    m.email.mockResolvedValue({ ok: true, to: 'a@b.co' })
    expect(await proposalTools.proposal_email.run(ctx, { estimate_id: 'e1', to: 'a@b.co', cc: 'c@d.co' })).toEqual({ emailed: true, to: 'a@b.co' })
    expect(m.email).toHaveBeenCalledWith(ctx.db, 'u1', 'e1', { to: 'a@b.co', cc: 'c@d.co', message: '' })
  })
  it('throws the core message', async () => {
    m.email.mockResolvedValue({ ok: false, message: 'Create the link first.' })
    await expect(proposalTools.proposal_email.run(ctx, { estimate_id: 'e1', to: 'a@b.co' })).rejects.toThrow('Create the link first.')
  })
})

it('annotations', () => {
  expect(proposalTools.proposal_send.annotations).toMatchObject({ destructiveHint: true })
  expect(proposalTools.proposal_email.annotations).toMatchObject({ destructiveHint: true, openWorldHint: true })
})
