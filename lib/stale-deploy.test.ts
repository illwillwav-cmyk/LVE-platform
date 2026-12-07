import { describe, expect, it } from 'vitest'
import { isStaleDeployError } from '@/lib/stale-deploy'

describe('isStaleDeployError', () => {
  it('spots the message Next gives for an action from an older deploy', () => {
    expect(isStaleDeployError(new Error('Server Action "00729dda63ca4fa76bec467f93e0b1aec4c2cf471e" was not found on the server. Read more: https://nextjs.org/docs/messages/failed-to-find-server-action'))).toBe(true)
    expect(isStaleDeployError(new Error('Failed to find Server Action "abc". This request might be from an older or newer deployment.'))).toBe(true)
  })
  it('leaves other errors alone', () => {
    expect(isStaleDeployError(new Error('Profile lookup failed: timeout'))).toBe(false)
    expect(isStaleDeployError(null)).toBe(false)
  })
})
