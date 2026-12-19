import { describe, expect, it } from 'vitest'
import { GUIDE, INSTRUCTIONS, guideTool } from './guide'
import type { McpCtx } from './session'

const ctx = {} as McpCtx
const all = Object.values(GUIDE).join('\n')

describe('guide', () => {
  it('names every smart tool', () => {
    for (const t of ['catalog_search', 'estimate_get', 'estimate_add_item', 'estimate_add_assembly', 'proposal_send', 'proposal_email', 'estimate_accept_to_job', 'change_order_approve', 'scope_to_tasks']) expect(all).toContain(t)
  })
  it('covers units and the crew rule', () => {
    expect(GUIDE.money_units).toContain('cents')
    expect(GUIDE.money_units).toContain('basis points')
    expect(GUIDE.rules).toContain('crew')
    expect(GUIDE.rules).toContain('prices')
    expect(GUIDE.rules).toContain('restore_record { p_kind, p_id }')
    expect(GUIDE.rules).toContain('trash_list')
    expect(GUIDE.rules).toContain('create_job -> estimate_accept_to_job')
    expect(GUIDE.rules).toContain('publish_project_proposal -> proposal_send')
  })
  it('keeps each topic within 60 lines and never mentions link tokens', () => {
    for (const v of Object.values(GUIDE)) expect(v.split('\n').length).toBeLessThanOrEqual(60)
    expect(all).not.toMatch(/\/p\/|\/r\//)
  })
  it('instructions point at lve_guide and cents', () => {
    expect(INSTRUCTIONS).toContain('lve_guide')
    expect(INSTRUCTIONS).toContain('cents')
    expect(INSTRUCTIONS).toContain('catalog_search and ask the person which pricing')
  })
  it('lve_guide returns overview + topics, a topic, or throws listing topics', async () => {
    const first = (await guideTool.run(ctx, {})) as { guide: string; topics: string[] }
    expect(first.guide).toBe(GUIDE.overview)
    expect(first.topics).toEqual(Object.keys(GUIDE))
    expect(await guideTool.run(ctx, { topic: 'jobs' })).toBe(GUIDE.jobs)
    await expect(guideTool.run(ctx, { topic: 'nope' })).rejects.toThrow(/overview.*rules/)
    expect(guideTool.annotations).toMatchObject({ readOnlyHint: true })
  })
})
