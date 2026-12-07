import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ProfitTable } from './profit-table'

describe('ProfitTable', () => {
  const html = renderToStaticMarkup(<ProfitTable jobs={[]} costs={new Map()} finished={new Map()} now={new Date()} days={null} onDays={() => {}} />)
  it('the window is one Segmented group whose All button is pressed', () => {
    expect(html).toMatch(/role="group" aria-label="Finished in"/)
    expect(html).toMatch(/<button type="button" aria-pressed="true"[^>]*>All<\/button>/)
  })
  it('the table sits in a Studio card titled Profit, with the window in its bar', () => {
    expect(html).toMatch(/<section aria-labelledby="[^"]+" class="[^"]*rounded-\[12px\][^"]*"><div[^>]*><h2[^>]*>Profit<\/h2>.*aria-label="Finished in".*<div class="overflow-x-auto"><table/)
  })
})
