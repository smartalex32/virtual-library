import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  addCompletedBook, applyEditionEnrichment, assignCollectionDestination, createManualCollection, listCompletedBooks, openLibrary, placeBook,
  releaseGap, reserveGap, saveShelfGroup, saveVolumeBinding, searchCompletedBooks, setBookLocked, setShelfLocked,
  ShelfHistory, ungroupCopies,
  type GuestLibrary,
} from './catalog'
import { previewArrivals } from './destinations'
import { defaultDimensions, isShelved, shelves, shelfRow, validateArrangement } from './nook'
import { previewOrganization } from './organize'
import { historyOf } from './reading'

const book = { title: 'The Dispossessed', author: 'Ursula K. Le Guin', completed: true }

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory())
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

test('a new guest catalog reopens with one completed book and its unknown details intact', async () => {
  expect(await listCompletedBooks()).toEqual([])

  const saved = await addCompletedBook({
    title: '  The Dispossessed ',
    author: ' Ursula K. Le Guin  ',
    completed: true,
  })

  expect(saved).toEqual({
    ...book,
    id: expect.any(String),
    completionDate: null,
    edition: null,
    isbn: null,
    cover: null,
  })
  expect(await listCompletedBooks()).toEqual([saved])
})

test.each([
  { ...book, title: '  ' },
  { ...book, author: '\t' },
  { ...book, completed: false },
])('rejects an incomplete entry %o without saving it', async (input) => {
  await expect(addCompletedBook(input)).rejects.toThrow()
  expect(await listCompletedBooks()).toEqual([])
})

test('lists the most recently added book first without guessing completion dates', async () => {
  const first = await addCompletedBook(book)
  const next = await addCompletedBook({ ...book, title: 'The Lathe of Heaven' })

  expect(next.id).not.toBe(first.id)
  expect(await listCompletedBooks()).toEqual([next, first])
})

test('an aborted local save reports failure even if the write request succeeded', async () => {
  const first = await addCompletedBook(book)
  const add = IDBObjectStore.prototype.add
  vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementationOnce(function (
    this: IDBObjectStore,
    value,
  ) {
    const request = add.call(this, value)
    request.addEventListener('success', () => this.transaction.abort())
    return request
  })

  await expect(addCompletedBook({ ...book, title: 'The Lathe of Heaven' })).rejects.toThrow()
  expect(await listCompletedBooks()).toEqual([first])
})

test('unavailable storage reports a failure for both reading and saving', async () => {
  vi.stubGlobal('indexedDB', undefined)
  await expect(listCompletedBooks()).rejects.toThrow()
  await expect(addCompletedBook(book)).rejects.toThrow()
})

test('placing a completed book preserves the catalog and reopens at the same position', async () => {
  const saved = await addCompletedBook(book)
  const position = shelves[1][4]
  expect(await openLibrary()).toEqual({ books: [saved], placements: [] })
  const library = await placeBook(saved.id, position)
  expect(library.books).toEqual([saved])
  expect(library.placements).toEqual([expect.objectContaining({ bookId: saved.id, ...position })])
  expect(await placeBook(saved.id, position)).toEqual(library)
  await expect(placeBook(saved.id, shelves[0][0])).rejects.toThrow()
  expect(await openLibrary()).toEqual(library)
})

test('two readers of the same local save cannot claim the same space', async () => {
  const first = await addCompletedBook(book)
  const second = await addCompletedBook({ ...book, title: 'The Tombs of Atuan' })
  const claims = await Promise.allSettled([first, second].map(b => placeBook(b.id, shelves[0][0])))
  expect(claims.filter(c => c.status === 'fulfilled')).toHaveLength(1)
  const library = await openLibrary()
  expect(library.placements).toHaveLength(1)
  const other = library.placements[0].bookId === first.id ? second : first
  expect((await placeBook(other.id, shelves[0][1])).placements).toHaveLength(2)
})

test('a placement needs a real completed book and a valid shelf position', async () => {
  const saved = await addCompletedBook(book)
  await expect(placeBook('unknown', shelves[0][0])).rejects.toThrow()
  await expect(placeBook(saved.id, { shelf: 1, offset: -1 })).rejects.toThrow()
  await expect(placeBook(saved.id, { shelf: 4, offset: 0 })).rejects.toThrow()
  expect(await openLibrary()).toEqual({ books: [saved], placements: [] })
})

test('catalog search preserves original text and order across equivalent spellings', async () => {
  const first = await addCompletedBook({ ...book, author: 'Charlotte Brontë', title: 'Jane Eyre' })
  const next = await addCompletedBook({ ...book, author: 'Anne Brontë', title: 'Agnes Grey' })
  const books = await listCompletedBooks()

  expect(searchCompletedBooks(books, '  BRONTE\u0308 ')).toEqual([next, first])
  expect(searchCompletedBooks(books, 'ｊａｎｅ   ey')).toEqual([first])
  expect(searchCompletedBooks(books, '  ')).toEqual(books)
})

test('undo and redo restore the exact accepted row, including a new copy and displaced neighbors', async () => {
  const a = await addCompletedBook(book)
  const b = await addCompletedBook({ ...book, title: 'Tehanu' })
  const original = await placeBook(a.id, shelves[0][0])
  const history = new ShelfHistory()
  const inserted = await history.confirm(original.placements, b.id, { shelf: 1, offset: 4 })
  expect(shelfRow(inserted.placements, 1).find(p => p.bookId === a.id)?.offset).toBe(34)
  const moved = await history.confirm(inserted.placements, a.id, { shelf: 1, offset: 123 })
  expect(await history.undo()).toEqual(inserted)
  expect(await history.undo()).toEqual(original)
  expect(await history.redo()).toEqual(inserted)
  expect(await history.redo()).toEqual(moved)
  expect(await openLibrary()).toEqual(moved)
  await history.undo()
  await history.confirm(inserted.placements, b.id, { shelf: 1, offset: 200 })
  expect(history.canRedo).toBe(false)
})

test('another tab cannot invalidate a preview or undo and silently displace a book', async () => {
  const a = await addCompletedBook(book)
  const b = await addCompletedBook(book)
  const start = await placeBook(a.id, shelves[0][0])
  const history = new ShelfHistory()
  const moved = await history.confirm(start.placements, a.id, shelves[0][1])
  await placeBook(b.id, shelves[0][0])
  const concurrent = await openLibrary()
  await expect(history.confirm(moved.placements, a.id, shelves[0][0])).rejects.toThrow(/changed/)
  await expect(history.undo()).rejects.toThrow(/changed/)
  expect(await openLibrary()).toEqual(concurrent)
})

test('a failed multi-book save rolls back earlier writes and preserves redo', async () => {
  const a = await addCompletedBook(book)
  const b = await addCompletedBook(book)
  const original = await placeBook(a.id, shelves[0][0])
  const history = new ShelfHistory()
  const accepted = await history.confirm(original.placements, b.id, shelves[0][0])
  await history.undo()
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => { throw new Error('Full') })
  await expect(history.redo()).rejects.toThrow('Full')
  expect(await openLibrary()).toEqual(original)
  expect(await history.redo()).toEqual(accepted)
})

test('a desk move preserves one copy and its reading record, with reversible shelf space', async () => {
  const a = await addCompletedBook(book)
  const b = await addCompletedBook({ ...book, title: 'Tehanu' })
  const history = new ShelfHistory()
  await placeBook(b.id, shelves[1][8])
  const start = await history.confirm((await openLibrary()).placements, a.id, { shelf: 2, offset: 37 })
  const original = start.placements.find(p => p.bookId === a.id)!
  const moved = await history.toDesk(start.placements, a.id)
  expect(await openLibrary()).toEqual(moved)
  expect(moved.books).toEqual(start.books)
  expect(moved.placements).toHaveLength(2)
  expect(moved.placements.find(p => p.bookId === a.id)).toEqual({
    bookId: a.id, copyId: original.copyId, dimensions: original.dimensions, surface: 'desk', orientation: 'flat',
  })
  expect(await history.undo()).toEqual(start)
  expect(await history.redo()).toEqual(moved)
  const back = await history.confirm(moved.placements, a.id, shelves[2][0])
  expect(back.placements).toContainEqual({ ...original, ...shelves[2][0] })
  expect(await history.undo()).toEqual(moved)
  expect(await history.redo()).toEqual(back)
})

test('the desk cannot be claimed twice and a stale carry or undo cannot overwrite another move', async () => {
  const a = await addCompletedBook(book)
  const b = await addCompletedBook(book)
  await placeBook(a.id, shelves[0][0])
  const start = await placeBook(b.id, shelves[1][0])
  const history = new ShelfHistory()
  const other = new ShelfHistory()
  const shifted = await other.confirm(start.placements, a.id, shelves[0][2])
  await expect(history.toDesk(start.placements, a.id)).rejects.toThrow(/changed/)
  const moved = await history.toDesk(shifted.placements, a.id)
  await expect(other.toDesk(shifted.placements, b.id)).rejects.toThrow(/changed|occupied/)
  await expect(other.toDesk(moved.placements, b.id)).rejects.toThrow(/occupied/)
  await expect(other.undo()).rejects.toThrow(/changed/)
  expect(await openLibrary()).toEqual(moved)
  const c = await addCompletedBook(book)
  await placeBook(c.id, shelves[0][2])
  const reused = await openLibrary()
  await expect(history.undo()).rejects.toThrow(/changed/)
  expect(await openLibrary()).toEqual(reused)
})

test('a desk move that fails to save leaves the shelf intact and can be retried', async () => {
  const a = await addCompletedBook(book)
  const original = await placeBook(a.id, shelves[0][0])
  const history = new ShelfHistory()
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => { throw new Error('Full') })
  await expect(history.toDesk(original.placements, a.id)).rejects.toThrow('Full')
  expect(history.canUndo).toBe(false)
  expect(await openLibrary()).toEqual(original)
  await history.toDesk(original.placements, a.id)
  expect(await history.undo()).toEqual(original)
})

test('a full bookcase can free and refill one slot without counting the desk as shelf space', async () => {
  const history = new ShelfHistory()
  const books = []
  for (const position of shelves.flat()) {
    const added = await addCompletedBook({ ...book, title: 'Volume ' + (books.length + 1) })
    books.push(added)
    await placeBook(added.id, position)
  }
  const last = await addCompletedBook({ ...book, title: 'Volume 31' })
  const full = await openLibrary()
  const moved = await history.toDesk(full.placements, books[0].id)
  expect(moved.books).toEqual(full.books)
  expect(moved.placements).toHaveLength(30)
  const filled = await history.confirm(moved.placements, last.id, shelves[0][0])
  expect(filled.placements).toHaveLength(31)
  expect(shelfRow(filled.placements, 1)[0].bookId).toBe(last.id)
  expect(await history.undo()).toEqual(moved)
  expect(await history.undo()).toEqual(full)
})

test('shelf locks, book locks and reserved gaps survive reload and protect compaction with undo/redo', async () => {
  const a = await addCompletedBook({ ...book, title: 'Book A' })
  const b = await addCompletedBook({ ...book, title: 'Book B' })
  const c = await addCompletedBook({ ...book, title: 'Book C' })
  const d = await addCompletedBook({ ...book, title: 'Book D' })
  await placeBook(a.id, shelves[0][0])
  await placeBook(b.id, shelves[1][1])
  await placeBook(c.id, shelves[1][3])
  await placeBook(d.id, shelves[1][6])

  await setShelfLocked(1, true)
  await setBookLocked(c.id, true)
  await reserveGap({ shelf: 2, offset: 120, width: 30, label: 'Future sequel' })

  const reloaded = await openLibrary()
  expect(reloaded.protection).toEqual({
    lockedShelves: [1],
    reservedGaps: [{ id: expect.any(String), shelf: 2, offset: 120, width: 30, label: 'Future sequel' }],
  })
  expect(reloaded.placements.find(p => p.bookId === c.id)).toMatchObject({ locked: true })

  // Locked shelf prevents unlocking book or releasing gap, and blocks unshelving.
  await setShelfLocked(2, true)
  await expect(setBookLocked(c.id, false)).rejects.toThrow(/Shelf 2 is locked/)
  await expect(releaseGap(reloaded.protection!.reservedGaps[0].id)).rejects.toThrow(/Shelf 2 is locked/)
  const history = new ShelfHistory()
  await expect(history.display(await openLibrary(), c.id, { type: 'unshelve', bookId: c.id }))
    .rejects.toThrow(/Shelf 2 is locked/)
  const unlockedShelf2 = await setShelfLocked(2, false)
  await expect(history.display(unlockedShelf2, c.id, { type: 'unshelve', bookId: c.id }))
    .rejects.toThrow(/book is locked/)

  const compacted = await history.compact(unlockedShelf2.placements, 2, unlockedShelf2.protection)
  expect(shelfRow(compacted.placements, 2).map(p => [p.bookId, p.offset])).toEqual([
    [b.id, 0],
    [c.id, 90],
    [d.id, 150],
  ])
  expect(await history.undo()).toEqual(unlockedShelf2)
  expect(await history.redo()).toEqual(compacted)
  expect(await openLibrary()).toEqual(compacted)

  await expect(history.compact(compacted.placements, 2, compacted.protection)).rejects.toThrow(/already compact/)

  // Cross-shelf move and undo/redo work across shelves.
  const cross = await history.confirm(compacted.placements, d.id, shelves[2][0], compacted.protection)
  expect(shelfRow(cross.placements, 2).map(p => p.bookId)).toEqual([b.id, c.id])
  expect(shelfRow(cross.placements, 3).map(p => [p.bookId, p.offset])).toEqual([[d.id, 0]])
  expect(await history.undo()).toEqual(compacted)
  expect(await history.redo()).toEqual(cross)
})

test('another tab adding a reserved gap or lock rejects stale compaction, move or undo', async () => {
  const a = await addCompletedBook({ ...book, title: 'A' })
  const b = await addCompletedBook({ ...book, title: 'B' })
  const start = await placeBook(a.id, shelves[0][2])
  const history = new ShelfHistory()

  // Another tab reserves a gap before this tab compacts.
  await reserveGap({ shelf: 1, offset: 0, width: 30 })
  await expect(history.compact(start.placements, 1, start.protection)).rejects.toThrow(/changed/)

  // Another tab locks the shelf before undo.
  const latest = await openLibrary()
  const compacted = await history.compact(latest.placements, 1, latest.protection)
  expect(shelfRow(compacted.placements, 1)[0].offset).toBe(30)
  await setShelfLocked(1, true)
  await expect(history.undo()).rejects.toThrow(/changed/)
  expect(await openLibrary()).toEqual({ ...compacted, protection: { ...compacted.protection!, lockedShelves: [1] } })

  // Cross-shelf move rejects if destination shelf was locked concurrently.
  await setShelfLocked(1, false)
  const placedB = await placeBook(b.id, shelves[1][0])
  await setShelfLocked(1, true)
  await expect(history.confirm(placedB.placements, b.id, shelves[0][9], placedB.protection)).rejects.toThrow(/changed/)
})

async function stackOfThree() {
  const history = new ShelfHistory()
  const [base, middle, top] = [
    await addCompletedBook({ ...book, title: 'Base' }),
    await addCompletedBook({ ...book, title: 'Middle' }),
    await addCompletedBook({ ...book, title: 'Top' }),
  ]
  let library = await openLibrary()
  for (const copy of [base, middle, top]) {
    library = await history.confirm(library.placements, copy.id, { shelf: 1, offset: 20, orientation: 'stacked' })
  }
  return { history, library, base, middle, top }
}

const stackOf = (library: GuestLibrary) =>
  shelfRow(library.placements, 1).map(p => [p.bookId, p.elevation] as const)

test('unshelving a middle volume settles the stack, then undo, redo and reload keep it valid', async () => {
  const { history, library, base, middle, top } = await stackOfThree()
  expect(stackOf(library)).toEqual([[base.id, undefined], [middle.id, 30], [top.id, 60]])

  const unshelved = await history.display(library, middle.id, { type: 'unshelve', bookId: middle.id })
  expect(stackOf(unshelved)).toEqual([[base.id, undefined], [top.id, 30]])
  expect(await openLibrary()).toEqual(unshelved)
  validateArrangement(unshelved.placements, new Set([base.id, top.id]))

  const undone = await history.undo()
  expect(stackOf(undone)).toEqual([[base.id, undefined], [middle.id, 30], [top.id, 60]])
  expect((await openLibrary()).placements).toEqual(library.placements)
  expect(stackOf(await history.redo())).toEqual([[base.id, undefined], [top.id, 30]])
  expect(await openLibrary()).toEqual(unshelved)
})

test('archiving or moving a lower volume settles what rested above it and locks block the settling', async () => {
  const { history, library, base, middle, top } = await stackOfThree()
  const toDesk = await history.toDesk(library.placements, base.id)
  expect(stackOf(toDesk)).toEqual([[middle.id, undefined], [top.id, 30]])
  expect(stackOf(await history.undo())).toEqual(stackOf(library))

  const cross = await history.confirm(library.placements, middle.id, { shelf: 2, offset: 0, orientation: 'upright' })
  expect(stackOf(cross)).toEqual([[base.id, undefined], [top.id, 30]])
  expect(shelfRow(cross.placements, 2).map(p => p.bookId)).toEqual([middle.id])
  expect(stackOf(await history.undo())).toEqual(stackOf(library))

  const archived = await history.display(library, base.id, { type: 'archive' })
  expect(stackOf(archived)).toEqual([[middle.id, undefined], [top.id, 30]])

  const locked = await setBookLocked(top.id, true)
  await expect(history.display(locked, middle.id, { type: 'unshelve', bookId: middle.id }))
    .rejects.toThrow(/Unlock the locked book resting above/)
  await expect(history.toDesk(locked.placements, middle.id)).rejects.toThrow(/Unlock the locked book/)
  expect(await openLibrary()).toEqual(locked)
})

test('ShelfHistory.confirmGroup moves intact groups, refuses silent splits, and undoes/redoes split moves atomically', async () => {
  const a = await addCompletedBook({ ...book, title: 'Book 1' })
  const b = await addCompletedBook({ ...book, title: 'Book 2' })
  const c = await addCompletedBook({ ...book, title: 'Book 3' })
  await placeBook(a.id, shelves[0][0])
  await placeBook(b.id, shelves[0][1])
  let library = await placeBook(c.id, shelves[0][2])
  library = await saveShelfGroup([c.id, a.id, b.id], 'Earthsea')
  expect(library.groups).toHaveLength(1)
  expect(library.groups![0].name).toBe('Earthsea')

  const history = new ShelfHistory()
  const aligned = await history.confirmGroup(library.placements, [a.id, b.id, c.id], {
    shelf: 1, mode: 'align', alignment: 'distribute',
  })
  expect(shelfRow(aligned.placements, 1).map(p => [p.bookId, p.offset])).toEqual([
    [a.id, 0], [b.id, 135], [c.id, 270],
  ])
  expect(await history.undo()).toEqual(library)
  expect(await history.redo()).toEqual(aligned)

  // Crowd Shelf 2 to leave only 60 mm open.
  for (let i = 0; i < 8; i++) {
    const filler = await addCompletedBook({ ...book, title: `Filler ${i}` })
    await placeBook(filler.id, shelves[1][i])
  }
  const current = await openLibrary()

  // Attempting to move the 90 mm group onto Shelf 2 refuses without explicit split permission.
  await expect(history.confirmGroup(current.placements, [a.id, b.id, c.id], {
    shelf: 2, mode: 'position', offset: 0,
  })).rejects.toThrow(/Confirm splitting/)
  expect(await openLibrary()).toEqual(current)

  // Explicit permission splits across Shelf 2 and Shelf 3 in relative order, with atomic undo/redo.
  const split = await history.confirmGroup(current.placements, [a.id, b.id, c.id], {
    shelf: 2, mode: 'position', offset: 0,
  }, undefined, { allowSplit: true })
  expect(shelfRow(split.placements, 1)).toHaveLength(0)
  expect(shelfRow(split.placements, 2).slice(-2).map(p => p.bookId)).toEqual([a.id, b.id])
  expect(shelfRow(split.placements, 3).map(p => p.bookId)).toEqual([c.id])
  expect(split.groups![0].copyIds).toHaveLength(3)

  expect(await history.undo()).toEqual(current)
  expect(await history.redo()).toEqual(split)
  expect(await openLibrary()).toEqual(split)

  // Stale preview rejects concurrent move on Shelf 3.
  const intruder = await addCompletedBook({ ...book, title: 'Intruder' })
  await placeBook(intruder.id, shelves[2][1])
  await expect(history.undo()).rejects.toThrow(/changed/)
})

test('saved groups prune when members leave shelves, restore on undo, and can be ungrouped explicitly', async () => {
  const a = await addCompletedBook({ ...book, title: 'First' })
  const b = await addCompletedBook({ ...book, title: 'Second' })
  await placeBook(a.id, shelves[0][0])
  await placeBook(b.id, shelves[0][1])
  const grouped = await saveShelfGroup([a.id, b.id], 'Duo')
  expect(grouped.groups).toHaveLength(1)

  const history = new ShelfHistory()
  const onDesk = await history.toDesk(grouped.placements, a.id)
  expect(onDesk.groups).toBeUndefined()
  expect(await history.undo()).toEqual(grouped)
  expect(await history.redo()).toEqual(onDesk)

  const restored = await history.undo()
  const unshelved = await history.display(restored, b.id, { type: 'unshelve', bookId: b.id })
  expect(unshelved.groups).toBeUndefined()
  const undoneUnshelve = await history.undo()
  expect(undoneUnshelve.placements).toEqual(restored.placements)
  expect(undoneUnshelve.groups).toEqual(restored.groups)

  const ungrouped = await ungroupCopies(grouped.groups![0].id)
  expect(ungrouped.groups).toBeUndefined()
  expect(ungrouped.placements).toEqual(restored.placements)
})

test('ShelfHistory.confirmGroup refuses splitting a saved group via partial selection unless allowSplit is true', async () => {
  const a = await addCompletedBook({ ...book, title: 'One' })
  const b = await addCompletedBook({ ...book, title: 'Two' })
  const c = await addCompletedBook({ ...book, title: 'Three' })
  await placeBook(a.id, shelves[0][0])
  await placeBook(b.id, shelves[0][1])
  await placeBook(c.id, shelves[0][2])
  const grouped = await saveShelfGroup([a.id, b.id, c.id], 'Trilogy')

  const history = new ShelfHistory()
  // Refused even when caller omits options.groups (enforced under write lock against stored groups).
  await expect(history.confirmGroup(grouped.placements, [a.id, b.id], {
    shelf: 3, mode: 'position', offset: 0,
  })).rejects.toThrow(/Moving only part of saved group “Trilogy” splits it across shelves/)
  expect(await openLibrary()).toEqual(grouped)

  const permitted = await history.confirmGroup(grouped.placements, [a.id, b.id], {
    shelf: 3, mode: 'position', offset: 0,
  }, undefined, { allowSplit: true, groups: grouped.groups })
  expect(shelfRow(permitted.placements, 1).map(p => p.bookId)).toEqual([c.id])
  expect(shelfRow(permitted.placements, 3).map(p => p.bookId)).toEqual([a.id, b.id])
  expect(await history.undo()).toEqual(grouped)
  expect(await history.redo()).toEqual(permitted)
})

test('saveVolumeBinding updates appearance and recorded dimensions without shifting neighbors, and ShelfHistory.resize supports undo and redo', async () => {
  const a = await addCompletedBook({ ...book, title: 'Alpha' })
  const b = await addCompletedBook({ ...book, title: 'Beta' })
  const c = await addCompletedBook({ ...book, title: 'Oversized' })
  await placeBook(a.id, shelves[0][0])
  await placeBook(b.id, shelves[0][1])

  const customPng = new Blob([
    Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')),
  ], { type: 'image/png' })

  const customized = await saveVolumeBinding(a.id, a.id, {
    binding: {
      palette: 'walnut',
      coverStyle: 'audiobook-square',
      spineType: 'bold-display',
      material: 'leather',
      formatMarker: 'audiobook',
      wear: 'well-loved',
      coverImage: customPng,
      frameSquareArt: true,
    },
    recordedDimensions: { thickness: 48, height: 195, depth: 140 },
  })
  // Neighbors and placed display size remain completely untouched when recording catalog dimensions.
  expect(customized.placements.find(p => p.bookId === a.id)?.dimensions).toEqual(defaultDimensions)
  expect(shelfRow(customized.placements, 1).map(p => [p.bookId, p.offset])).toEqual([
    [a.id, 0],
    [b.id, 30],
  ])

  const history = new ShelfHistory()
  const resized = await history.resize(customized.placements, a.id, { thickness: 48, height: 195, depth: 140 })
  expect(shelfRow(resized.placements, 1).map(p => [p.bookId, p.offset, p.dimensions.thickness])).toEqual([
    [a.id, 0, 48],
    [b.id, 48, 30],
  ])
  validateArrangement(resized.placements, new Set([a.id, b.id]))

  const undone = await history.undo()
  expect(shelfRow(undone.placements, 1).map(p => [p.bookId, p.offset, p.dimensions.thickness])).toEqual([
    [a.id, 0, 30],
    [b.id, 30, 30],
  ])
  const redone = await history.redo()
  expect(redone.placements).toEqual(resized.placements)

  const restoredBinding = await saveVolumeBinding(a.id, a.id, { binding: null })
  expect(restoredBinding.books.find(entry => entry.id === a.id)?.bindings?.primary?.binding).toBeUndefined()
  expect(restoredBinding.books.find(entry => entry.id === a.id)?.bindings?.primary?.recordedDimensions).toEqual({
    thickness: 48, height: 195, depth: 140,
  })
  expect(shelfRow(restoredBinding.placements, 1).map(p => [p.bookId, p.offset])).toEqual([
    [a.id, 0],
    [b.id, 48],
  ])

  // Unplaced oversized volumes overflow cleanly in organization & arrival previews instead of forcing invalid fit.
  await saveVolumeBinding(c.id, c.id, { recordedDimensions: { thickness: 40, height: 260, depth: 150 } })
  const col = await createManualCollection('Tall Volumes', [c.id])
  const withRule = await assignCollectionDestination(col.collections![0].id, { scope: 'shelf', shelf: 2 }, 1)
  const org = previewOrganization(withRule, { includeUnshelved: true })
  expect(org.overflow.some(item => item.bookId === c.id && /clearance/i.test(item.reason))).toBe(true)
  const arrivals = previewArrivals(withRule, { onlyBookIds: [c.id], modeFilter: 'all' })
  expect(arrivals.items[0].action).toBe('blocked')
  expect(arrivals.items[0].reason).toMatch(/clearance/i)

  const deskCopy = await history.toDesk(withRule.placements, b.id)
  expect(deskCopy.placements.some(p => !isShelved(p) && p.bookId === b.id)).toBe(true)
})

test('applyEditionEnrichment creates missing edition details, preserves reader binding overrides and placed dimensions, and rejects restricted cover art', async () => {
  const a = await addCompletedBook({ ...book, title: 'Dune', author: 'Frank Herbert' })
  const b = await addCompletedBook({ ...book, title: 'Dune Messiah', author: 'Frank Herbert' })
  await placeBook(a.id, shelves[0][0])
  await placeBook(b.id, shelves[0][1])

  await saveVolumeBinding(a.id, a.id, {
    binding: { palette: 'indigo', material: 'leather', spineType: 'modern-sans' },
  })

  const coverPng = new Blob([
    Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')),
  ], { type: 'image/png' })

  const enriched = await applyEditionEnrichment(a.id, a.id, {
    match: {
      id: 'OL7353617M',
      source: 'Open Library',
      sourceHost: 'openlibrary.org',
      sourceUrl: 'https://openlibrary.org/books/OL7353617M',
      title: 'Dune (Authorized)',
      author: 'F. Herbert',
      format: 'Print',
      editionName: 'Ace Books (1965)',
      isbn: '9780441172719',
      publisher: 'Ace Books',
      publishYear: 1965,
      pages: 688,
      genre: 'Science fiction',
      series: 'Dune Chronicles',
      dimensions: { thickness: 41, height: 235, depth: 160 },
      cover: { permission: 'permitted', attribution: 'Open Library Covers', blob: coverPng, squareArt: true },
    },
    selectedFields: ['editionName', 'isbn', 'publisher', 'publishYear', 'pages', 'genre', 'series', 'recordedDimensions', 'coverImage'],
    enrichedAt: '2026-12-15T12:00:00.000Z',
  })

  const updated = enriched.books.find(entry => entry.id === a.id)!
  expect(updated.title).toBe('Dune')
  expect(updated.author).toBe('Frank Herbert')
  expect(updated.genre).toBe('Science fiction')
  expect(updated.series).toBe('Dune Chronicles')
  expect(updated.completionDate).toBeNull()
  expect(updated.edition).toBeNull()
  expect(updated.isbn).toBeNull()
  expect(updated.cover).toBeNull()

  const history = historyOf(updated)
  expect(history.reads).toHaveLength(1)
  expect(history.editions).toHaveLength(1)
  expect(history.editions[0]).toMatchObject({ format: 'Print', name: 'Ace Books (1965)' })
  expect(history.reads[0].editionIds).toEqual([history.editions[0].id])

  const entry = updated.bindings?.primary
  expect(entry?.binding?.palette).toBe('indigo')
  expect(entry?.binding?.material).toBe('leather')
  expect(entry?.binding?.spineType).toBe('modern-sans')
  expect(entry?.binding?.frameSquareArt).toBe(true)
  expect(entry?.binding?.coverImage).toBeInstanceOf(Blob)
  expect(entry?.recordedDimensions).toEqual({ thickness: 41, height: 235, depth: 160 })
  expect(entry?.enrichment).toMatchObject({
    provider: 'Open Library',
    recordId: 'OL7353617M',
    isbn: '9780441172719',
    publisher: 'Ace Books',
    publishYear: 1965,
    pages: 688,
    artworkStatus: 'applied',
  })

  // Shelf placements stay fixed (ADR 0003).
  expect(shelfRow(enriched.placements, 1).map(p => [p.bookId, p.offset, p.dimensions])).toEqual([
    [a.id, 0, defaultDimensions],
    [b.id, 30, defaultDimensions],
  ])

  // Restricted cover art cannot be applied.
  await expect(applyEditionEnrichment(a.id, a.id, {
    match: {
      id: 'OL999M',
      source: 'Open Library',
      sourceHost: 'openlibrary.org',
      title: 'Dune',
      author: 'Frank Herbert',
      cover: { permission: 'restricted', attribution: 'Open Library' },
    },
    selectedFields: ['coverImage'],
  })).rejects.toThrow(/unavailable or restricted/)
})

test('applyEditionEnrichment clears stale square framing when the new cover is rectangular', async () => {
  const a = await addCompletedBook({ ...book, title: 'Dune', author: 'Frank Herbert' })
  await placeBook(a.id, shelves[0][0])
  const saved = await saveVolumeBinding(a.id, a.id, {
    binding: { palette: 'indigo', material: 'leather', spineType: 'modern-sans', frameSquareArt: true },
  })
  const coverPng = new Blob([
    Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')),
  ], { type: 'image/png' })

  const enriched = await applyEditionEnrichment(a.id, a.id, {
    match: {
      id: 'OL7353617M',
      source: 'Open Library',
      sourceHost: 'openlibrary.org',
      title: 'Dune',
      author: 'Frank Herbert',
      cover: { permission: 'permitted', attribution: 'Open Library Covers', blob: coverPng, squareArt: false },
    },
    selectedFields: ['coverImage'],
  })

  const binding = enriched.books.find(entry => entry.id === a.id)!.bindings!.primary.binding!
  expect(binding.frameSquareArt).toBeUndefined()
  expect(binding.coverImage).toBeDefined()
  expect(binding).toMatchObject({ palette: 'indigo', material: 'leather', spineType: 'modern-sans' })
  expect(enriched.placements).toEqual(saved.placements)
})
