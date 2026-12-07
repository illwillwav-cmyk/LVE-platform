import { describe, expect, it } from 'vitest'
import { hitMark, MAX_MARKS, moveMark, parseMarkup, type Mark } from './walk-markup'

const red = '#ef4444'
const box: Mark = { kind: 'box', color: red, thick: false, points: [[0.1, 0.1], [0.5, 0.5]] }
const pen: Mark = { kind: 'pen', color: red, thick: true, points: [[0.6, 0.6], [0.7, 0.7], [0.8, 0.6]] }

describe('parseMarkup', () => {
  it('keeps good marks and drops malformed ones', () => {
    const marks = parseMarkup([
      box,
      pen,
      { kind: 'text', color: red, points: [[0.2, 0.2]], text: '  IDF here ' },
      { kind: 'star', color: red, points: [[0, 0], [1, 1]] },          // unknown tool
      { kind: 'box', color: '#ff00ff', points: [[0, 0], [1, 1]] },     // not one of the colours
      { kind: 'box', color: red, points: [[0, 0], [1.5, 1]] },         // off the photo
      { kind: 'arrow', color: red, points: [[0, 0]] },                 // one point
      { kind: 'text', color: red, points: [[0.2, 0.2]], text: '   ' }, // no words
      null,
      'box',
    ])
    expect(marks).toEqual([box, pen, { kind: 'text', color: red, thick: false, points: [[0.2, 0.2]], text: 'IDF here' }])
  })

  it('reads anything that is not an array as no marks, and stops at the limit', () => {
    expect(parseMarkup(null)).toEqual([])
    expect(parseMarkup({ kind: 'box' })).toEqual([])
    expect(parseMarkup(Array.from({ length: MAX_MARKS + 5 }, () => box))).toHaveLength(MAX_MARKS)
  })
})

describe('hitMark', () => {
  it('finds a box by its edge and a pen stroke, and misses empty space', () => {
    expect(hitMark([box, pen], 0.3, 0.1, 1000, 1000)).toBe(0)
    expect(hitMark([box, pen], 0.7, 0.71, 1000, 1000)).toBe(1)
    expect(hitMark([box, pen], 0.3, 0.3, 1000, 1000)).toBe(-1)   // inside the box, away from its edges
    expect(hitMark([box, pen], 0.95, 0.05, 1000, 1000)).toBe(-1)
  })

  it('prefers the mark drawn last when two overlap', () => {
    expect(hitMark([box, { ...box, color: '#3b82f6' }], 0.1, 0.3, 1000, 1000)).toBe(1)
  })

  it('finds a text label anywhere over its words', () => {
    const label: Mark = { kind: 'text', color: red, thick: false, points: [[0.2, 0.2]], text: 'IDF here' }
    expect(hitMark([label], 0.25, 0.22, 1000, 1000)).toBe(0)
    expect(hitMark([label], 0.2, 0.5, 1000, 1000)).toBe(-1)
  })
})

describe('moveMark', () => {
  it('moves every point and keeps the mark on the photo', () => {
    expect(moveMark(box, 0.1, 0.2).points).toEqual([[0.2, 0.30000000000000004], [0.6, 0.7]])
    expect(moveMark(box, 0.9, -0.9).points).toEqual([[0.6, 0], [1, 0.4]])
  })
})
