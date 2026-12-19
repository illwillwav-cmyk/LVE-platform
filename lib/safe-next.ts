/** A `next` value that is a path on this site, or null: never another site (`//host`, `/\host`, `https://…`, or a
 *  tab/newline inside, which URL parsers strip so `/\t/evil.com` would become `//evil.com`). */
export function safeNext(next: unknown): string | null {
  // ?next=a&next=b arrives as an array
  if (typeof next !== 'string' || !next || !next.startsWith('/') || next.startsWith('//') || /[\x00-\x1f\\]/.test(next)) return null
  try {
    return new URL(next, 'http://x').origin === 'http://x' ? next : null
  } catch {
    return null
  }
}

/** Where an OAuth app will send the person, for the consent page: scheme://host, else the whole redirect. Never throws. */
export function redirectLabel(uri: string): string {
  try {
    const u = new URL(uri)
    return u.host ? `${u.protocol}//${u.host}` : uri
  } catch {
    return uri
  }
}
