import { describe, expect, it } from 'vitest'
import { redirectLabel, safeNext } from './safe-next'

describe('safeNext', () => {
  it('keeps a local path with its query', () => {
    expect(safeNext('/oauth/consent?authorization_id=x')).toBe('/oauth/consent?authorization_id=x')
  })
  it.each(['https://evil.com', '//evil.com', '/\\evil.com', '/\t/evil.com', '/\n/evil.com', '/\r\\evil.com', 'evil', '', null, undefined, ['/a', '/b'], 7])('refuses %s', (v) => {
    expect(safeNext(v)).toBeNull()
  })
  it('keeps an encoded tab, which is a local path', () => {
    expect(safeNext('/%09/evil.com')).toBe('/%09/evil.com')
  })
})

describe('redirectLabel', () => {
  it('shows scheme and host, so a custom scheme is visible', () => {
    expect(redirectLabel('https://claude.ai/api/mcp/auth_callback?x=1')).toBe('https://claude.ai')
    expect(redirectLabel('cursor://anysphere.cursor-retrieval/oauth/callback')).toBe('cursor://anysphere.cursor-retrieval')
  })
  it('falls back to the whole redirect when there is no host or it does not parse', () => {
    expect(redirectLabel('myapp:/callback')).toBe('myapp:/callback')
    expect(redirectLabel('not a url')).toBe('not a url')
  })
})
