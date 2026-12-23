import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { encodeCatalog, verifyCatalog } from './backup'
import {
  normalizeBookcases, planBookcaseTransfer, previewBookcaseCustomization, previewBookcaseMove, sameBookcases,
  turnBookcase, validateRoomBookcases,
} from './bookcases'
import {
  addCompletedBook, assignCollectionDestination, caseConfig, createManualCollection, exportCatalog, openLibrary, placeBook, reserveGap, restoreCatalog, saveShelfGroup,
  setBookLocked, setShelfLocked, setShelfPlacementRule, ShelfHistory, type GuestLibrary,
} from './catalog'
import { previewArrivals } from './destinations'
import {
  caseShelves, casePlacements, defaultDimensions, hasOpenQuickSlot, PlacementConflict, planReservedGap, previewCompact, previewGroupMove,
  previewMove, previewResize, shelfRow, suggestAlternatives, validateArrangement, type Placement,
} from './nook'
import { previewOrganization } from './organize'
import {
  bookcaseApproach, bookcaseDimensions3D, bookcaseFootprint, bookend, defaultBookcase, defaultBookcaseConfig,
  DEFAULT_BOOKCASE_ID as main, isDefaultBookcaseConfig, normalizeBookcaseConfig, roomObstacles, sameBookcaseConfig,
  validateBookcaseConfig, type BookcaseConfig,
} from './scene/layout'

beforeEach(() => { vi.stubGlobal('indexedDB', new IDBFactory()) })
afterEach(() => { vi.unstubAllGlobals() })

const built = (change: Partial<BookcaseConfig>): BookcaseConfig => ({ ...defaultBookcaseConfig, ...change })
const divider = (shelf: number, offset: number, id = `d${shelf}-${offset}`) => ({ id, shelf, offset })
const add = (title: string) => addCompletedBook({ title, author: 'Ursula K. Le Guin', completed: true })
const at = (library: GuestLibrary, bookId: string) => library.placements.find(p => p.bookId === bookId) as Placement
const spot = ({ shelf, offset, orientation, elevation = 0 }: Placement) => [shelf, offset, orientation, elevation]
const byId = (library: GuestLibrary) => ({
  ...library, placements: [...library.placements].sort((a, b) => a.bookId.localeCompare(b.bookId)),
})
const copy = (id: string, shelf: number, offset: number, extra: Partial<Placement> = {}): Placement => ({
  bookId: id, copyId: `copy-${id}`, shelf, offset, orientation: 'upright',
  dimensions: { thickness: 30, height: 220, depth: 150 }, ...extra,
})

/** Upright and stacked copies, a locked book, a gap on shelf 1, a lock on shelf 3 and one group. */
async function loaded() {
  const history = new ShelfHistory()
  const books = []
  for (const title of ['Tehanu', 'Gifts', 'Voices', 'Powers', 'Malafrena', 'Lavinia']) books.push(await add(title))
  const [upright, far, base, middle, top, held] = books
  let library = await openLibrary()
  const shelve = async (id: string, target: Parameters<ShelfHistory['confirm']>[2]) => {
    library = await history.confirm(library.placements, id, target, library.protection)
  }
  await shelve(upright.id, { shelf: 1, offset: 0 })
  await shelve(far.id, { shelf: 1, offset: 270 })
  await shelve(base.id, { shelf: 2, offset: 0, orientation: 'stacked' })
  await shelve(middle.id, { shelf: 2, stackOn: at(library, base.id).copyId })
  await shelve(top.id, { shelf: 2, stackOn: at(library, base.id).copyId })
  await shelve(held.id, { shelf: 3, offset: 60 })
  await saveShelfGroup([upright.id, far.id], 'Pair')
  await setBookLocked(far.id, true)
  await reserveGap({ shelf: 1, offset: 60, width: 40, label: 'Sequel' })
  library = await setShelfLocked(3, true)
  return { history: new ShelfHistory(), books, library }
}

test('a finish changes nothing on the shelves, saves with undo, and returning to walnut leaves no record', async () => {
  const { history, library } = await loaded()
  const cherry = built({ finish: 'warm-cherry' })
  const preview = previewBookcaseCustomization(library, main, cherry)
  expect(preview).toMatchObject({ materialOnly: true, unchanged: false, status: 'valid', displaced: [] })
  expect(preview.placements).toBe(library.placements)
  expect(preview.preserved).toHaveLength(6)

  const saved = await history.customizeBookcase(library, main, cherry)
  expect(saved.bookcases).toEqual([{ ...defaultBookcase, config: cherry }])
  const { bookcases: _, ...contents } = saved
  expect(contents).toEqual(library)
  expect(await openLibrary()).toEqual(saved)
  expect(await history.undo()).toEqual(library)
  expect(await history.redo()).toEqual(saved)
  expect(await history.customizeBookcase(saved, main, defaultBookcaseConfig)).toEqual(library)
})

test('a structural preview names every displaced volume and changes nothing until it is applied', async () => {
  const { history, books, library } = await loaded()
  const [upright, far, base, middle, top, held] = books
  const before = structuredClone(library)
  // Narrower, two shelves, and a lower second one: only two of the three stacked copies fit.
  const next = built({ width: 250, shelfHeights: [225, 120], dividers: [divider(1, 105)] })
  const stacked = library.placements.map(p => (p.orientation === 'stacked'
    ? { ...p, dimensions: { ...p.dimensions, thickness: 50 }, ...('elevation' in p ? { elevation: p.elevation! / 30 * 50 } : {}) } : p))
  const thick = { ...library, placements: stacked }
  const preview = previewBookcaseCustomization(thick, main, next)

  expect(preview.preserved.map(p => p.bookId).sort()).toEqual([upright.id, base.id, middle.id].sort())
  expect(preview.displaced.map(d => [d.title, d.from.shelf, d.locked])).toEqual([
    ['Gifts', 1, true], ['Malafrena', 2, false], ['Lavinia', 3, true],
  ])
  const reasons = Object.fromEntries(preview.displaced.map(d => [d.bookId, d.reasons.join(' ')]))
  expect(reasons[far.id]).toMatch(/Past the narrowed width: it ends at 300 mm on a 250 mm shelf/)
  expect(reasons[top.id]).toMatch(/stack is too tall: it reaches 150 mm here and shelf 2 clears 120 mm/)
  expect(reasons[held.id]).toMatch(/Shelf 3 is removed/)
  expect(preview.droppedLocks).toEqual([3])
  // The gap at 60–100 mm still fits beside the divider at 105 mm.
  expect(preview.droppedGaps).toEqual([])
  expect(preview.protection).toEqual({ lockedShelves: [], reservedGaps: library.protection!.reservedGaps })
  expect(spot(preview.displaced[0].to!)).toEqual([1, 220, 'upright', 0])
  expect(preview.displaced.every(d => d.outcome === 'reflowed')).toBe(true)
  expect(preview.groups).toMatchObject([{ name: 'Pair' }])

  // Nothing was written or mutated, so cancelling is simply not applying.
  expect(library).toEqual(before)
  expect(await openLibrary()).toEqual(before)
  expect(history.canUndo).toBe(false)
})

test('applying a structural change saves it whole, and undo restores the exact case and contents', async () => {
  const { history, books, library } = await loaded()
  const next = built({
    width: 270, depth: 200, shelfHeights: [240, 225], dividers: [divider(1, 120)], finish: 'aged-pine',
  })
  const preview = previewBookcaseCustomization(library, main, next)
  const saved = await history.customizeBookcase(library, main, next)
  expect(byId(saved).placements).toEqual(byId({ ...library, placements: preview.placements }).placements)
  expect(caseConfig(saved, main)).toEqual(next)
  expect(await openLibrary()).toEqual(saved)
  expect(at(saved, books[5].id).shelf).toBeLessThan(3)
  expect(await history.undo()).toEqual(library)
  expect(await history.redo()).toEqual(saved)
  await expect(history.customizeBookcase(saved, main, next)).rejects.toThrow('already built this way')

  // Unshelving instead keeps every book in the catalog.
  await history.undo()
  const cleared = await history.customizeBookcase(library, main, next, 'unshelve')
  expect(cleared.books).toHaveLength(6)
  expect(cleared.placements).toHaveLength(4)
  expect(cleared.groups).toBeUndefined()
  expect(await history.undo()).toEqual(library)
})

test('a structural change refuses to overwrite an arrangement edited in another tab', async () => {
  const { history, books, library } = await loaded()
  await setBookLocked(books[0].id, true)
  await expect(history.customizeBookcase(library, main, built({ width: 270 }))).rejects.toThrow('arrangement changed')
  expect((await openLibrary()).bookcases).toBeUndefined()
  // A finish carries no contents, so the other tab's edit survives it.
  const saved = await history.customizeBookcase(library, main, built({ finish: 'ebonized-oak' }))
  expect(at(saved, books[0].id).locked).toBe(true)
})

test('displaced units reflow whole when they can, then upright, and otherwise leave the shelf', () => {
  const lying = (id: string, elevation: number, shelf = 3) =>
    copy(id, shelf, 0, { orientation: 'stacked', ...(elevation ? { elevation } : {}) })
  const books = (ids: string[]) => ids.map(id => ({ id, title: id, author: 'A', completed: true as const }))
  const library = (placements: Placement[]) => ({ books: books(placements.map(p => p.bookId)), placements }) as unknown as GuestLibrary
  const two = built({ shelfHeights: [225, 225] })

  const whole = previewBookcaseCustomization(library([lying('a', 0), lying('b', 30)]), main, two)
  expect(whole.displaced.map(d => spot(d.to!))).toEqual([[2, 0, 'stacked', 0], [2, 0, 'stacked', 30]])

  // No 220 mm run is left, so the pile stands up in the nearest openings.
  const wedge = [1, 2].map(shelf => copy(`w${shelf}`, shelf, 120))
  const upright = previewBookcaseCustomization(library([...wedge, lying('a', 0), lying('b', 30)]), main, two)
  expect(upright.displaced.map(d => spot(d.to!))).toEqual([[2, 0, 'upright', 0], [2, 30, 'upright', 0]])

  const full = [1, 2].flatMap(shelf => Array.from({ length: 10 }, (_, i) => copy(`f${shelf}-${i}`, shelf, i * 30)))
  const none = previewBookcaseCustomization(library([...full, copy('late', 3, 0)]), main, two)
  expect(none.displaced).toMatchObject([{ bookId: 'late', outcome: 'unshelved' }])
  expect(none.placements).toHaveLength(20)

  // Too deep and blocked by a divider at once: both reasons are given.
  const deep = previewBookcaseCustomization(library([copy('deep', 1, 0, { dimensions: { thickness: 60, height: 200, depth: 210 } })]),
    main, built({ depth: 170, dividers: [divider(1, 40)] }))
  expect(deep.displaced[0].reasons).toHaveLength(2)
  expect(deep.displaced[0]).toMatchObject({ outcome: 'unshelved' })

  // Books on a locked shelf that must shift stay on it; books from elsewhere never join it.
  const locked = previewBookcaseCustomization({
    ...library([copy('held', 2, 270), copy('gone', 3, 0)]), protection: { lockedShelves: [2], reservedGaps: [] },
  }, main, built({ width: 270, shelfHeights: [225, 225] }))
  expect(locked.displaced.map(d => d.to?.shelf)).toEqual([2, 1])
})

test('bounds, dividers and shelf heights are checked before anything is previewed', () => {
  const problem = (change: object) => validateBookcaseConfig({ ...defaultBookcaseConfig, ...change })
  expect(problem({})).toBeUndefined()
  expect(problem({ width: 481 })).toMatch(/width from 180 to 480/)
  expect(problem({ width: 200.5 })).toMatch(/whole width/)
  expect(problem({ depth: 100 })).toMatch(/depth/)
  expect(problem({ shelfHeights: [225] })).toMatch(/2 to 4 shelves/)
  expect(problem({ shelfHeights: [225, 119] })).toMatch(/for shelf 2/)
  expect(problem({ shelfHeights: [320, 320, 320, 320] })).toMatch(/add up to 1280 mm/)
  expect(problem({ finish: 'gold' })).toMatch(/finishes/)
  expect(problem({ dividers: [divider(4, 100)] })).toMatch(/Shelf 4 is not part/)
  expect(problem({ dividers: [divider(1, 29)] })).toMatch(/at least 30 mm/)
  expect(problem({ dividers: [divider(1, 100), divider(1, 141)] })).toMatch(/at least 30 mm/)
  expect(problem({ dividers: [divider(1, 100), divider(1, 142)] })).toBeUndefined()
  expect(problem({ dividers: [divider(1, 100, 'x'), divider(2, 100, 'x')] })).toMatch(/divider/)
  expect(problem({ dividers: [30, 72, 114, 156].map(o => divider(1, o)) })).toMatch(/at most 3/)
  expect(() => previewBookcaseCustomization({ books: [], placements: [] }, main, built({ width: 1 }))).toThrow(PlacementConflict)
  expect(() => previewBookcaseCustomization({ books: [], placements: [] }, 'gone', built({}))).toThrow('no longer in the nook')

  expect(isDefaultBookcaseConfig(structuredClone(defaultBookcaseConfig))).toBe(true)
  expect(normalizeBookcaseConfig(built({}))).toBeUndefined()
  expect(sameBookcaseConfig(built({ dividers: [divider(1, 100, 'a')] }), built({ dividers: [divider(1, 100, 'b')] }))).toBe(true)
  expect(normalizeBookcases([{ ...defaultBookcase, config: built({}) }])).toBeUndefined()
  expect(sameBookcases([{ ...defaultBookcase, config: built({ depth: 200 }) }], undefined)).toBe(false)
  expect(validateRoomBookcases([{ ...defaultBookcase, config: built({ width: 9 }) }]).problem).toBeTruthy()
})

test('the original case keeps its exact measurements and a larger one grows from them', () => {
  expect(bookcaseDimensions3D()).toMatchObject({
    innerWidth: 0.56, outerWidth: 0.74, depth: 0.3, plinthHalf: 0.4, plinthFront: 0.335, spineFront: 0.282,
    shelfTops: [1.1, 0.81, 0.52], baseTop: 0.498, openTop: 1.37, caseTop: 1.5,
  })
  const big = built({ width: 480, depth: 240, shelfHeights: [250, 225, 300, 320] })
  expect(bookcaseDimensions3D(big)).toMatchObject({ innerWidth: 0.74, outerWidth: 0.92, depth: 0.36, caseTop: 1.985 })
  expect(bookcaseDimensions3D(big).shelfTops).toEqual([1.56, 1.27, 0.905, 0.52])
  const entry = { ...defaultBookcase, config: big }
  expect(bookcaseFootprint(entry)).toEqual({ minX: 1.97, maxX: 2.4, minZ: -2.29, maxZ: -1.31 })
  // The reader keeps the same distance from the front of the shelves.
  expect(bookcaseApproach(entry, roomObstacles([entry]))).toEqual({ x: 1.29, z: -1.8 })
})

test('growing a bookcase into its surroundings is refused and leaves the room as it was', async () => {
  const history = new ShelfHistory()
  const library = await history.moveBookcase(await openLibrary(), main, { x: 2.365, z: 0.35, facing: 'west' })
  const wide = built({ width: 480 })
  expect(previewBookcaseCustomization(library, main, wide)).toMatchObject({ status: 'blocked' })
  await expect(history.customizeBookcase(library, main, wide)).rejects.toThrow(PlacementConflict)
  expect(await openLibrary()).toEqual(library)

  // Under the wall sconce a case may be moved, but not raised into it.
  const window = previewBookcaseMove(undefined, main, { x: 2.365, z: -2.75, facing: 'west' })
  expect(window.problem).toBeUndefined()
  const tall = built({ shelfHeights: [300, 300, 300] })
  expect(previewBookcaseCustomization({ books: [], placements: [], bookcases: window.bookcases }, main, tall).problem)
    .toMatch(/wall sconce/)
  // Turning uses the real footprint, so a wide case still stops at the walls.
  const turned = turnBookcase({ ...defaultBookcase, config: wide }, 'north')
  const own = bookcaseFootprint({ ...turned, config: wide })
  expect(own.maxX).toBeLessThanOrEqual(2.4)
})

test('dividers stop moves, gaps, compaction, groups, resizing and suggestions from crossing them', () => {
  const config = built({ dividers: [divider(1, 120)] })
  const row = [copy('a', 1, 60), copy('b', 1, 200)]
  const move = (target: Parameters<typeof previewMove>[2]) => previewMove(row, 'new', target, undefined, undefined, undefined, config)
  expect(() => move({ shelf: 1, offset: 100 })).toThrow(/divider/)
  expect(move({ shelf: 1, offset: 132 }).map(p => p.offset)).toEqual([60, 132, 200])
  expect(() => planReservedGap(row, undefined, { shelf: 1, offset: 110, width: 30 }, 'g', config)).toThrow(/divider/)
  expect(previewCompact(row, 1, undefined, config).map(p => p.offset)).toEqual([0, 132])

  // 90 + 30 mm fill the left bay, so a wider group or book has to go to the right.
  expect(previewGroupMove(row, ['a', 'b'], { shelf: 1, mode: 'align', alignment: 'left' }, undefined, undefined, config))
    .toMatchObject({ kind: 'ok', startOffset: 0, endOffset: 60 })
  expect(() => previewGroupMove(row, ['a', 'b'], { shelf: 1, mode: 'position', offset: 90 }, undefined, undefined, config))
    .toThrow(/divider/)
  const grown = previewResize(row, 'a', { thickness: 100, height: 220, depth: 150 }, undefined, config)
  expect(grown.problem).toBeUndefined()
  expect(grown.row.map(p => p.offset)).toEqual([20, 200])
  expect(previewResize(row, 'a', { thickness: 120, height: 220, depth: 150 }, undefined, config).row[0].offset).toBe(0)
  const lying = [copy('s', 1, 0, { orientation: 'stacked', dimensions: { thickness: 30, height: 110, depth: 100 } })]
  expect(() => previewMove(lying, 'new', { shelf: 1, stackOn: 'copy-s' }, undefined, undefined, undefined, config)).toThrow(/divider/)

  for (const option of suggestAlternatives(row, 'new', 1, undefined, undefined, 'face-out', undefined, config)) {
    if (option.kind !== 'shelf' || option.position.shelf !== 1) continue
    expect(option.position.offset).toBeGreaterThanOrEqual(132)
  }
  expect(caseShelves(config)[0].map(p => p.offset)).toEqual([0, 30, 60, 90, 150, 180, 210, 240, 270])
  expect(() => validateArrangement([copy('x', 1, 100)], new Set(['x']), undefined, undefined, [{ ...defaultBookcase, config }]))
    .toThrow(PlacementConflict)
})

test('shelves of different heights take only the books that fit them', () => {
  const config = built({ shelfHeights: [150, 300] })
  const tall = copy('tall', 2, 0, { dimensions: { thickness: 30, height: 280, depth: 150 } })
  expect(() => previewMove([tall], 'tall', { shelf: 1, offset: 0 }, undefined, undefined, undefined, config))
    .toThrow(/280 mm tall, but the shelf clears 150 mm/)
  expect(suggestAlternatives([tall], 'tall', 1, undefined, undefined, undefined, undefined, config)
    .every(option => option.kind === 'desk' || option.position.shelf === 2)).toBe(true)
  expect(() => previewGroupMove([tall, copy('b', 2, 30)], ['tall', 'b'], { shelf: 1, mode: 'align', alignment: 'left' },
    undefined, undefined, config)).toThrow(/shelf 1 clears 150 mm/)
  expect(() => previewMove([], 'x', { shelf: 3, offset: 0 }, undefined, undefined, undefined, config)).toThrow(PlacementConflict)
})

test('quick positions appear only where the book can stand upright', () => {
  const open = (config: BookcaseConfig, dimensions = defaultDimensions) => caseShelves(config)
    .map(row => row.filter(position => hasOpenQuickSlot([], undefined, position, config, dimensions)).length)
  expect(open(defaultBookcaseConfig)).toEqual([10, 10, 10])
  expect(open(built({ shelfHeights: [150, 220, 219] }))).toEqual([0, 10, 0])
  expect(open(built({ shelfHeights: [150, 220] }), { ...defaultDimensions, height: 150 })).toEqual([10, 10])
  expect(open(built({ depth: 120 }))).toEqual([10, 10, 10])

  // With no quick position left at all, the nook opens the shelf editor, where a book can lie down.
  const short = built({ shelfHeights: [150, 150] })
  expect(open(short)).toEqual([0, 0])
  expect(open(built({ depth: 110 }))).toEqual([0, 0, 0])
  expect(previewMove([], 'new', { shelf: 1, offset: 0, orientation: 'stacked' }, undefined, undefined, undefined, short))
    .toMatchObject([{ orientation: 'stacked' }])
})

test('saved edits, arrivals and organizing follow the customized case', async () => {
  const history = new ShelfHistory()
  const books = []
  for (const title of ['Tehanu', 'Gifts', 'Voices']) books.push(await add(title))
  const config = built({ width: 330, shelfHeights: [150, 225, 225, 225], dividers: [divider(2, 60)] })
  const empty = await history.customizeBookcase(await openLibrary(), main, config)
  await expect(placeBook(books[0].id, { shelf: 1, offset: 0 })).rejects.toThrow('the shelf clears 150 mm')
  await expect(placeBook(books[0].id, { shelf: 2, offset: 60 })).rejects.toThrow(/divider/)
  let library = await placeBook(books[0].id, { shelf: 4, offset: 300 })
  expect(at(library, books[0].id)).toMatchObject({ shelf: 4, offset: 300 })
  library = await setShelfLocked(4, true)
  await expect(setShelfLocked(5, true)).rejects.toThrow(PlacementConflict)
  await expect(reserveGap({ shelf: 2, offset: 50, width: 20 })).rejects.toThrow(/divider/)

  // Shelf 1 is too low; two 30 mm books fill the first bay of shelf 2.
  const arrivals = previewArrivals(library)
  expect(arrivals.shelves).toHaveLength(4)
  expect(arrivals.shelves[1].usableMm).toBe(318)
  expect(arrivals.items.map(item => [item.suggested?.shelf, item.suggested?.offset]).sort()).toEqual([[2, 0], [2, 30]])
  const plan = previewOrganization(empty)
  expect(plan.placements.map(p => 'shelf' in p && [p.shelf, p.offset])).toEqual([[2, 0], [2, 30], [2, 72]])
  const organized = await history.confirmOrganization(library, previewOrganization(library))
  expect(shelfRow(organized.placements, 2)).toHaveLength(2)

  library = await history.confirm(organized.placements, books[1].id, { shelf: 3, offset: 300 }, organized.protection, undefined, main, config)
  expect(at(library, books[1].id)).toMatchObject({ shelf: 3, offset: 300 })
})

test('a transfer honors the size and dividers of the receiving bookcase', async () => {
  const { library } = await loaded()
  const history = new ShelfHistory()
  const added = await history.addBookcase(library, { x: -1.55, z: 1.165, facing: 'north' })
  const other = added.bookcases![1].id
  const small = await history.customizeBookcase(added, other, built({ width: 270, shelfHeights: [225, 120], dividers: [divider(1, 50)] }))
  const plan = planBookcaseTransfer(small, main, other)
  expect(plan.preserved + plan.relocated + plan.overflow.length).toBe(6)
  expect(plan.droppedLocks).toEqual([3])
  validateArrangement(plan.placements, new Set(library.books.map(b => b.id)), plan.protection, plan.groups, small.bookcases)
  expect(casePlacements(plan.placements, other).every(p => p.shelf <= 2 && p.offset < 270)).toBe(true)
})

test('a saved layout survives resizing the bookcase and says why it cannot be restored yet', async () => {
  const history = new ShelfHistory()
  const book = await add('Tehanu')
  await placeBook(book.id, { shelf: 3, offset: 270 })
  const before = await openLibrary()
  const organized = await history.confirmOrganization(before, previewOrganization(before))
  const id = organized.layoutSnapshots![0].id
  const small = await history.customizeBookcase(organized, main, built({ width: 270 }))
  expect(small.layoutSnapshots).toHaveLength(1)
  await expect(history.restoreLayoutSnapshot(small, id)).rejects.toThrow(/bookcase of another size/)
  await verifyCatalog(await exportCatalog())
  const back = await history.undo()
  expect(at(await history.restoreLayoutSnapshot(back, id), book.id)).toMatchObject({ shelf: 3, offset: 270 })
})

test('customized bookcases travel as version 25 and are refused in older or damaged files', async () => {
  const { history, library } = await loaded()
  expect(JSON.parse(await exportCatalog()).version).toBeLessThan(24)
  const moved = await history.moveBookcase(library, main, { x: 2.365, z: 0.45, facing: 'west' })
  expect(JSON.parse(await exportCatalog()).version).toBe(24)
  await history.undo()
  const saved = await history.customizeBookcase(library, main, built({ width: 330, dividers: [divider(1, 120)], finish: 'warm-cherry' }))
  const file = await exportCatalog()
  expect(JSON.parse(file).version).toBe(25)
  await expect(verifyCatalog(JSON.stringify({ ...JSON.parse(file), version: 24 }))).rejects.toThrow()

  const rewrite = async (config: unknown) => {
    const data = JSON.parse(await encodeCatalog({ ...saved, bookcases: [{ ...defaultBookcase, config: config as BookcaseConfig }] }))
    return JSON.stringify(data)
  }
  for (const broken of [null, {}, built({ width: 100 }), built({ width: 240 }), built({ dividers: [divider(1, 10)] }), built({ dividers: [divider(1, 20)], width: 330 })]) {
    await expect(verifyCatalog(await rewrite(broken))).rejects.toThrow()
  }

  vi.stubGlobal('indexedDB', new IDBFactory())
  await restoreCatalog(file)
  expect(byId(await openLibrary())).toEqual(byId(saved))
  expect(moved.bookcases).toHaveLength(1)
})

test('rules and saved layouts made for a customized bookcase still need version 25 once it is reset', async () => {
  const refusedBefore25 = async () => {
    const file = await exportCatalog()
    const data = JSON.parse(file)
    expect(data.library.bookcases).toBeUndefined()
    expect(data.version).toBe(25)
    await expect(verifyCatalog(JSON.stringify({ ...data, version: 24 }))).rejects.toThrow('Unsupported bookcase customization.')
    await verifyCatalog(file)
  }
  const history = new ShelfHistory()
  const book = await add('Tehanu')
  const four = await history.customizeBookcase(await openLibrary(), main, built({ shelfHeights: [225, 225, 225, 225] }))
  await setShelfPlacementRule(4, { order: 'title' })
  await history.customizeBookcase(four, main, defaultBookcaseConfig)
  await refusedBefore25()

  await setShelfPlacementRule(4, null)
  const { collections } = await createManualCollection('Earthsea', [book.id])
  await assignCollectionDestination(collections![0].id, { scope: 'shelf', shelf: 4 })
  await refusedBefore25()
  await assignCollectionDestination(collections![0].id, { scope: 'shelf', shelf: 3 })
  expect(JSON.parse(await exportCatalog()).version).toBe(20)
  await assignCollectionDestination(collections![0].id, null)

  // Organizing saves the layout it replaces, here with a book past 300 mm.
  const wide = await history.customizeBookcase(await openLibrary(), main, built({ width: 330 }))
  await placeBook(book.id, { shelf: 1, offset: 300 })
  const placed = await openLibrary()
  const organized = await history.confirmOrganization(placed, previewOrganization(placed))
  expect(wide.layoutSnapshots).toBeUndefined()
  expect(at({ ...placed, placements: organized.layoutSnapshots![0].placements }, book.id).offset).toBe(300)
  await history.customizeBookcase(organized, main, defaultBookcaseConfig)
  await refusedBefore25()

  // Every other way a saved layout can exceed the original case.
  const { layoutSnapshots, ...library } = await openLibrary()
  const saved = layoutSnapshots![0]
  const versionWith = async (change: Partial<typeof saved>) => JSON.parse(await encodeCatalog({
    ...library, layoutSnapshots: [{ ...saved, placements: [copy(book.id, 1, 0)], ...change }],
  })).version
  const size = (dimensions: object) => ({
    placements: [copy(book.id, 1, 0, { dimensions: { ...defaultDimensions, ...dimensions } })],
  })
  expect(await versionWith({})).toBe(19)
  expect(await versionWith(size({ height: 225, depth: 210 }))).toBe(21)
  for (const change of [
    { placements: [copy(book.id, 4, 0)] }, size({ height: 226 }), size({ depth: 211 }),
    { placements: ['a', 'b'].map((id, i) => copy(id, 1, 0, {
      orientation: 'stacked', dimensions: { ...defaultDimensions, thickness: 113 }, ...(i ? { elevation: 113 } : {}),
    })) },
    { protection: { lockedShelves: [4], reservedGaps: [] } },
    { protection: { lockedShelves: [], reservedGaps: [{ id: 'g', shelf: 4, offset: 0, width: 30 }] } },
    { protection: { lockedShelves: [], reservedGaps: [{ id: 'g', shelf: 1, offset: 280, width: 30 }] } },
  ]) expect(await versionWith(change)).toBe(25)
})

test('a bookend stands clear of dividers and case sides', () => {
  // The free end of this row runs into a divider 30 mm away, so the bookend takes the other end.
  const row = [copy('a', 1, 90)]
  expect(bookend(row, 1)).toEqual({ x: expect.closeTo(-0.03), side: 1 })
  expect(bookend(row, 1, built({ dividers: [divider(1, 150)] }))).toMatchObject({ side: -1 })
  expect(bookend(row, 1, built({ dividers: [divider(1, 50), divider(1, 150)] }))).toBeUndefined()
})
