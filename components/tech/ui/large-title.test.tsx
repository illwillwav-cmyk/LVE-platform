import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LargeTitle, SECTION_LABEL } from '@/components/tech/ui/large-title'

describe('LargeTitle', () => {
  it('has one h1 with the title and the back link', () => {
    const html = renderToStaticMarkup(<LargeTitle title="Pull cable" eyebrow="J-1001" back={{ href: '/my', label: 'Today' }} />)
    expect(html.match(/<h1/g)).toHaveLength(1)
    expect(html).toMatch(/<h1[^>]*>Pull cable<\/h1>/)
    expect(html).toMatch(/<a[^>]*href="\/my"[^>]*>.*Today<\/a>/)
    expect(html).toContain('J-1001')
  })

  it('has no link without back', () => {
    expect(renderToStaticMarkup(<LargeTitle title="Today" />)).not.toContain('<a')
  })

  it('draws the eyebrow and section labels at 16 px at every width (Surface is touch too)', () => {
    expect(renderToStaticMarkup(<LargeTitle title="Today" eyebrow="Tuesday" />)).not.toContain('text-[13px]')
    expect(SECTION_LABEL).toContain('text-base')
    expect(SECTION_LABEL).toContain('uppercase')
  })
})
