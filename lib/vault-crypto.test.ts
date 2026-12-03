import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { fromPg, lineMac, loginAad, noteMac, open, readToken, readVaultKeys, reseal, seal, signToken, stripLines, toPg, VaultKeyMissing } from './vault-crypto'

// A throwaway key made here for each run; never a real one, never printed.
const MAC = randomBytes(32).toString('base64')
const env = (id = '1', key = randomBytes(32).toString('base64')) => ({ LVE_VAULT_KEY: key, LVE_VAULT_KEY_ID: id, LVE_VAULT_MAC_KEY: MAC })
const MADE_UP = 'made-up Pa55word!'

describe('vault keys', () => {
  it('is not set up without a key, with a key of the wrong size, or with a bad key id', () => {
    expect(readVaultKeys({})).toBeNull()
    expect(readVaultKeys({ ...env(), LVE_VAULT_MAC_KEY: undefined })).toBeNull()   // the MAC key is required too
    expect(readVaultKeys({ ...env(), LVE_VAULT_MAC_KEY: randomBytes(16).toString('base64') })).toBeNull()
    expect(readVaultKeys({ ...env(), LVE_VAULT_KEY: randomBytes(16).toString('base64') })).toBeNull()
    expect(readVaultKeys({ ...env(), LVE_VAULT_KEY_ID: undefined })).toBeNull()
    expect(readVaultKeys(env('has space'))).toBeNull()
    expect(readVaultKeys(env('1'))?.currentId).toBe('1')
  })
})

describe('AES-256-GCM', () => {
  const vk = readVaultKeys(env())!
  const aad = loginAad('11111111-1111-1111-1111-111111111111', 'secret')

  it('round-trips, with a new nonce each time and no plaintext in the ciphertext', () => {
    const a = seal(vk, MADE_UP, aad)
    const b = seal(vk, MADE_UP, aad)
    expect(open(vk, a, aad)).toBe(MADE_UP)
    expect(a.nonce.equals(b.nonce)).toBe(false)
    expect(a.ciphertext.includes(Buffer.from(MADE_UP))).toBe(false)
    expect(a.keyId).toBe('1')
    expect(open(vk, { ...a, ciphertext: fromPg(toPg(a.ciphertext)), nonce: fromPg(toPg(a.nonce)) }, aad)).toBe(MADE_UP)
    expect(open(vk, seal(vk, '', aad), aad)).toBe('')
  })

  it('refuses any change: a flipped bit, the tag, the nonce, or another row\'s AAD', () => {
    const s = seal(vk, MADE_UP, aad)
    const flip = (b: Buffer, i: number) => { const c = Buffer.from(b); c[i] ^= 1; return c }
    expect(() => open(vk, { ...s, ciphertext: flip(s.ciphertext, 0) }, aad)).toThrow('damaged')
    expect(() => open(vk, { ...s, ciphertext: flip(s.ciphertext, s.ciphertext.length - 1) }, aad)).toThrow('damaged')
    expect(() => open(vk, { ...s, nonce: flip(s.nonce, 3) }, aad)).toThrow('damaged')
    expect(() => open(vk, s, loginAad('22222222-2222-2222-2222-222222222222', 'secret'))).toThrow('damaged')
    expect(() => open(vk, s, loginAad('11111111-1111-1111-1111-111111111111', 'notes'))).toThrow('damaged')
    expect(() => open(readVaultKeys(env())!, s, aad)).toThrow('damaged')   // same id, different key
  })

  it('never puts the value in an error message', () => {
    const s = seal(vk, MADE_UP, aad)
    try { open(vk, { ...s, ciphertext: Buffer.alloc(s.ciphertext.length) }, aad) } catch (e) {
      expect(String(e)).not.toContain(MADE_UP)
    }
  })
})

describe('key ids and rotation', () => {
  const oldKey = randomBytes(32).toString('base64')
  const before = readVaultKeys(env('1', oldKey))!
  const saved = seal(before, MADE_UP, 'x')

  it('reads a value saved under the previous key, and saves under the new one', () => {
    const after = readVaultKeys({ ...env('2'), LVE_VAULT_PREVIOUS_KEY: oldKey, LVE_VAULT_PREVIOUS_KEY_ID: '1' })!
    expect(open(after, saved, 'x')).toBe(MADE_UP)
    expect(seal(after, MADE_UP, 'x').keyId).toBe('2')
  })

  it('names a key id it does not hold', () => {
    const other = readVaultKeys(env('2'))!
    expect(() => open(other, saved, 'x')).toThrow(VaultKeyMissing)
    expect(() => open(other, saved, 'x')).toThrow('vault key 1')
  })
})

describe('signed tokens', () => {
  const vk = readVaultKeys(env())!
  const exp = Date.now() + 60_000

  it('reads back what it signed for that purpose, until it expires', () => {
    const t = signToken(vk, 'unlock', { u: 'a', exp })
    expect(readToken(vk, 'unlock', t)).toMatchObject({ u: 'a' })
    expect(readToken(vk, 'challenge', t)).toBeNull()
    expect(readToken(vk, 'unlock', t, exp + 1)).toBeNull()
    expect(readToken(readVaultKeys(env())!, 'unlock', t)).toBeNull()
  })

  it('refuses a changed payload or signature', () => {
    const [body, mac] = signToken(vk, 'unlock', { u: 'a', exp }).split('.')
    const forged = Buffer.from(JSON.stringify({ u: 'b', exp })).toString('base64url')
    expect(readToken(vk, 'unlock', `${forged}.${mac}`)).toBeNull()
    expect(readToken(vk, 'unlock', `${body}.${mac.slice(0, -2)}AA`)).toBeNull()
    expect(readToken(vk, 'unlock', `${body}.${mac}.x`)).toBeNull()
    expect(readToken(vk, 'unlock', undefined)).toBeNull()
  })

  it('keys the note hash: the same text under another key gives another hash', () => {
    expect(noteMac(vk, 'Gate code 0000')).toMatch(/^[0-9a-f]{64}$/)
    expect(noteMac(vk, 'Gate code 0000')).toBe(noteMac(vk, 'Gate code 0000'))
    expect(noteMac(readVaultKeys({ ...env(), LVE_VAULT_MAC_KEY: randomBytes(32).toString('base64') })!, 'Gate code 0000')).not.toBe(noteMac(vk, 'Gate code 0000'))
  })
})

describe('rotation script helper', () => {
  it('re-encrypts a value saved under the previous key under the new one', () => {
    const oldKey = randomBytes(32).toString('base64')
    const saved = seal(readVaultKeys(env('1', oldKey))!, MADE_UP, 'a')
    const both = readVaultKeys({ ...env('2'), LVE_VAULT_PREVIOUS_KEY: oldKey, LVE_VAULT_PREVIOUS_KEY_ID: '1' })!
    const moved = reseal(both, saved, 'a')
    expect(moved.keyId).toBe('2')
    expect(open(readVaultKeys({ ...env('2', [...both.keys.entries()].find(([id]) => id === '2')![1].toString('base64')) })!, moved, 'a')).toBe(MADE_UP)
    expect(() => reseal(both, saved, 'b')).toThrow('damaged')
  })
})

describe('note hash key', () => {
  it('keys the hashes with LVE_VAULT_MAC_KEY, so a new encryption key does not change them', () => {
    const mac = randomBytes(32).toString('base64')
    const a = readVaultKeys({ ...env('1'), LVE_VAULT_MAC_KEY: mac })!
    const b = readVaultKeys({ ...env('2'), LVE_VAULT_MAC_KEY: mac })!
    expect(noteMac(a, 'Gate code 0000')).toBe(noteMac(b, 'Gate code 0000'))
    // another MAC key gives other hashes
    expect(noteMac(a, 'x')).not.toBe(noteMac(readVaultKeys({ ...env('1'), LVE_VAULT_MAC_KEY: randomBytes(32).toString('base64') })!, 'x'))
  })
})

describe('Jobber re-strip', () => {
  const vk = readVaultKeys(env())!
  const moved = new Set([lineMac(vk, 'Gate code 4321'), lineMac(vk, 'NVR admin/Fake99')])
  it('takes moved lines out again when an import brings them back, and nothing else', () => {
    expect(stripLines(vk, 'Park in back\nGate code 4321\nAsk for Pat', moved)).toBe('Park in back\nAsk for Pat')
    expect(stripLines(vk, '  Gate code 4321  \nPark in back', moved)).toBe('Park in back')
    expect(stripLines(vk, 'Gate code 4322\nPark in back', moved)).toBe('Gate code 4322\nPark in back')
    expect(stripLines(vk, 'NVR admin/Fake99', moved)).toBe('')
    const unchanged = 'Park in back\n\nAsk for Pat'
    expect(stripLines(vk, unchanged, moved)).toBe(unchanged)
  })
  it('needs the key: another key\'s hashes match nothing', () => {
    expect(stripLines(readVaultKeys({ ...env(), LVE_VAULT_MAC_KEY: randomBytes(32).toString('base64') })!, 'Gate code 4321', moved)).toBe('Gate code 4321')
  })
})
