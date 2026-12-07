import { expect, it } from 'vitest'
import { deleteDrawingError } from './sheet-strip'

it('a refused drawing delete says why when the reason is the estimator\'s to act on', () => {
  expect(deleteDrawingError('drawing is used by a locked version')).toBe('A sent or accepted version uses this drawing, so it cannot be deleted.')
  expect(deleteDrawingError('This drawing is on a job\'s plans.')).toBe('This drawing is on a job\'s plans.')
  expect(deleteDrawingError('permission denied')).toBe('Couldn’t delete the drawing')
})
