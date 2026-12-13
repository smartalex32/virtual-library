import { expect, test } from 'vitest'
import { planPlacement, shelves } from '../nook'
import { bookend } from './layout'

test('brass supports follow the open edge of saved copies, even when placed out of order', () => {
  const placed = [5, 0, 3, 2, 1, 4].map(i => planPlacement([], String(i), shelves[0][i]))
  expect(bookend(placed, 2)).toBeUndefined()
  expect(bookend(placed, 1)?.side).toBe(1)
  expect(bookend(placed, 1)?.x).toBeCloseTo(.03)
  const last = planPlacement(placed, 'last', shelves[1][9])
  expect(bookend([...placed, last], 2)?.side).toBe(-1)
  expect(bookend([...placed, last], 2)?.x).toBeCloseTo(.12)
})

test('a full shelf leaves every spine accessible up to the last slot', () => {
  const placed = shelves[2].map((position, i) => planPlacement([], String(i), position))
  expect(Math.abs(bookend(placed, 3)!.x)).toBeCloseTo(.15)
})
