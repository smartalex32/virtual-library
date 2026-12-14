import { expect, test } from 'vitest'
import { planPlacement, previewMove, shelves } from './nook'

const row = shelves[0].map((position, i) => planPlacement([], String(i), position))

test('an exact insertion minimizes total travel, stops at gaps and leaves the original intact', () => {
  const placed = [row[1], row[2], row[3], row[6], row[9]]
  const preview = previewMove(placed, '9', { shelf: 1, offset: 65 })
  // Two shifts of 25 mm left and one of 5 mm right beat two shifts of 35 mm right.
  expect(preview).toEqual([5, 35, 65, 95, 180].map((offset, i) => ({
    ...[row[1], row[2], row[9], row[3], row[6]][i], offset,
  })))
  expect(placed.map(p => p.offset)).toEqual([30, 60, 90, 180, 270])
})

test('snap keeps the chosen neighbor adjacent, even at the ends of a full shelf', () => {
  for (const side of ['before', 'after'] as const) {
    const first = side === 'before'
    const moved = previewMove(row, first ? '9' : '0', {
      shelf: 1, neighbor: first ? row[0].copyId : row[9].copyId, side,
    })
    expect(moved.map(p => p.bookId).join('')).toBe(first ? '9012345678' : '1234567890')
    expect(moved.map(p => p.offset)).toEqual(row.map(p => p.offset))
  }
})

test('impossible positions cannot move other books', () => {
  expect(() => previewMove(row, 'extra', shelves[0][0])).toThrow(/full/)
  for (const offset of [1, 269, 271, -1, NaN, 0.5]) {
    expect(() => previewMove(row, '4', { shelf: 1, offset })).toThrow()
  }
  expect(row.map(p => p.offset)).toEqual(shelves[0].map(p => p.offset))
})

test('snap shifts a single neighbor instead of pushing a longer chain', () => {
  const placed = [row[2], row[3], row[4], row[9]]
  const preview = previewMove(placed, '9', { shelf: 1, neighbor: row[4].copyId, side: 'before' })
  expect(preview.map(p => [p.bookId, p.offset])).toEqual([['2', 60], ['3', 90], ['9', 120], ['4', 150]])
})
