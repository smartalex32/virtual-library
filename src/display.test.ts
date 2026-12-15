import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { encodeCatalog, verifyCatalog } from './backup'
import {
  addCompletedBook, changeDisplay, exportCatalog, openLibrary, placeBook, restoreCatalog,
  saveRead, ShelfHistory, type GuestLibrary,
} from './catalog'
import { displayCounts, intendedVolumes } from './display'
import { planPlacement, shelfRow, shelves } from './nook'
import { historyOf } from './reading'

beforeEach(() => vi.stubGlobal('indexedDB', new IDBFactory()))
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function mixed() {
  const book = await addCompletedBook({ title: 'Beloved', author: 'Toni Morrison', completed: true })
  return saveRead(book.id, historyOf(book).reads[0], {
    started: null, finished: '2008', editionIds: ['a', 'b'], rating: 4.75,
  }, [
    { id: 'a', format: 'Print', name: 'First edition' },
    { id: 'b', format: 'Audiobook', name: '' },
    { id: 'c', format: 'Ebook', name: '' },
  ])
}

async function twoCopies() {
  const library = await mixed()
  const [book] = library.books
  const placed = await placeBook(book.id, shelves[0][1])
  const added = await changeDisplay(placed, book.id, { type: 'add', editionId: 'b' })
  const extra = intendedVolumes(added.books)[1].book
  const history = new ShelfHistory()
  const both = await history.confirm(added.placements, extra.id, shelves[0][2])
  return history.toDesk(both.placements, extra.id)
}

test('a mixed read supports two independent volumes and one completion, including after archive and restore', async () => {
  const library = await twoCopies()
  const [work] = library.books
  const desk = library.placements.find(p => p.orientation === 'flat')!
  expect(displayCounts(library)).toEqual({ placed: 2, waiting: 0, intended: 2, archived: 0, completions: 1 })
  const freed = await changeDisplay(library, work.id, { type: 'unshelve', bookId: desk.bookId })
  expect(displayCounts(freed)).toMatchObject({ placed: 1, waiting: 1, intended: 2 })
  expect(freed.placements).toEqual(library.placements.filter(p => p !== desk))
  const history = new ShelfHistory()
  const replaced = await history.confirm(freed.placements, desk.bookId, shelves[1][3])
  expect(replaced.placements).toContainEqual(expect.objectContaining({ copyId: desk.copyId, ...shelves[1][3] }))
  expect(await history.undo()).toEqual(freed)
  expect(await history.redo()).toEqual(replaced)
  const archived = await changeDisplay(replaced, work.id, { type: 'archive' })
  expect(displayCounts(archived)).toEqual({ placed: 0, waiting: 0, intended: 0, archived: 1, completions: 1 })
  await expect(placeBook(work.id, shelves[2][0])).rejects.toThrow()
  await expect(history.undo()).rejects.toThrow()
  const file = await exportCatalog()
  vi.stubGlobal('indexedDB', new IDBFactory())
  expect(await restoreCatalog(file)).toEqual(archived)
  const restored = await changeDisplay(archived, work.id, { type: 'restore' })
  expect(displayCounts(restored)).toMatchObject({ placed: 0, waiting: 2, intended: 2, archived: 0 })
  expect(historyOf(restored.books[0])).toEqual(historyOf(work))
  const placed = await placeBook(desk.bookId, shelves[0][1])
  expect(placed.placements[0].copyId).toBe(desk.copyId)
  const single = await changeDisplay(placed, work.id, { type: 'remove', bookId: desk.bookId })
  expect(displayCounts(single)).toMatchObject({ intended: 1, placed: 0, completions: 1 })
  expect(historyOf(single.books[0])).toEqual(historyOf(work))
})

test('only distinct editions on completed reads qualify and stale actions cannot erase placements', async () => {
  const library = await mixed()
  const [work] = library.books
  expect(displayCounts(library).intended).toBe(1)
  for (const editionId of ['a', 'c', 'missing']) {
    await expect(changeDisplay(library, work.id, { type: 'add', editionId })).rejects.toThrow()
  }
  const added = await changeDisplay(library, work.id, { type: 'add', editionId: 'b' })
  await expect(changeDisplay(added, work.id, { type: 'add', editionId: 'b' })).rejects.toThrow()
  const read = historyOf(work).reads[0]
  await expect(saveRead(work.id, read, { ...read, editionIds: ['a'] }, [])).rejects.toThrow(/extra copy/)
  const placed = await placeBook(work.id, shelves[0][0])
  await expect(changeDisplay(added, work.id, { type: 'archive' })).rejects.toThrow(/changed/)
  const moved = await new ShelfHistory().toDesk(placed.placements, work.id)
  await expect(changeDisplay(placed, work.id, { type: 'unshelve', bookId: work.id })).rejects.toThrow(/changed/)
  expect(await openLibrary()).toEqual(moved)
})

test('archiving releases shelf and desk together or rolls back both', async () => {
  const library = await twoCopies()
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => { throw new Error('Full') })
  await expect(changeDisplay(library, library.books[0].id, { type: 'archive' })).rejects.toThrow('Full')
  expect(await openLibrary()).toEqual(library)
  expect((await changeDisplay(library, library.books[0].id, { type: 'archive' })).placements).toEqual([])
})

test('even a checksummed restore rejects archived placements and invalid or misbound editions', async () => {
  const library = await twoCopies()
  expect(await verifyCatalog(await exportCatalog())).toEqual(library)
  for (const edit of [
    (data: GuestLibrary) => { data.books[0].display!.archived = true },
    (data: GuestLibrary) => { data.books[0].display!.extras[0].editionId = 'c' },
    (data: GuestLibrary) => { data.books[0].display!.extras = [] },
    (data: GuestLibrary) => { data.placements[0].copyId = 'wrong' },
  ]) {
    const data = structuredClone(library)
    edit(data)
    await expect(verifyCatalog(await encodeCatalog(data))).rejects.toThrow()
  }
})

test('25 placed and 775 waiting count as 800 intended, independent of 150 archived histories', async () => {
  const [sample] = (await mixed()).books
  const books = Array.from({ length: 950 }, (_, i) => ({
    ...sample, id: crypto.randomUUID(), title: 'Volume ' + i,
    ...(i >= 800 && { display: { archived: true, primaryCopyId: crypto.randomUUID(), extras: [] } }),
  }))
  const placements = shelves.flat().slice(0, 25).map((p, i) => planPlacement([], books[i].id, p))
  vi.stubGlobal('indexedDB', new IDBFactory())
  const saved = await restoreCatalog(await encodeCatalog({ books, placements }))
  expect(displayCounts(saved)).toEqual({ placed: 25, waiting: 775, intended: 800, archived: 150, completions: 950 })
  expect(intendedVolumes(saved.books)).toHaveLength(800)
  expect(saved.books.slice(800).every(book => historyOf(book).reads[0].rating === 4.75)).toBe(true)
})

test('unshelving from either surface supports undo and redo, and archiving ends the spatial history', async () => {
  const start = await twoCopies()
  const history = new ShelfHistory()
  const work = start.books[0].id
  for (const { bookId } of start.placements) {
    const freed = await history.display(start, work, { type: 'unshelve', bookId })
    expect(await history.undo()).toEqual(start)
    expect(await history.redo()).toEqual(freed)
    expect(await history.undo()).toEqual(start)
  }
  await history.display(start, work, { type: 'archive' })
  expect(history.canRedo).toBe(false)
  expect(history.canUndo).toBe(false)
})

test('unshelve undo and redo keep a neighbor placed by another tab before removal', async () => {
  const [book] = (await mixed()).books
  const neighbor = await addCompletedBook({ title: 'Jazz', author: 'Toni Morrison', completed: true })
  const seen = await placeBook(book.id, shelves[0][1])
  const updated = await placeBook(neighbor.id, shelves[0][4])
  const history = new ShelfHistory()
  const freed = await history.display(seen, book.id, { type: 'unshelve', bookId: book.id })
  expect(freed.placements).toEqual(updated.placements.filter(p => p.bookId === neighbor.id))
  expect(shelfRow((await history.undo()).placements, 1)).toEqual(shelfRow(updated.placements, 1))
  expect(await history.redo()).toEqual(freed)
})

test('series membership survives export without moving copies and rejects stale changes', async () => {
  const before = await twoCopies()
  const id = before.books[0].id
  const grouped = await changeDisplay(before, id, { type: 'series', name: '  A trilogy  ' })
  expect(grouped.books[0].series).toBe('A trilogy')
  expect(grouped.placements).toEqual(before.placements)
  await expect(changeDisplay(before, id, { type: 'series', name: 'Changed' })).rejects.toThrow(/changed/)
  const backup = await exportCatalog()
  await expect(verifyCatalog(JSON.stringify({ ...JSON.parse(backup), version: 5 }))).rejects.toThrow(/series/)
  vi.stubGlobal('indexedDB', new IDBFactory())
  expect(await restoreCatalog(backup)).toEqual(grouped)
  expect(await changeDisplay(grouped, id, { type: 'series', name: '' })).toEqual(before)
  grouped.books[0].series = ' '
  await expect(verifyCatalog(await encodeCatalog(grouped))).rejects.toThrow(/series/)
})

test('naming a series between undo and redo preserves the original binding across moves', async () => {
  const book = await addCompletedBook({ title: 'Tehanu', author: 'Le Guin', completed: true })
  const history = new ShelfHistory()
  const placed = await history.confirm([], book.id, shelves[0][1])
  const moved = await history.confirm(placed.placements, book.id, shelves[0][2])
  await history.undo()
  const unplaced = await history.undo()
  await history.display(unplaced, book.id, { type: 'series', name: 'Earthsea' })
  expect((await history.redo()).placements).toEqual(placed.placements)
  expect((await history.redo()).placements).toEqual(moved.placements)
})

test('genre survives restore and clearing it keeps placements and concurrent edits safe', async () => {
  const before = await twoCopies()
  const id = before.books[0].id
  const tagged = await changeDisplay(before, id, { type: 'genre', name: '  Fiction ' })
  expect(tagged.books[0].genre).toBe('Fiction')
  expect(tagged.placements).toEqual(before.placements)
  await expect(changeDisplay(before, id, { type: 'genre', name: '' })).rejects.toThrow(/changed/)
  const backup = await exportCatalog()
  await expect(verifyCatalog(JSON.stringify({ ...JSON.parse(backup), version: 12 }))).rejects.toThrow(/genre/)
  vi.stubGlobal('indexedDB', new IDBFactory())
  expect(await restoreCatalog(backup)).toEqual(tagged)
  expect(await changeDisplay(tagged, id, { type: 'genre', name: '' })).toEqual(before)
  tagged.books[0].genre = ' '
  await expect(verifyCatalog(await encodeCatalog(tagged))).rejects.toThrow(/genre/)
})
