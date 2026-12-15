import { expect, test } from 'vitest'
import {
  describeClearance, emptyProtection, footprint, groupMovingUnits, locationName, normalizeGroups, occupiedWidth,
  orientationLabel, planPlacement, planReservedGap, planShelfGroup, previewCompact, previewDesk, previewGroupMove,
  previewMove, settleShelfRemoval, shelfHeight, shelfOrientations, shelfRow, shelfUnits, shelves, suggestAlternatives,
  validateArrangement,
  type Placement, type ShelfGroup, type ShelfOrientation, type ShelfProtection,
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

const size = row[0].dimensions
const stacked = (bookId: string, elevation = 0, extra: Partial<Placement> = {}): Placement => ({
  ...planPlacement([], bookId, shelves[0][0], 'copy-' + bookId),
  orientation: 'stacked',
  ...(elevation ? { elevation } : {}),
  ...extra,
})
const tower = (count: number) => Array.from({ length: count }, (_, i) => stacked(String(i), i * 30))

test('each orientation reports the width, height and depth it takes from the shelf', () => {
  expect(shelfOrientations).toEqual(['upright', 'leaning', 'face-out', 'angled', 'stacked'])
  expect(shelfOrientations.map(o => orientationLabel(o))).toEqual(['Upright', 'Leaning', 'Face-out', 'Angled', 'Stacked'])
  const sizes = Object.fromEntries(shelfOrientations.map(o => {
    const { width, height, depth, overhang } = footprint(size, o)
    return [o, [width, height, depth, overhang]]
  }))
  expect(sizes).toEqual({
    upright: [30, 220, 150, 0],
    leaning: [97, 219, 150, 0],
    'face-out': [150, 220, 30, 0],
    angled: [111, 220, 141, 0],
    stacked: [220, 30, 150, 0],
  })
  expect(footprint({ ...size, depth: 200 }, 'upright').overhang).toBe(20)
  // Previews state the clearance used and left over without moving anything.
  for (const orientation of shelfOrientations) {
    const feedback = describeClearance([], 'new', { shelf: 1, offset: 0, orientation })
    expect(feedback).toMatchObject({
      width: footprint(size, orientation).width, shelfWidth: 300, height: footprint(size, orientation).height,
      shelfHeight: 225, depth: footprint(size, orientation).depth, shelfDepth: 180,
      widthFits: true, heightFits: true, depthFits: true, elevation: 0,
    })
  }
})

test('leaning, face-out, angled and stacked copies preview in place, shift neighbors and name their pose', () => {
  const placed = [row[0], row[1]]
  for (const orientation of ['leaning', 'face-out', 'angled', 'stacked'] as ShelfOrientation[]) {
    const preview = previewMove(placed, '9', { shelf: 1, offset: 60, orientation })
    const moved = preview.find(p => p.bookId === '9')!
    expect(moved).toMatchObject({ orientation, offset: 60 })
    for (const other of preview.filter(p => p !== moved)) {
      const right = other.offset >= moved.offset + occupiedWidth(moved)
      const left = other.offset + occupiedWidth(other) <= moved.offset
      expect(left || right).toBe(true)
    }
    validateArrangement(preview, new Set(preview.map(p => p.bookId)))
  }
  expect(locationName(stacked('x', 60, { offset: 30 }))).toBe('Shelf 1, position 2 · Stacked (60 mm up)')
  expect(locationName({ ...row[0], orientation: 'face-out' })).toBe('Shelf 1, position 1 · Face-out')
  expect(locationName(row[0])).toBe('Shelf 1, position 1')
  // A wide copy pushes a neighbor only as far as contact.
  const faceOut = previewMove([row[1]], '9', { shelf: 1, offset: 0, orientation: 'face-out' })
  expect(faceOut.map(p => [p.bookId, p.offset])).toEqual([['9', 0], ['1', 150]])
})

test('stacks fit seven copies, report the whole stack height and reject an eighth', () => {
  const seven = tower(7)
  expect(shelfUnits(seven)).toMatchObject([{ offset: 0, width: 220, height: 210, locked: false }])
  expect(describeClearance(seven, 'eighth', { shelf: 1, stackOn: seven[6].copyId })).toMatchObject({
    height: 240, shelfHeight, heightFits: false, elevation: 210, stackCount: 8,
  })
  expect(() => previewMove(seven, 'eighth', { shelf: 1, stackOn: seven[6].copyId })).toThrow(/clears 225 mm/)
  expect(() => previewMove(seven, 'eighth', { shelf: 1, offset: 0, orientation: 'stacked' })).toThrow(/clears 225 mm/)
  const six = tower(6)
  const next = previewMove(six, 'seventh', { shelf: 1, stackOn: six[5].copyId })
  expect(next.at(-1)).toMatchObject({ bookId: 'seventh', elevation: 180, orientation: 'stacked' })
  validateArrangement(next, new Set(next.map(p => p.bookId)))
  // Depth beyond the permitted overhang is refused.
  const deep = [{ ...row[0], dimensions: { ...size, depth: 215 } }]
  expect(() => previewMove(deep, '0', { shelf: 1, offset: 30 })).toThrow(/deep/)
})

test('removing a middle volume settles the upper stack without overlap, and locks hold it in place', () => {
  const stack = tower(4)
  const settled = settleShelfRemoval(stack, ['1'])
  expect(settled.map(p => [p.bookId, p.elevation])).toEqual([['0', undefined], ['2', 30], ['3', 60]])
  expect('elevation' in settled[0]).toBe(false)
  validateArrangement(settled, new Set(settled.map(p => p.bookId)))
  expect(stack.map(p => p.elevation)).toEqual([undefined, 30, 60, 90])

  // Moving the middle volume elsewhere leaves the same valid stack behind.
  const elsewhere = previewMove(stack, '1', { shelf: 2, offset: 0, orientation: 'upright' })
  expect(elsewhere.map(p => [p.bookId, p.shelf])).toEqual([['1', 2]])
  expect(previewDesk(stack, '1').settled.map(p => p.elevation)).toEqual([undefined, 30, 60])
  expect(previewMove(stack, '1', { shelf: 1, offset: 0, orientation: 'stacked' })).toEqual(stack)
  // The same volume can go to the top of its own stack by choosing a copy to stack on.
  const reseated = previewMove(stack, '1', { shelf: 1, stackOn: stack[3].copyId })
  expect(reseated.map(p => [p.bookId, p.elevation])).toEqual([['0', undefined], ['2', 30], ['3', 60], ['1', 90]])

  const lockedAbove = [stack[0], stack[1], { ...stack[2], locked: true as const }, stack[3]]
  expect(() => settleShelfRemoval(lockedAbove, ['1'])).toThrow(/Unlock the locked book resting above/)
  expect(() => previewMove(lockedAbove, '1', { shelf: 2, offset: 0 })).toThrow(/Unlock the locked book/)
  expect(() => previewDesk(lockedAbove, '1')).toThrow(/Unlock the locked book/)
  // Removing the locked book's own support is the only blocked case; the top copy can leave.
  expect(settleShelfRemoval(lockedAbove, ['3']).map(p => p.bookId)).toEqual(['0', '1', '2'])
  expect(() => settleShelfRemoval(tower(3), ['0'], { lockedShelves: [1], reservedGaps: [] })).toThrow(/Shelf 1 is locked/)
})

test('compaction moves whole stacks and wide books together while keeping their elevations', () => {
  const stack = [{ ...stacked('s0'), offset: 40 }, { ...stacked('s1', 30), offset: 40 }]
  const upright = { ...row[9], bookId: 'u', copyId: 'copy-u' }
  const compacted = previewCompact([...stack, upright], 1)
  expect(compacted.map(p => [p.bookId, p.offset, p.elevation])).toEqual([
    ['s0', 0, undefined], ['s1', 0, 30], ['u', 220, undefined],
  ])
  validateArrangement(compacted, new Set(compacted.map(p => p.bookId)))

  const lean = { ...row[0], bookId: 'l', copyId: 'copy-l', shelf: 2, orientation: 'leaning' as const }
  const faceOut = { ...row[3], bookId: 'f', copyId: 'copy-f', shelf: 2, orientation: 'face-out' as const, offset: 100 }
  expect(previewCompact([faceOut, lean], 2).map(p => [p.bookId, p.offset])).toEqual([['l', 0], ['f', 97]])

  // A locked book anywhere in a stack pins the whole stack as a barrier.
  const pinned = [{ ...stack[0], offset: 40, locked: true as const }, stack[1], { ...upright, offset: 270 }]
  expect(previewCompact(pinned, 1).map(p => [p.bookId, p.offset])).toEqual([['s0', 40], ['s1', 40], ['u', 260]])
})

test('stacked suggestions prefer an unlocked stack with headroom', () => {
  const placed = [{ ...stacked('s0'), offset: 60 }, row[0]]
  expect(suggestAlternatives(placed, '9', 1, emptyProtection, undefined, 'stacked')[0])
    .toEqual({ kind: 'shelf', position: { shelf: 1, offset: 60 }, shifts: 0 })
  const pinned = [{ ...placed[0], locked: true as const }, row[0]]
  expect(suggestAlternatives(pinned, '9', 2, emptyProtection, undefined, 'stacked')[0])
    .toMatchObject({ kind: 'shelf', position: { shelf: 2, offset: 0 } })
  // No shelf can take a copy that stands too tall for the clearance.
  expect(suggestAlternatives([], '9', 1, emptyProtection, undefined, 'face-out').length).toBeGreaterThan(0)
})

test('validateArrangement accepts contiguous stacks and rejects overlap, gaps in a stack and bad elevation', () => {
  const ids = (list: Placement[]) => new Set(list.map(p => p.bookId))
  const good = [...tower(7), { ...row[1], bookId: 'x', copyId: 'copy-x', offset: 220 }]
  expect(() => validateArrangement(good, ids(good))).not.toThrow()
  const invalid: Placement[][] = [
    tower(8),
    [stacked('a'), stacked('b', 60)],
    [stacked('a'), stacked('b', 31)],
    [stacked('a'), { ...stacked('b', 30), offset: 1 }],
    [{ ...row[0], elevation: 30 }],
    [{ ...row[0], elevation: 0 } as Placement, ],
    [{ ...row[0], orientation: 'sideways' as ShelfOrientation }],
    [{ ...row[0], orientation: 'face-out', offset: 160 }],
    [row[0], { ...row[1], bookId: 'x', orientation: 'leaning', offset: 20 }],
    [{ ...row[0], dimensions: { ...size, thickness: 7 } }],
    [{ ...row[0], dimensions: { ...size, thickness: 121 } }],
    [{ ...row[0], dimensions: { ...size, height: 109 } }],
    [{ ...row[0], dimensions: { ...size, height: 281 } }],
    [{ ...row[0], dimensions: { ...size, depth: 79 } }],
    [{ ...row[0], dimensions: { ...size, depth: 241 } }],
    [{ copyId: 'desk-oversize', bookId: '0', surface: 'desk', orientation: 'flat', dimensions: { ...size, thickness: 31 } } as unknown as Placement],
  ]
  for (const arrangement of invalid) {
    expect(() => validateArrangement(arrangement, ids(arrangement)), JSON.stringify(arrangement)).toThrow()
  }
  const custom = [
    { ...row[0], dimensions: { thickness: 48, height: 195, depth: 140 } },
    { ...row[1], offset: 48, dimensions: { thickness: 22, height: 210, depth: 145 } },
  ]
  expect(() => validateArrangement(custom, ids(custom))).not.toThrow()
  const gapped = { lockedShelves: [], reservedGaps: [{ id: 'g', shelf: 1, offset: 100, width: 10 }] }
  const wide = [{ ...row[0], orientation: 'face-out' as const, offset: 60 }]
  expect(() => validateArrangement(wide, ids(wide), gapped)).toThrow(/overlaps/)
  expect(shelfRow([...tower(2), row[5]], 1).map(p => p.bookId)).toEqual(['0', '1', '5'])
})

test('previewGroupMove moves mixed-orientation groups intact, preserves relative order, and settles stacks', () => {
  const stackA: Placement = { ...stacked('s1', 0, { offset: 0 }), copyId: 'c-s1' }
  const stackB: Placement = { ...stacked('s2', 30, { offset: 0 }), copyId: 'c-s2' }
  const leanC: Placement = { ...row[8], bookId: 'c', copyId: 'c-c', shelf: 1, offset: 200, orientation: 'leaning' }
  const shelf2Base: Placement[] = [
    { ...row[0], bookId: 'x', copyId: 'c-x', shelf: 2, offset: 30 },
  ]
  const placements = [stackA, stackB, leanC, ...shelf2Base]
  // Note: moving s1 + c (leaving s2 on Shelf 1 to settle from 30 mm down to 0 mm) as a group?
  // Wait: stackA is 220 mm + leanC is 97 mm = 317 mm > 300 mm! Let's test intact fit with stackA + upright!
  const uprightC: Placement = { ...row[8], bookId: 'c', copyId: 'c-c', shelf: 1, offset: 240, orientation: 'upright' }
  const intactPlacements = [stackA, stackB, uprightC, ...shelf2Base]
  const intact = previewGroupMove(intactPlacements, ['c', 's1'], { shelf: 2, mode: 'position', offset: 50 })
  expect(intact.kind).toBe('ok')
  if (intact.kind !== 'ok') throw new Error('expected ok')
  expect(intact.orderedBookIds).toEqual(['s1', 'c'])
  expect(intact.totalWidth).toBe(250)
  expect(intact.shelves).toEqual([1, 2])
  expect(shelfRow(intact.after, 1).map(p => [p.bookId, p.elevation])).toEqual([['s2', undefined]])
  expect(shelfRow(intact.after, 2).map(p => [p.bookId, p.offset, p.orientation])).toEqual([
    ['x', 20, 'upright'],
    ['s1', 50, 'stacked'],
    ['c', 270, 'upright'],
  ])
  validateArrangement(intact.after, new Set(['s1', 's2', 'c', 'x']))
  // Original placements remain untouched.
  expect(intactPlacements.find(p => p.bookId === 's2')?.elevation).toBe(30)

  // Moving both stacked books + upright exceeds 300 mm -> split-required.
  const tooWide = previewGroupMove(placements, ['s1', 's2', 'c'], { shelf: 2, mode: 'position', offset: 0 })
  expect(tooWide.kind).toBe('split-required')
  if (tooWide.kind !== 'split-required') throw new Error('expected split')
  expect(tooWide.totalWidth).toBe(317)
  expect(tooWide.availableWidth).toBe(270)
  expect(tooWide.split?.segments.map(s => [s.surface, s.bookIds])).toEqual([
    [2, ['s1', 's2']],
    [3, ['c']],
  ])
  validateArrangement(tooWide.split!.placements, new Set(['s1', 's2', 'c', 'x']))
})

test('previewGroupMove supports snap beside and all four alignments around locks and reserved gaps', () => {
  const placed = [
    planPlacement([], 'a', shelves[0][0], 'ca'),
    planPlacement([], 'b', shelves[0][2], 'cb'),
    planPlacement([], 'c', shelves[0][5], 'cc'),
    { ...planPlacement([], 'guard', shelves[1][4], 'cg'), locked: true as const },
  ]
  const gap = planReservedGap(placed, emptyProtection, { shelf: 2, offset: 240, width: 60, label: 'Reserve' }, 'g1')
  const protection: ShelfProtection = { lockedShelves: [3], reservedGaps: [gap] }

  // Align left, center, right, distribute on Shelf 2 segment [0, 120] around locked guard at 120..150 and gap 240..300.
  const left = previewGroupMove(placed, ['c', 'a', 'b'], { shelf: 2, mode: 'align', alignment: 'left' }, protection)
  expect(left.kind === 'ok' && shelfRow(left.row, 2).map(p => [p.bookId, p.offset])).toEqual([
    ['a', 0], ['b', 30], ['c', 60], ['guard', 120],
  ])

  const right = previewGroupMove(placed, ['a', 'b', 'c'], { shelf: 2, mode: 'align', alignment: 'right' }, protection)
  expect(right.kind === 'ok' && shelfRow(right.row, 2).map(p => [p.bookId, p.offset])).toEqual([
    ['guard', 120], ['a', 150], ['b', 180], ['c', 210],
  ])

  const center = previewGroupMove(placed, ['a', 'b', 'c'], { shelf: 2, mode: 'align', alignment: 'center' }, protection)
  expect(center.kind === 'ok' && center.startOffset).toBe(150)

  const distributed = previewGroupMove(placed, ['a', 'b', 'c'], { shelf: 1, mode: 'align', alignment: 'distribute' }, protection)
  expect(distributed.kind === 'ok' && shelfRow(distributed.row, 1).map(p => [p.bookId, p.offset])).toEqual([
    ['a', 0], ['b', 135], ['c', 270],
  ])

  // Snap before locked guard.
  const snapped = previewGroupMove(placed, ['a', 'b'], { shelf: 2, mode: 'snap', neighbor: 'cg', side: 'before' }, protection)
  expect(snapped.kind === 'ok' && shelfRow(snapped.row, 2).map(p => [p.bookId, p.offset])).toEqual([
    ['a', 60], ['b', 90], ['guard', 120],
  ])

  // Locked shelf or locked member refuses move without modifying placements.
  expect(() => previewGroupMove(placed, ['a', 'b'], { shelf: 3, mode: 'align', alignment: 'left' }, protection))
    .toThrow(/Shelf 3 is locked/)
  expect(() => previewGroupMove(placed, ['guard', 'a'], { shelf: 1, mode: 'align', alignment: 'left' }, protection))
    .toThrow(/Unlock locked books/)
})

test('previewGroupMove flags undersized destinations with intact alternatives and validates saved groups', () => {
  const placed = [
    planPlacement([], 'a', shelves[0][0], 'ca'),
    planPlacement([], 'b', shelves[0][1], 'cb'),
    planPlacement([], 'c', shelves[0][2], 'cc'),
    ...shelves[1].slice(0, 8).map((pos, i) => planPlacement([], `s2-${i}`, pos, `cs2-${i}`)),
  ]
  const res = previewGroupMove(placed, ['a', 'b', 'c'], { shelf: 2, mode: 'position', offset: 0 })
  expect(res.kind).toBe('split-required')
  if (res.kind !== 'split-required') throw new Error('expected split-required')
  expect(res.availableWidth).toBe(60)
  expect(res.totalWidth).toBe(90)
  expect(res.intact[0]).toEqual({ shelf: 3, offset: 0, shifts: 0 })
  expect(res.split?.segments).toEqual([
    { surface: 2, bookIds: ['a', 'b'], offset: 240, width: 60 },
    { surface: 3, bookIds: ['c'], offset: 0, width: 30 },
  ])

  // Desk fallback when remaining units cannot fit in relative order on any shelf.
  const crowded = [
    { ...planPlacement([], 'a', shelves[0][0], 'ca'), orientation: 'face-out' as const },
    ...shelves[0].slice(5).map((pos, i) => planPlacement([], `s1-${i}`, pos, `cs1-${i}`)),
    { ...planPlacement([], 'b', shelves[1][0], 'cb'), orientation: 'leaning' as const, offset: 0 },
    { ...planPlacement([], 'c', shelves[1][4], 'cc'), orientation: 'leaning' as const, offset: 100 },
    ...shelves[1].slice(7).map((pos, i) => planPlacement([], `s2-${i}`, pos, `cs2-${i}`)),
    ...shelves[2].map((pos, i) => planPlacement([], `s3-${i}`, pos, `cs3-${i}`)),
  ]
  const deskSplit = previewGroupMove(crowded, ['a', 'b', 'c'], { shelf: 2, mode: 'position', offset: 0 })
  expect(deskSplit.kind).toBe('split-required')
  if (deskSplit.kind !== 'split-required') throw new Error('expected split-required')
  expect(deskSplit.split?.segments).toEqual([
    { surface: 2, bookIds: ['a'], offset: 0, width: 150 },
    { surface: 1, bookIds: ['b'], offset: 0, width: 97 },
    { surface: 'desk', bookIds: ['c'] },
  ])
  validateArrangement(deskSplit.split!.placements, new Set(crowded.map(p => p.bookId)))

  const group = planShelfGroup(placed, ['c', 'a'], 'Favorites', 'g-1')
  expect(group).toEqual({ id: 'g-1', name: 'Favorites', copyIds: ['ca', 'cc'] })
  expect(normalizeGroups([group], placed)).toEqual([group])
  const allIds = new Set(placed.map(p => p.bookId))
  expect(() => validateArrangement(placed, allIds, undefined, [group])).not.toThrow()
  expect(() => validateArrangement(placed, allIds, undefined, [{ id: 'g-1', copyIds: ['ca'] }])).toThrow(/group/)
  expect(() => validateArrangement(placed, allIds, undefined, [
    group,
    { id: 'g-2', copyIds: ['ca', 'cb'] },
  ] as ShelfGroup[])).toThrow(/member/)
})

test('previewGroupMove flags partial splits of a saved group and overflows to reading-order shelves first', () => {
  const placed = [
    planPlacement([], 'a', shelves[0][0], 'ca'),
    planPlacement([], 'b', shelves[0][1], 'cb'),
    planPlacement([], 'c', shelves[0][2], 'cc'),
  ]
  const group = planShelfGroup(placed, ['a', 'b', 'c'], 'Earthsea', 'g-earthsea')

  // Moving 2 of 3 books of a saved group to Shelf 3 flags splitsGroups.
  const partialCross = previewGroupMove(placed, ['a', 'b'], { shelf: 3, mode: 'position', offset: 0 }, emptyProtection, [group])
  expect(partialCross.kind === 'ok' && partialCross.splitsGroups).toEqual([group])

  // Aligning 2 of 3 books on the same shelf keeps all 3 on Shelf 1 (no split).
  const partialSameShelf = previewGroupMove(placed, ['a', 'b'], { shelf: 1, mode: 'align', alignment: 'right' }, emptyProtection, [group])
  expect(partialSameShelf.kind === 'ok' && partialSameShelf.splitsGroups).toBeUndefined()

  // Reuniting a previously split subset back onto the remaining member's shelf does not nag.
  const alreadySplit = [
    { ...placed[0], shelf: 3, offset: 0 },
    { ...placed[1], shelf: 3, offset: 30 },
    placed[2],
  ]
  const reunite = previewGroupMove(alreadySplit, ['a', 'b'], { shelf: 1, mode: 'position', offset: 60 }, emptyProtection, [group])
  expect(reunite.kind === 'ok' && reunite.splitsGroups).toBeUndefined()

  // Starting a split on Shelf 2 when both Shelf 1 and Shelf 3 are available prefers Shelf 3 (reading order).
  const onShelf2 = [
    planPlacement([], 'x', shelves[0][0], 'cx'),
    planPlacement([], 'y', shelves[0][1], 'cy'),
    planPlacement([], 'z', shelves[2][0], 'cz'),
    ...shelves[1].slice(0, 8).map((pos, i) => planPlacement([], `f-${i}`, pos, `cf-${i}`)),
  ]
  const readingOrderSplit = previewGroupMove(onShelf2, ['x', 'y', 'z'], { shelf: 2, mode: 'position', offset: 0 })
  expect(readingOrderSplit.kind).toBe('split-required')
  if (readingOrderSplit.kind !== 'split-required') throw new Error('expected split-required')
  expect(readingOrderSplit.split?.segments).toEqual([
    { surface: 2, bookIds: ['x', 'y'], offset: 240, width: 60 },
    { surface: 3, bookIds: ['z'], offset: 0, width: 30 },
  ])
})
