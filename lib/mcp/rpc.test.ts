/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from 'vitest'
import { handleRpc, scrubText, scrubTokens, type Tool } from './rpc'
import type { McpCtx } from './session'

const ctx = {} as McpCtx
const tools: Record<string, Tool> = {
  hello: { description: 'hi', inputSchema: { type: 'object' }, run: async () => ({ a: 1, token: 'x', n: [{ token: 'y', ok: true }] }) },
  boom: { description: 'bad', inputSchema: { type: 'object' }, run: async () => { throw new Error('nope') } },
  leak: { description: 'leaky error', inputSchema: { type: 'object' }, run: async () => { throw new Error('invalid input syntax for type integer: "q8Zk3_Tf9-xY2mN7pL0aB4cD6eF1gH5jK8lM2nP4rS6"') } },
}
const call = (method: string, params?: unknown) => handleRpc({ jsonrpc: '2.0', id: 1, method, params }, ctx, tools) as Promise<Record<string, any>>

describe('handleRpc', () => {
  it('initialize echoes a supported version', async () => {
    const r = await call('initialize', { protocolVersion: '2025-03-26' })
    expect(r.result.protocolVersion).toBe('2025-03-26')
    expect(r.result.capabilities.tools).toBeDefined()
    expect(typeof r.result.instructions).toBe('string')
  })
  it('initialize picks 2025-06-18 for unknown', async () => {
    expect((await call('initialize', { protocolVersion: '1999' })).result.protocolVersion).toBe('2025-06-18')
  })
  it('tools/list', async () => {
    const r = await call('tools/list')
    expect(r.result.tools.map((t: any) => t.name)).toEqual(['hello', 'boom', 'leak'])
    expect(r.result.tools[0].inputSchema).toEqual({ type: 'object' })
  })
  it('tools/call scrubs tokens', async () => {
    const r = await call('tools/call', { name: 'hello', arguments: {} })
    const text = r.result.content[0].text
    expect(text).not.toContain('token')
    expect(JSON.parse(text)).toEqual({ a: 1, n: [{ ok: true }] })
  })
  it('unknown tool -32602', async () => {
    expect((await call('tools/call', { name: 'zzz' })).error.code).toBe(-32602)
  })
  it('throwing tool -> isError', async () => {
    const r = await call('tools/call', { name: 'boom', arguments: {} })
    expect(r.result).toEqual({ isError: true, content: [{ type: 'text', text: 'nope' }] })
  })
  it('notification -> null', async () => {
    expect(await handleRpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, ctx, tools)).toBeNull()
  })
  it('ping', async () => { expect((await call('ping')).result).toEqual({}) })
  it('unknown method -32601', async () => { expect((await call('foo')).error.code).toBe(-32601) })
})

describe('scrubText', () => {
  it('a throwing tool never echoes a token', async () => {
    const r = await call('tools/call', { name: 'leak', arguments: {} })
    expect(r.result.isError).toBe(true)
    expect(r.result.content[0].text).not.toContain('q8Zk3')
    expect(r.result.content[0].text).toContain('invalid input syntax for type integer')
  })
  it('strips public links and token-like runs, keeps ids and plain names', () => {
    const id = '3f2a9c1e-7b4d-4e8a-9f0c-1d2e3f4a5b6c'
    expect(scrubText('see https://lve.app/p/abcDEF123 now')).toBe('see https://lve.app[link hidden] now')
    expect(scrubText('rfi at /r/xyz789?x=1.')).toBe('rfi at [link hidden]')
    expect(scrubText('hex 0123456789abcdef0123456789abcdef end')).toBe('hex [hidden] end')
    expect(scrubText(`row ${id} violates estimate_lines_section_id_fkey`)).toBe(`row ${id} violates estimate_lines_section_id_fkey`)
  })
})

describe('scrubTokens', () => {
  it('removes token at any depth', () => {
    expect(scrubTokens({ token: 1, a: [{ token: 2, b: { token: 3, c: 1 } }] })).toEqual({ a: [{ b: { c: 1 } }] })
  })
})
