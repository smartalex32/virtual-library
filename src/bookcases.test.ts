import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { encodeCatalog, verifyCatalog } from './backup'
import {
  planBookcaseTransfer, previewBookcaseAdd, previewBookcaseMove, previewBookcaseRemoval, turnBookcase, validateRoomBookcases,
} from './bookcases'
import {
  addCompletedBook, addToLibrary, exportCatalog, openLibrary, placeBook, reserveGap, restoreCatalog, saveNote,
  saveOverallRating, saveShelfGroup, setBookcasePlacementRule, setBookLocked, setShelfLocked, ShelfHistory,
  type GuestLibrary,
} from './catalog'
import { canStand, route, routeToPoint } from './navigation'
import {
  casePlacements, caseProtection, caseView, defaultDimensions, isShelved, placementCaseId, PlacementConflict, validateArrangement,
} from './nook'
import { previewArrivals } from './destinations'
import { previewOrganization } from './organize'
import {
  bookcaseFootprint, bookcasePresets, defaultBookcase, DEFAULT_BOOKCASE_ID as main, doorways, facingNormal,
  obstacles, roomStops, roomZones, zones, type Bookcase, type BookcasePose,
} from './scene/layout'

beforeEach(() => { vi.stubGlobal('indexedDB', new IDBFactory()) })
afterEach(() => { vi.unstubAllGlobals() })

const preset = (id: string) => bookcasePresets.find(p => p.id === id)!
const frontLeft: BookcasePose = { x: -1.55, z: 1.165, facing: 'north' }
const add = (title: string) => addCompletedBook({ title, author: 'Ursula K. Le Guin', completed: true })
const at = (library: GuestLibrary, bookId: string) => library.placements.find(p => p.bookId === bookId)
const relative = (library: GuestLibrary, caseId: string) => casePlacements(library.placements, caseId)
  .map(({ caseId: _, ...copy }) => copy)
  .sort((a, b) => a.copyId.localeCompare(b.copyId))
const byId = (library: GuestLibrary) => ({
  ...library, placements: [...library.placements].sort((a, b) => a.bookId.localeCompare(b.bookId)),
})

/** Upright, face-out and stacked copies, a locked book and shelf, a gap, a group and a desk copy. */
async function loaded() {
  const history = new ShelfHistory()
  const books = []
  for (const title of ['Tehanu', 'Gifts', 'Voices', 'Powers', 'Malafrena', 'Lavinia']) books.push(await add(title))
  const [upright, faced, base, top, held, desk] = books
  let library = await openLibrary()
  const shelve = async (id: string, target: Parameters<ShelfHistory['confirm']>[2]) => {
    library = await history.confirm(library.placements, id, target, library.protection)
  }
  await shelve(upright.id, { shelf: 1, offset: 37 })
  await shelve(faced.id, { shelf: 1, offset: 120, orientation: 'face-out' })
  await shelve(base.id, { shelf: 2, offset: 10, orientation: 'stacked' })
  await shelve(top.id, { shelf: 2, stackOn: at(library, base.id)!.copyId })
  await shelve(held.id, { shelf: 3, offset: 200 })
  await shelve(desk.id, { shelf: 3, offset: 0 })
  library = await history.toDesk(library.placements, desk.id)
  await saveShelfGroup([upright.id, faced.id], 'Pair')
  await setBookLocked(upright.id, true)
  await reserveGap({ shelf: 2, offset: 260, width: 40, label: 'Sequel' })
  library = await setShelfLocked(3, true)
  return { history: new ShelfHistory(), books, library }
}

test('a loaded bookcase moves with every copy, lock, gap and group in place, and undo returns it', async () => {
  const { history, library } = await loaded()
  const moved = await history.moveBookcase(library, main, preset('left-front'))
  expect(moved.bookcases).toEqual([{ ...defaultBookcase, x: -2.365, z: 0.45, facing: 'east' }])
  const { bookcases: _, ...contents } = moved
  expect(contents).toEqual(library)
  expect(await openLibrary()).toEqual(moved)
  // The room follows: the old approach is no longer a stop and the new one is.
  expect(roomZones(moved.bookcases).Bookcase).toEqual({ x: -1.35, z: 0.45 })
  expect(route(zones.Entrance, 'Bookcase', moved.bookcases).at(-1)).toEqual({ x: -1.35, z: 0.45 })
  expect(canStand({ x: 2.05, z: -1.8 })).toBe(false)
  expect(canStand({ x: 2.05, z: -1.8 }, moved.bookcases)).toBe(true)

  expect(await history.undo()).toEqual(library)
  expect(await history.redo()).toEqual(moved)
  // Returning to the original place leaves no layout record behind.
  expect(await history.moveBookcase(moved, main, defaultBookcase)).toEqual(library)
})

test('the original room is comfortable and every preset keeps its doors and routes clear', () => {
  expect(validateRoomBookcases([defaultBookcase])).toEqual({})
  expect(bookcaseFootprint(defaultBookcase)).toEqual({ minX: 2.03, maxX: 2.4, minZ: -2.2, maxZ: -1.4 })
  expect(obstacles).toContainEqual(bookcaseFootprint(defaultBookcase))
  expect(roomZones()).toEqual(zones)
  for (const pose of bookcasePresets) {
    expect(previewBookcaseMove(undefined, main, pose), pose.label).toMatchObject({ status: 'valid' })
  }
  expect(facingNormal('west')).toEqual({ x: -1, z: 0 })
  expect(facingNormal('north')).toEqual({ x: 0, z: -1 })
})

test('a bookcase cannot stand in a doorway, the furniture, a pilaster or a wall', async () => {
  const problem = (x: number, z: number, facing: BookcasePose['facing']) =>
    previewBookcaseMove(undefined, main, { x, z, facing }).problem
  expect(problem(-0.3, 1.165, 'north')).toMatch(/^Blocked doorway: .*Entrance/)
  expect(problem(2.365, -3.6, 'west')).toMatch(/^Blocked doorway: .*inner door/)
  expect(problem(-1.35, -2.5, 'south')).toMatch(/overlaps the armchair/)
  expect(problem(2.365, -0.6, 'west')).toMatch(/pilaster/)
  expect(problem(2.6, -1.8, 'west')).toMatch(/past the walls/)
  expect(problem(NaN, 0, 'west')).toMatch(/Enter a position/)
  // Facing the wall leaves nobody room to reach the shelves.
  expect(problem(1.9, 0.5, 'east')).toMatch(/^Blocked shelves/)
  // Turning in place never pushes the case through a wall.
  const turned = turnBookcase(defaultBookcase, 'north')
  expect(problem(turned.x, turned.z, turned.facing)).toBeUndefined()

  const { history, library } = await loaded()
  await expect(history.moveBookcase(library, main, { x: -0.3, z: 1.165, facing: 'north' })).rejects.toThrow('Blocked doorway')
  expect(await openLibrary()).toEqual(library)
  expect(history.canUndo).toBe(false)
})

test('cutting off a walking route is refused even though every stop could be teleported to', () => {
  // Behind the armchair there is room to stand at the shelves, but no way to walk there.
  const pocket = previewBookcaseMove(undefined, main, { x: -1.05, z: -3.6, facing: 'west' })
  expect(pocket.problem).toMatch(/^Blocked route: .*front of Walnut bookcase/)
  const front = { x: -2.065, z: -3.6 }
  expect(canStand(front, pocket.bookcases)).toBe(true)
  expect(routeToPoint(zones.Entrance, front, pocket.bookcases)).toEqual([])
  expect(previewBookcaseMove(undefined, main, { x: -0.3, z: -3.6, facing: 'west' }).problem)
    .toMatch(/^Blocked route: .*window/)

  // A row of cases across the room seals off the inner door behind it.
  const row: Bookcase[] = [-0.05, 0.95, 1.95].map((x, i) => ({ id: `row-${i}`, name: `Row ${i + 1}`, x, z: -2.6, facing: 'south' }))
  expect(validateRoomBookcases(row).problem).toMatch(/^Blocked doorway: no walking route reaches the inner door/)
  expect(canStand(doorways.inner.approach, row)).toBe(true)
  expect(validateRoomBookcases(row.slice(0, 2)).problem).toBeUndefined()

  // Two cases face to face leave nowhere to stand at the shelves.
  expect(previewBookcaseAdd(undefined, { x: 1.4, z: -1.8, facing: 'east' }).problem).toMatch(/^Blocked shelves/)
})

test('a tight passage warns but can still be confirmed', async () => {
  const tight = previewBookcaseMove(undefined, main, { x: 0.15, z: -3.6, facing: 'west' })
  expect(tight).toMatchObject({ status: 'narrow', warning: expect.stringMatching(/^Narrow route/) })
  expect(tight.problem).toBeUndefined()
  const saved = await new ShelfHistory().moveBookcase(await openLibrary(), main, tight.entry)
  expect(saved.bookcases).toEqual(tight.bookcases)
})

test('removing a loaded bookcase can transfer it exactly, and undo restores both cases', async () => {
  const { history, library } = await loaded()
  const two = await history.addBookcase(library, frontLeft)
  const [first, second] = two.bookcases!
  expect(second).toMatchObject({ name: 'Walnut bookcase 2', ...frontLeft })
  expect(roomStops(two.bookcases).map(stop => stop.name)).toEqual(['Entrance', 'Armchair', 'Window', 'Bookcase', 'Case 2'])

  const before = structuredClone(two)
  const removal = previewBookcaseRemoval(two, first.id)
  expect(removal.copies).toHaveLength(5)
  expect(removal.locked).toBe(2)
  expect(removal.transfers).toHaveLength(1)
  expect(removal.transfers[0]).toMatchObject({ preserved: 5, relocated: 0, overflow: [], droppedLocks: [], droppedGaps: [] })
  // Cancelling is simply not confirming: looking changes nothing.
  expect(two).toEqual(before)
  expect(await openLibrary()).toEqual(two)

  const saved = await history.removeBookcase(two, first.id, { mode: 'transfer', targetCaseId: second.id })
  expect(saved.bookcases).toEqual([second])
  expect(relative(saved, second.id)).toEqual(relative(library, main))
  expect(caseProtection(saved.protection, second.id)).toEqual({
    lockedShelves: [3], reservedGaps: [{ ...library.protection!.reservedGaps[0], caseId: second.id }],
  })
  expect(saved.groups).toEqual(library.groups)
  expect(saved.books).toEqual(library.books)
  expect(byId(await history.undo())).toEqual(byId(two))
  expect(byId(await history.redo())).toEqual(byId(saved))
  await history.undo()
  expect(byId(await history.undo())).toEqual(byId(library))
})

test('a transfer into a busy bookcase moves only colliding copies and reports the overflow', async () => {
  const { history, library } = await loaded()
  let saved = await history.addBookcase(library, frontLeft)
  const target = saved.bookcases![1].id
  const place = async (title: string, shelf: number, offset: number, dimensions?: { thickness: number; height: number; depth: number }) => {
    const book = await add(title)
    saved = await openLibrary()
    const view = caseView(saved, target)
    saved = await history.confirm(view.placements, book.id, { shelf, offset }, view.protection, dimensions, target)
    return book
  }
  // One neighbour overlaps “Tehanu” on shelf 1; full shelves 2 and 3 leave the stack nowhere to go.
  const neighbour = await place('Always Coming Home', 1, 30)
  const wide = { thickness: 110, height: 200, depth: 150 }
  await place('A', 2, 0, wide)
  await place('B', 2, 110, wide)
  await place('C', 3, 0, wide)
  await place('D', 3, 230, { ...wide, thickness: 60 })
  expect(placementCaseId(at(saved, neighbour.id) as never)).toBe(target)
  expect(at(saved, neighbour.id)).toMatchObject({ shelf: 1, offset: 30 })

  const plan = planBookcaseTransfer(saved, main, target)
  const titles = new Map(saved.books.map(book => [book.id, book.title]))
  expect(plan.overflow.map(copy => titles.get(copy.bookId))).toEqual(['Voices', 'Powers'])
  expect(plan.preserved + plan.relocated).toBe(3)
  expect(plan.preserved).toBe(2)
  expect(plan.droppedLocks).toEqual([3])
  const after = await history.removeBookcase(saved, main, { mode: 'transfer', targetCaseId: target })
  // Books already there never move, and overflowing ones stay in the catalog.
  for (const copy of casePlacements(saved.placements, target)) expect(at(after, copy.bookId)).toEqual(copy)
  expect(after.books).toEqual(saved.books)
  expect(after.placements).toHaveLength(saved.placements.length - 2)
  expect(byId(await history.undo())).toEqual(byId(saved))
})

test('a saved layout is refused while anything it protects stands on a removed bookcase', async () => {
  const { history, library } = await loaded()
  const two = await history.addBookcase(library, frontLeft)
  const second = two.bookcases![1].id
  const restore = (bookcases: Bookcase[], protection: GuestLibrary['protection']) => history.restoreLayoutSnapshot({
    ...two, bookcases,
    layoutSnapshots: [{ id: 'saved', name: 'Saved', createdAt: '2026-01-01T00:00:00.000Z', placements: [], protection }],
  }, 'saved')
  const gap = { id: 'gap', shelf: 1, offset: 0, width: 20 }
  const refused = 'This layout uses a bookcase that is no longer in the nook.'
  const [original, added] = two.bookcases!
  await expect(restore([added], { lockedShelves: [1], reservedGaps: [] })).rejects.toThrow(refused)
  await expect(restore([added], { lockedShelves: [], reservedGaps: [gap] })).rejects.toThrow(refused)
  await expect(restore([original], { lockedShelves: [], lockedByCase: { [second]: [1] }, reservedGaps: [] })).rejects.toThrow(refused)
  await expect(restore([original], { lockedShelves: [], reservedGaps: [{ ...gap, caseId: second }] })).rejects.toThrow(refused)
  expect(await openLibrary()).toEqual(two)
})

test('a bookcase id padded with spaces is refused on copies, locks and gaps', () => {
  const copy = {
    bookId: 'b', copyId: 'c', shelf: 1, offset: 0, orientation: 'upright' as const, dimensions: defaultDimensions,
  }
  const ids = new Set(['b'])
  expect(() => validateArrangement([{ ...copy, caseId: 'case' }], ids)).not.toThrow()
  for (const caseId of [' case', 'case ', ' ']) {
    expect(() => validateArrangement([{ ...copy, caseId }], ids)).toThrow('Invalid bookcase for a displayed copy.')
    expect(() => validateArrangement([], ids, { lockedShelves: [], lockedByCase: { [caseId]: [1] }, reservedGaps: [] }))
      .toThrow('Invalid bookcase locks.')
    expect(() => validateArrangement([], ids, { lockedShelves: [], reservedGaps: [{ id: 'g', shelf: 1, offset: 0, width: 9, caseId }] }))
      .toThrow('Invalid reserved gap.')
  }
})

test('unshelving on removal keeps every record and the desk copy, even with no bookcase left', async () => {
  const { history, books, library } = await loaded()
  await saveOverallRating(library.books.find(b => b.id === books[0].id)!, 4.5)
  const noted = await saveNote(books[0].id, null, { target: 'work', text: 'Kept safe', eventDate: null })
  const bare = await history.removeBookcase(noted, main, { mode: 'unshelve' })
  expect(bare.bookcases).toEqual([])
  expect(bare.books).toEqual(noted.books)
  expect(bare.placements).toEqual(noted.placements.filter(p => !isShelved(p)))
  expect(bare.placements).toHaveLength(1)
  expect(bare.protection).toBeUndefined()
  expect(await openLibrary()).toEqual(bare)
  expect(roomStops(bare.bookcases).map(stop => stop.name)).toEqual(['Entrance', 'Armchair', 'Window'])

  // Nothing assumes the original bookcase still stands.
  expect(previewArrivals(bare, { modeFilter: 'all', caseId: main }).readyCount).toBe(0)
  await expect(placeBook(books[0].id, { shelf: 1, offset: 0 })).rejects.toThrow('There is no bookcase')
  await expect(setShelfLocked(1, true)).rejects.toThrow(PlacementConflict)
  await expect(history.confirm([], books[0].id, { shelf: 1, offset: 0 })).rejects.toThrow('There is no bookcase')

  expect(byId(await history.undo())).toEqual(byId(noted))
  await history.redo()
  await setBookcasePlacementRule({ mode: 'automatic' })
  expect((await addToLibrary({ title: 'Orsinia', author: 'Le Guin', completed: true })).placements).toHaveLength(1)
})

test('shelves of different bookcases are edited independently', async () => {
  const { history, books, library } = await loaded()
  let saved = await history.addBookcase(library, frontLeft)
  const second = saved.bookcases![1].id
  const extra = await add('Orsinia')
  // Shelf 3 of the first case is locked. The same shelf of the second is free.
  saved = await placeBook(extra.id, { shelf: 3, offset: 210 }, second)
  expect(at(saved, extra.id)).toMatchObject({ shelf: 3, offset: 210, caseId: second })
  await setShelfLocked(1, true, second)
  saved = await reserveGap({ shelf: 3, offset: 0, width: 30 }, second)
  expect(saved.protection).toMatchObject({ lockedShelves: [3], lockedByCase: { [second]: [1] } })

  const view = caseView(saved, second)
  saved = await history.confirm(view.placements, extra.id, { shelf: 2, offset: 0 }, view.protection)
  expect(at(saved, extra.id)).toMatchObject({ shelf: 2, offset: 0, caseId: second })
  expect(relative(saved, main)).toEqual(relative(library, main))

  const plan = previewOrganization(saved, { caseId: second, order: 'title' as never })
  expect(plan.moves.map(move => move.bookId)).not.toContain(books[1].id)
  expect(plan.placements.filter(isShelved).every(copy => placementCaseId(copy) === second)).toBe(true)
  expect(byId(await history.undo())).toMatchObject({ protection: saved.protection })
})

test('a version 24 backup restores moved, added and emptied rooms and refuses a blocked one', async () => {
  const { history, library } = await loaded()
  expect(JSON.parse(await encodeCatalog(library)).version).toBeLessThan(24)
  const moved = await history.moveBookcase(library, main, preset('right-front'))
  let saved = await history.addBookcase(moved, frontLeft)
  const extra = await add('Orsinia')
  saved = await placeBook(extra.id, { shelf: 1, offset: 0 }, saved.bookcases![1].id)
  const file = await exportCatalog()
  expect(JSON.parse(file).version).toBe(24)
  vi.stubGlobal('indexedDB', new IDBFactory())
  expect(byId(await restoreCatalog(file))).toEqual(byId(saved))

  // Rewrite with a valid digest, as another writer of the format would.
  const rewrite = (edit: (library: GuestLibrary) => void) => {
    const next = structuredClone(saved)
    edit(next)
    return encodeCatalog(next)
  }
  for (const edit of [
    (l: GuestLibrary) => { Object.assign(l.bookcases![0], { x: -0.3, z: 1.165, facing: 'north' }) },
    (l: GuestLibrary) => { l.bookcases!.pop() },
    (l: GuestLibrary) => { l.bookcases![1].id = main },
    (l: GuestLibrary) => { Object.assign(l.bookcases![0], { facing: 'up' }) },
  ]) await expect(verifyCatalog(await rewrite(edit))).rejects.toThrow()
  const old = JSON.parse(file)
  await expect(verifyCatalog(JSON.stringify({ ...old, version: 23 }))).rejects.toThrow('Unsupported bookcase layout')

  vi.stubGlobal('indexedDB', new IDBFactory())
  const empty = await new ShelfHistory().removeBookcase(await openLibrary(), main, { mode: 'unshelve' })
  expect((await verifyCatalog(await exportCatalog())).bookcases).toEqual([])
  expect(empty.bookcases).toEqual([])
})
