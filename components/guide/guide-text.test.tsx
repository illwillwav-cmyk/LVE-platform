import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { GuideText } from './guide-text'

it('draws script as text', () => expect(renderToStaticMarkup(<GuideText text="<b>hi</b>" />)).toContain('&lt;b&gt;hi&lt;/b&gt;'))

it('a link opens in a new tab with no referrer', () => {
  const html = renderToStaticMarkup(<GuideText text={'- see https://x.test/a\n1. **done**'} />)
  expect(html).toContain('<a href="https://x.test/a" rel="noreferrer noopener" target="_blank"')
  expect(html).toContain('<ul'); expect(html).toContain('<ol'); expect(html).toContain('<strong>done</strong>')
})
