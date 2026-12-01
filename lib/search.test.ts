import { expect, test } from 'vitest'
import { matchesAll } from './search'

test('matchesAll', () => {
  expect(matchesAll(['Arizona Gold', 'a@x.test'], 'gold arizona')).toBe(true)
  expect(matchesAll(['Arizona Gold'], 'gold mesa')).toBe(false)
  expect(matchesAll(['Arizona Gold'], '  ')).toBe(true)
  expect(matchesAll([null, 'A@X.test'], 'a@x')).toBe(true)
})
