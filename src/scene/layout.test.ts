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

test('brass supports clear the full width of a face-out or leaning copy at the end of a row', () => {
  const first = planPlacement([], 'a', shelves[0][0])
  const wide = { ...planPlacement([], 'b', shelves[0][0]), orientation: 'face-out' as const, offset: 100 }
  // The row spans 0–250 mm, so the support clears 250 mm rather than the 130 mm a spine-width book would end at.
  expect(bookend([first, wide], 1)?.side).toBe(1)
  expect(bookend([first, wide], 1)?.x).toBeCloseTo(.1)
  const lean = { ...planPlacement([], 'c', shelves[0][0]), orientation: 'leaning' as const, offset: 0 }
  expect(bookend([lean], 1)?.side).toBe(1)
  expect(bookend([lean], 1)?.x).toBeCloseTo(-.15 + .097)
})
