import { expect, test } from 'vitest'
import {
  emptyProtection, planPlacement, planReservedGap, previewCompact, previewDesk,
  previewMove, shelves, suggestAlternatives, validateArrangement, type ShelfProtection,
} from './nook'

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

test('locks and reserved gaps stay protected across placement, moves, desk and compaction', () => {
  const lockedBook = { ...row[3], locked: true as const }
  const placed = [row[1], lockedBook, row[6], row[8]]
  const gap = planReservedGap(placed, emptyProtection, {
    shelf: 1, offset: 120, width: 30, label: 'Sequel',
  }, 'gap-1')
  const protection: ShelfProtection = { lockedShelves: [2], reservedGaps: [gap] }

  // Locked shelf rejects placement, moves, desk and compaction.
  expect(() => planPlacement(placed, 'extra', shelves[1][0], undefined, protection)).toThrow(/Shelf 2 is locked/)
  expect(() => previewMove(placed, 'extra', shelves[1][0], undefined, protection)).toThrow(/Shelf 2 is locked/)
  expect(() => previewCompact(placed, 2, protection)).toThrow(/Shelf 2 is locked/)
  const onLockedShelf = planPlacement([], 'locked-shelf-book', shelves[1][0])
  expect(() => previewMove([onLockedShelf], 'locked-shelf-book', shelves[0][0], undefined, protection)).toThrow(/Shelf 2 is locked/)
  expect(() => previewDesk([onLockedShelf], 'locked-shelf-book', protection)).toThrow(/Shelf 2 is locked/)

  // Locked book cannot move or go to desk, and cannot be displaced within its segment.
  expect(() => previewMove(placed, '3', { shelf: 1, offset: 0 }, undefined, protection)).toThrow(/This book is locked/)
  expect(() => previewDesk(placed, '3', protection)).toThrow(/This book is locked/)
  expect(() => previewMove(placed, '8', { shelf: 1, neighbor: lockedBook.copyId, side: 'after' }, undefined, protection))
    .toThrow(/No room after this locked book/)
  const beforeLocked = previewMove(placed, '8', { shelf: 1, neighbor: lockedBook.copyId, side: 'before' }, undefined, protection)
  expect(beforeLocked.map(p => [p.bookId, p.offset])).toEqual([['1', 30], ['8', 60], ['3', 90], ['6', 180]])

  // Reserved gap rejects placement and exact insertion without altering saved copies.
  expect(() => planPlacement(placed, 'extra', shelves[0][4], undefined, protection)).toThrow(/Sequel/)
  expect(() => previewMove(placed, 'extra', { shelf: 1, offset: 120 }, undefined, protection)).toThrow(/Sequel/)

  // Compaction packs unlocked copies inside each barrier-free segment only.
  const compacted = previewCompact(placed, 1, protection)
  expect(compacted.map(p => [p.bookId, p.offset, !!p.locked])).toEqual([
    ['1', 0, false],
    ['3', 90, true],
    ['6', 150, false],
    ['8', 180, false],
  ])
  expect(placed.map(p => p.offset)).toEqual([30, 90, 180, 240])
})

test('suggestAlternatives offers open shelf positions and the reading desk when blocked', () => {
  const lockedRow = shelves[0].slice(0, 9).map((pos, i) => planPlacement([], String(i), pos))
  const gap = planReservedGap(lockedRow, emptyProtection, { shelf: 1, offset: 270, width: 30 }, 'g1')
  const protection: ShelfProtection = { lockedShelves: [2], reservedGaps: [gap] }

  expect(suggestAlternatives(lockedRow, 'extra', 1, protection, 270)).toEqual([
    { kind: 'shelf', position: { shelf: 3, offset: 0 }, shifts: 0 },
  ])

  const alternatives = suggestAlternatives(lockedRow, '0', 1, protection, 270)
  expect(alternatives).toEqual([
    { kind: 'shelf', position: { shelf: 3, offset: 0 }, shifts: 0 },
    { kind: 'shelf', position: { shelf: 1, offset: 30 }, shifts: 1 },
    { kind: 'desk' },
  ])

  const lockedBook = { ...row[0], locked: true as const }
  expect(suggestAlternatives([lockedBook], '0', 1, emptyProtection, 30)).toEqual([])
})

test('validateArrangement rejects invalid locks and overlapping reserved gaps', () => {
  const placed = [planPlacement([], 'a', shelves[0][0], 'c1')]
  const ids = new Set(['a'])
  expect(() => validateArrangement([{ ...placed[0], locked: false as unknown as true }], ids)).toThrow(/lock/)
  expect(() => validateArrangement(placed, ids, { lockedShelves: [], reservedGaps: [] })).toThrow(/protection/)
  expect(() => validateArrangement(placed, ids, {
    lockedShelves: [],
    reservedGaps: [{ id: 'g1', shelf: 1, offset: 0, width: 30 }],
  })).toThrow(/overlaps/)
  expect(() => validateArrangement(placed, ids, {
    lockedShelves: [],
    reservedGaps: [
      { id: 'g1', shelf: 1, offset: 60, width: 30 },
      { id: 'g2', shelf: 1, offset: 75, width: 30 },
    ],
  })).toThrow(/overlap/)
})
