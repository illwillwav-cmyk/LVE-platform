import { expect, it } from 'vitest'
import { priceLike } from './crew-text'

it('warns on amounts, per each or foot, cost and price words, and proposal links', () => {
  for (const t of ['$45', '£ 5', '4.50 ea', '1.20/ft', '2 /ft', 'cost plus', 'Pricing attached', '10 dollars', 'see https://x.netlify.app/p/abc123def'])
    expect(priceLike(t), t).toBe(true)
  expect(priceLike('Price Street')).toBe(true) // a street name warns too: warn only, accepted
})
it('does not warn on a plain quantity or a word that only starts like one', () => {
  for (const t of ['12 ea', 'Pull 12 drops', 'Costco run']) expect(priceLike(t), t).toBe(false)
})
