import { describe, expect, it } from 'vitest'
import { CHOICE_PRESETS, COMMON_QUESTIONS, OTHER_CHOICE, commonLines, distinctRecent, withNewIds } from './rfi-library'
import { rfiProblem } from './rfi'

describe('COMMON_QUESTIONS', () => {
  it('has the nine questions with the spec kinds', () => {
    expect(COMMON_QUESTIONS.map((c) => c.kind)).toEqual(['number', 'one', 'one', 'text', 'number', 'many', 'text', 'one', 'date'])
    expect(COMMON_QUESTIONS.filter((c) => c.kind === 'number').map((c) => c.unit)).toEqual(['in.', 'days'])
  })
  it('passes the builder checks', () => {
    const sections = [{ id: 's', title: '', questions: COMMON_QUESTIONS.map((c, i) => ({ ...withNewIds(c), id: `q${i}` })) }]
    expect(rfiProblem({ subject: 'S', sections })).toBeNull()
  })
})

it('presets and other', () => {
  expect(CHOICE_PRESETS.map((p) => p.label)).toEqual(['Yes / No / Need to discuss', 'Approved / Not approved / Need to discuss', 'Customer / ALV / By others'])
  expect(CHOICE_PRESETS.every((p) => p.choices.join(' / ') === p.label)).toBe(true)
  expect(OTHER_CHOICE).toBe('Other: ______')
})

it('commonLines names the customer', () => {
  const l = commonLines('Clover Foods IT'.replace(' IT', ''))
  expect(l).toHaveLength(5)
  expect(l[0].who).toBe('Clover Foods IT')
  expect(l[4].who).toBe('Clover Foods')
})

it('withNewIds copies with a fresh id', () => {
  const a = withNewIds(COMMON_QUESTIONS[1]); const b = withNewIds(COMMON_QUESTIONS[1])
  expect(a.id).not.toBe(b.id)
  a.choices.push('x')
  expect(COMMON_QUESTIONS[1].choices).toHaveLength(3)
})

it('distinctRecent keeps the first, case-insensitive, capped', () => {
  expect(distinctRecent(['A ', 'a', 'B', ' ', 'b', 'C'], (s) => s)).toEqual(['A ', 'B', 'C'])
  expect(distinctRecent(['a', 'b', 'c'], (s) => s, 2)).toEqual(['a', 'b'])
})
