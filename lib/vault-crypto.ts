// Server only (the vault's routes): AES-256-GCM for login secrets, and HMAC-signed short-lived tokens, all keyed from
// LVE_VAULT_KEY. Nothing here logs or returns a key, and error messages never carry a secret.
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto'

export type VaultKeys = { currentId: string; keys: Map<string, Buffer>; macKey: Buffer }
export type Sealed = { ciphertext: Buffer; nonce: Buffer; keyId: string }

const KEY_ID = /^[A-Za-z0-9_-]{1,40}$/

function oneKey(b64: string | undefined, id: string | undefined): [string, Buffer] | null {
  if (!b64 || !id || !KEY_ID.test(id)) return null
  const key = Buffer.from(b64.trim(), 'base64')
  return key.length === 32 ? [id, key] : null
}

/** The vault keys from the environment, or null when the vault is not set up: LVE_VAULT_KEY (32 bytes of base64),
 *  LVE_VAULT_KEY_ID and LVE_VAULT_MAC_KEY (32 bytes of base64) are all required. LVE_VAULT_PREVIOUS_KEY / _ID let a
 *  server still read logins saved under the key before a rotation. */
export function readVaultKeys(env: Record<string, string | undefined> = process.env): VaultKeys | null {
  const current = oneKey(env.LVE_VAULT_KEY, env.LVE_VAULT_KEY_ID)
  if (!current) return null
  const keys = new Map([current])
  const previous = oneKey(env.LVE_VAULT_PREVIOUS_KEY, env.LVE_VAULT_PREVIOUS_KEY_ID)
  if (previous && previous[0] !== current[0]) keys.set(...previous)
  // The note hashes must outlive a rotation of the encryption key, so they have their own key, which never changes.
  const mac = oneKey(env.LVE_VAULT_MAC_KEY, 'mac')
  if (!mac) return null
  return { currentId: current[0], keys, macKey: mac[1] }
}

export class VaultKeyMissing extends Error {
  constructor(keyId: string) {
    super(`This was saved with vault key ${keyId}, which this server does not have.`)
    this.name = 'VaultKeyMissing'
  }
}

/** Encrypts with the current key. The AAD names the row and field, so a ciphertext copied onto another row fails. */
export function seal(vk: VaultKeys, plaintext: string, aad: string): Sealed {
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', vk.keys.get(vk.currentId)!, nonce)
  cipher.setAAD(Buffer.from(aad, 'utf8'))
  const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  return { ciphertext: Buffer.concat([body, cipher.getAuthTag()]), nonce, keyId: vk.currentId }
}

/** Decrypts, or throws: an unknown key id (VaultKeyMissing) or any change to the ciphertext, nonce or AAD (GCM tag). */
export function open(vk: VaultKeys, s: Sealed, aad: string): string {
  const key = vk.keys.get(s.keyId)
  if (!key) throw new VaultKeyMissing(s.keyId)
  if (s.nonce.length !== 12 || s.ciphertext.length < 16) throw new Error('Stored value is damaged.')
  const decipher = createDecipheriv('aes-256-gcm', key, s.nonce)
  decipher.setAAD(Buffer.from(aad, 'utf8'))
  decipher.setAuthTag(s.ciphertext.subarray(s.ciphertext.length - 16))
  try {
    return Buffer.concat([decipher.update(s.ciphertext.subarray(0, s.ciphertext.length - 16)), decipher.final()]).toString('utf8')
  } catch {
    throw new Error('Stored value is damaged or was changed.')
  }
}

export const loginAad = (credentialId: string, field: 'secret' | 'notes') => `site_credentials:${credentialId}:${field}`
export const noteAad = (kind: string, noteId: string) => `note:${kind}:${noteId}`

// A separate key per purpose, derived from the current vault key, so a token can never be read as another kind.
function subkey(vk: VaultKeys, purpose: string): Buffer {
  return Buffer.from(hkdfSync('sha256', vk.keys.get(vk.currentId)!, Buffer.alloc(0), `lve-vault-${purpose}-v1`, 32))
}

/** Keyed hash of a note's text (never a plain hash: a database copy would give away short codes by guessing). Keyed
 *  from LVE_VAULT_MAC_KEY. */
export function noteMac(vk: VaultKeys, body: string): string {
  const key = Buffer.from(hkdfSync('sha256', vk.macKey, Buffer.alloc(0), 'lve-vault-note-mac-v1', 32))
  return createHmac('sha256', key).update(body, 'utf8').digest('hex')
}

/** The same for one line of a note, as moved out of it (spaces at the ends ignored). */
export const lineMac = (vk: VaultKeys, line: string) => noteMac(vk, `line:${line.trim()}`)

/** Takes out of a note every line whose hash is in `macs` (lines moved to the vault that came back). */
export function stripLines(vk: VaultKeys, body: string, macs: Set<string>): string {
  const lines = body.split('\n')
  const kept = lines.filter((l) => !l.trim() || !macs.has(lineMac(vk, l)))
  return kept.length === lines.length ? body : kept.join('\n').replace(/^\s*\n+|\n+\s*$/g, '').trim()
}

/** `<payload>.<hmac>`, base64url. The payload must carry `exp` (ms since epoch). */
export function signToken(vk: VaultKeys, purpose: string, payload: { exp: number } & Record<string, unknown>): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const mac = createHmac('sha256', subkey(vk, purpose)).update(body).digest('base64url')
  return `${body}.${mac}`
}

/** The payload of a token this server signed for this purpose and that has not expired; otherwise null. */
export function readToken<T extends { exp: number }>(vk: VaultKeys, purpose: string, token: string | undefined, now = Date.now()): T | null {
  if (!token) return null
  const [body, mac, extra] = token.split('.')
  if (!body || !mac || extra !== undefined) return null
  const want = createHmac('sha256', subkey(vk, purpose)).update(body).digest()
  const got = Buffer.from(mac, 'base64url')
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T
    return typeof payload.exp === 'number' && payload.exp > now ? payload : null
  } catch {
    return null
  }
}

// PostgREST sends and takes bytea as '\x<hex>'.
export const toPg = (b: Buffer) => `\\x${b.toString('hex')}`
export const fromPg = (s: string) => Buffer.from(s.startsWith('\\x') ? s.slice(2) : s, 'hex')

/** Key rotation: the same value under the current key (scripts/vault-rekey.mjs). Throws like open() if it can't read it. */
export function reseal(vk: VaultKeys, s: Sealed, aad: string): Sealed {
  return seal(vk, open(vk, s, aad), aad)
}
