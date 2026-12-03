// Crew-safe, no imports: the vault's words, the password generator and the note flagger. Secrets never pass through
// here into a cache: screens keep a revealed value in component state only (see lib/offline-cache.ts NEVER_PERSIST).

export const LOGIN_KINDS = [
  { id: 'camera', label: 'Camera / NVR / recorder' },
  { id: 'access', label: 'Access control' },
  { id: 'intercom', label: 'Intercom' },
  { id: 'network', label: 'Network / Wi-Fi' },
  { id: 'portal', label: 'Customer portal / cloud' },
  { id: 'alarm', label: 'Alarm / door code' },
  { id: 'other', label: 'Other' },
] as const
export type LoginKind = (typeof LOGIN_KINDS)[number]['id']
export const kindLabel = (k: string) => LOGIN_KINDS.find((x) => x.id === k)?.label ?? 'Other'
export const isLoginKind = (k: unknown): k is LoginKind => LOGIN_KINDS.some((x) => x.id === k)

/** A login as the list shows it: never the password or notes. */
export type VaultLogin = {
  id: string; propertyId: string; deviceId: string | null; deviceLabel: string; kind: LoginKind; name: string
  username: string; url: string; hasNotes: boolean; updatedBy: string; updatedAt: string
}
/** A note Review notes shows: its text (the office can read it anyway), the lines that look secret, a first guess. */
export type FlaggedNote = {
  kind: 'site' | 'jobber'; id: string; propertyId: string | null; site: string; sites: { id: string; label: string }[]
  author: string; createdAt: string; jobNumber: number | null; body: string; lines: number[]
  guess: { kind: LoginKind; name: string; username: string; secret: string }
}
export type VaultStatus = { ready: boolean; unlockedUntil: number | null; passkeys: number; passwordOk: boolean }

export const REVEAL_SECONDS = 30

/** Every sign-out calls this first: the unlock cookie is httpOnly, so only the server can clear it. */
export const lockVault = () => fetch('/api/vault/lock', { method: 'POST' }).then(() => undefined, () => undefined)
export const VAULT_NOT_READY = 'Vault not set up yet'
export const ADD_DEVICE_REFUSED = 'Set up this device from a phone you already use for LVE, or ask the office to remove your old devices.'

// No look-alikes (0/O, 1/l/I), so it can be read off a screen and typed into a camera's web page.
const LOWER = 'abcdefghjkmnpqrstuvwxyz'
const UPPER = 'ABCDEFGHJKMNPQRSTUVWXYZ'
const DIGITS = '23456789'
const SYMBOLS = '!#%+-=?@_'

function pick(set: string, rand: (n: number) => number) {
  return set[rand(set.length)]
}
const cryptoRand = (n: number) => {
  // rejection sampling: no bias toward the first characters
  const max = Math.floor(0x100000000 / n) * n
  const buf = new Uint32Array(1)
  do crypto.getRandomValues(buf)
  while (buf[0] >= max)
  return buf[0] % n
}

/** At least one of each class; 16 characters is about 98 bits. */
export function generatePassword(length = 16, symbols = true, rand = cryptoRand): string {
  const sets = symbols ? [LOWER, UPPER, DIGITS, SYMBOLS] : [LOWER, UPPER, DIGITS]
  const all = sets.join('')
  const chars = sets.map((s) => pick(s, rand))
  while (chars.length < Math.max(length, sets.length)) chars.push(pick(all, rand))
  for (let i = chars.length - 1; i > 0; i--) {
    const j = rand(i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}

/** A rough strength word for the form: length and character classes, with common words and repeats marked down. */
export function passwordStrength(pw: string): 'Empty' | 'Weak' | 'Fair' | 'Strong' {
  if (!pw) return 'Empty'
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length
  if (/^(password|admin|12345|1111|0000|qwerty)/i.test(pw) || /^(.)\1+$/.test(pw) || pw.length < 8) return 'Weak'
  if (pw.length >= 14 && classes >= 3) return 'Strong'
  return pw.length >= 10 && classes >= 2 ? 'Fair' : 'Weak'
}

// ---- Jobber and site notes that look like they hold a password ----

const KEYWORD = String.raw`(?:pass(?:word|wd|code|phrase)?|pwd|pw|pin|combo|combination|lock\s?box|wpa2?|wi-?fi\s+(?:key|password|pw))`
const RULES: RegExp[] = [
  new RegExp(String.raw`\b${KEYWORD}\b\s*(?:is|[:=#-])?\s*\S+`, 'i'), // "pw: Abc123", "password is hunter2", "lockbox 4411"
  /\b(?:gate|door|alarm|garage|entry|access|keypad|building|code)\s*(?:code)?\s*(?:is|[:#=-])?\s*#?\d{3,}/i, // "Gate code 1234", "code #9876"
  /\b(?:user(?:name)?|login|u)\s*[:=]?\s*\S+\s*[/|,]\s*(?:pass(?:word)?|pw|p)?\s*[:=]?\s*\S+/i, // "user/pass admin/Abc", "u: x, p: y"
  /\b(?:admin|root|installer|supervisor)\s*\/\s*\S+/i, // "admin/12345"
]

/** Indexes of the lines of a note that look like a password, code or login. */
export function secretLines(body: string): number[] {
  return body.split('\n').flatMap((line, i) => (RULES.some((r) => r.test(line)) ? [i] : []))
}

/** The note without those lines (and without the blank lines they leave at the ends). */
export function removeLines(body: string, lines: number[]): string {
  const drop = new Set(lines)
  return body.split('\n').filter((_, i) => !drop.has(i)).join('\n').replace(/^\s*\n+|\n+\s*$/g, '').trim()
}

/** A first guess for the Move to vault form, every field editable there. */
export function guessLogin(lines: string[]): { kind: LoginKind; name: string; username: string; secret: string } {
  const text = lines.join(' ')
  const kind: LoginKind =
    /\b(gate|door|alarm|garage|lock\s?box|keypad|entry)\b/i.test(text) ? 'alarm'
    : /\b(wi-?fi|ssid|wpa|router|switch|network)\b/i.test(text) ? 'network'
    : /\b(camera|nvr|dvr|recorder|cctv)\b/i.test(text) ? 'camera'
    : /\b(reader|access|controller|panel)\b/i.test(text) ? 'access'
    : /\b(intercom|2n|aiphone)\b/i.test(text) ? 'intercom'
    : 'other'
  const userPass = text.match(/\b(?:user(?:name)?|login|u)\s*[:=]?\s*(\S+?)\s*[/|,]\s*(?:pass(?:word)?|pw|p)?\s*[:=]?\s*(\S+)/i)
    ?? text.match(/\b(admin|root|installer|supervisor)\s*\/\s*(\S+)/i)
  const code = text.match(/\b(?:code)\s*(?:is|[:#=-])?\s*#?(\d{3,})/i) ?? text.match(/\b(?:gate|door|alarm|garage|entry|keypad)\s*(?:is|[:#=-])?\s*#?(\d{3,})/i)
  const keyword = text.match(new RegExp(String.raw`\b${KEYWORD}\b\s*(?:is|[:=#-])?\s*(\S+)`, 'i'))
  const secret = (userPass?.[2] ?? code?.[1] ?? keyword?.[1] ?? '').replace(/[.,;]$/, '')
  const label = text.match(/\b(gate|door|alarm|garage|lock\s?box|keypad|wi-?fi|nvr|dvr|camera|router)\b/i)?.[1]
  const name = label ? `${label[0].toUpperCase()}${label.slice(1).toLowerCase()} ${kind === 'alarm' ? 'code' : 'login'}` : 'Login from note'
  return { kind, name, username: userPass?.[1] ?? '', secret }
}

const DEVICE_NAMES = ['iPhone', 'iPad', 'Android phone', 'Android tablet', 'Mac', 'Windows PC', 'Chromebook', 'Linux computer', 'This device']
/** The bell's code for a device name (notifications.detail allows a-z and _ only): 'Android phone' → 'android_phone'. */
export const deviceCode = (name: string) => name.toLowerCase().replace(/[^a-z]+/g, '_')
export const deviceFromCode = (code: string) => DEVICE_NAMES.find((n) => deviceCode(n) === code) ?? 'a new device'

/** A short name for the device a passkey was registered on, from its user agent. */
export function deviceNameFrom(ua: string): string {
  if (/iPhone/.test(ua)) return 'iPhone'
  if (/iPad/.test(ua)) return 'iPad'
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android phone' : 'Android tablet'
  if (/Macintosh|Mac OS X/.test(ua)) return 'Mac'
  if (/Windows/.test(ua)) return 'Windows PC'
  if (/CrOS/.test(ua)) return 'Chromebook'
  if (/Linux/.test(ua)) return 'Linux computer'
  return 'This device'
}

export const ACTION_LABELS: Record<string, string> = {
  reveal: 'Revealed', copy: 'Copied', create: 'Added', update: 'Edited (same password)', delete: 'Deleted', move_from_note: 'Moved from a note',
  update_secret: 'Changed the password', dismiss_note: 'Not a password (note)', mark_changed: 'Marked changed',
  device_added: 'Set up Face ID / fingerprint', device_removed: 'Device removed', unlock: 'Unlocked with Face ID / fingerprint',
  password_check: 'Unlocked with the LVE password', password_failed: 'Wrong password at the check',
  password_attempt: 'Tried the LVE password', list_logins: 'Opened the logins list', review_notes: 'Opened Review notes',
}

export type LoginFields = { kind: LoginKind; name: string; username: string; url: string; secret: string; notes: string }

/** The login form's fields from a request body, or the reason they can't be saved. */
export function readLoginFields(b: Record<string, unknown>): LoginFields | string {
  const s = (k: string) => (typeof b[k] === 'string' ? (b[k] as string) : '')
  const f = { kind: b.kind, name: s('name').trim(), username: s('username').trim(), url: s('url').trim(), secret: s('secret'), notes: s('notes') }
  if (!isLoginKind(f.kind)) return 'Pick a type.'
  if (!f.name) return 'Give the login a name.'
  if (f.name.length > 200 || f.username.length > 200) return 'The name and username can be at most 200 characters.'
  if (f.url.length > 500) return 'The URL or IP can be at most 500 characters.'
  if (!f.secret) return 'Enter the password or code.'
  if (f.secret.length > 1000 || f.notes.length > 5000) return 'That password or note is too long.'
  return f as LoginFields
}
