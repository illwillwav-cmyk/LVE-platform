import { describe, expect, it } from 'vitest'
import { escapeSnippet, hitHref, type SiteHit } from './site-search'

const hit = (kind: string, extra: Partial<SiteHit> = {}): SiteHit =>
  ({ kind, id: 'h1', title: 't', snippet: '', storage_path: null, rank: 1, url: null, ...extra })

describe('site search', () => {
  it('keeps only the match marks of a snippet as markup', () => {
    expect(escapeSnippet('the <b>IDF</b> <img src=x onerror=alert(1)> & co')).toBe('the <b>IDF</b> &lt;img src=x onerror=alert(1)&gt; &amp; co')
  })
  it('links a hit to the tech job tabs or the office site tabs', () => {
    expect(hitHref(hit('note'), { propertyId: 'p', jobId: 'j' })).toBe('/my/jobs/j?view=site#note-h1')
    expect(hitHref(hit('jobber_note'), { propertyId: 'p' })).toBe('/sites/p?tab=notes#note-h1')
    expect(hitHref(hit('device'), { propertyId: 'p', jobId: 'j' })).toBe('/my/jobs/j?view=devices')
    expect(hitHref(hit('device'), { propertyId: 'p' })).toBe('/sites/p?tab=devices&device=h1')
    expect(hitHref(hit('file', { storage_path: 's', url: 'https://signed' }), { propertyId: 'p' })).toBe('https://signed')
  })
})
