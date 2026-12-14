import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { encodeCatalog, verifyCatalog } from './backup'
import {
  addCompletedBook, changeDisplay, exportCatalog, openLibrary, placeBook, restoreCatalog,
  saveRead, ShelfHistory, type GuestLibrary,
} from './catalog'
import { displayCounts, intendedVolumes } from './display'
import { shelves } from './nook'
import { readingCredit, type OmnibusDraft } from './omnibus'
import { historyOf } from './reading'

beforeEach(() => vi.stubGlobal('indexedDB', new IDBFactory()))
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const trilogy: OmnibusDraft = {
  kind: 'Omnibus', pages: 704, split: false,
  works: ['A Wizard of Earthsea', 'The Tombs of Atuan', 'The Farthest Shore'].map(title => ({ title, credited: true })),
}

async function setup() {
  const book = await addCompletedBook({ title: 'Earthsea', author: 'Ursula K. Le Guin', completed: true })
  await saveRead(book.id, historyOf(book).reads[0], {
    started: null, finished: '2009', editionIds: ['p', 'a'], rating: 4.5,
  }, [{ id: 'p', format: 'Print', name: '' }, { id: 'a', format: 'Audiobook', name: '' }])
  return placeBook(book.id, shelves[1][2])
}

function details(library: GuestLibrary) {
  return library.books[0].display!.omnibus!
}

function update(library: GuestLibrary, draft: OmnibusDraft | null) {
  return changeDisplay(library, library.books[0].id, { type: 'omnibus', draft })
}

test('split a placed trilogy, change credit, restore and recombine without multiplying the reading or pages', async () => {
  const original = await setup()
  const whole = await update(original, trilogy)
  const split = await update(whole, { ...details(whole), split: true })
  const titles = intendedVolumes(split.books)
  expect(titles.map(v => v.book.title)).toEqual(trilogy.works.map(w => w.title))
  expect(displayCounts(split)).toMatchObject({ intended: 3, placed: 1, waiting: 2 })
  expect(split.placements).toEqual(original.placements)
  await placeBook(titles[1].book.id, shelves[1][3])
  const placed = await placeBook(titles[2].book.id, shelves[1][4])
  const partial = await update(placed, {
    ...details(placed), works: details(placed).works.map((work, i) => ({ ...work, credited: i !== 1 })),
  })
  expect(new Set(partial.placements)).toEqual(new Set(placed.placements))
  const file = await exportCatalog()
  vi.stubGlobal('indexedDB', new IDBFactory())
  const restored = await restoreCatalog(file)
  expect(restored).toEqual(partial)
  const combined = await update(restored, { ...details(restored), split: false })
  expect(combined.placements).toEqual(original.placements)
  expect(intendedVolumes(combined.books).map(v => v.book.title)).toEqual(['Earthsea'])
  for (const library of [whole, split, placed, partial, restored, combined]) {
    expect(library.books).toHaveLength(1)
    expect(historyOf(library.books[0])).toEqual(historyOf(original.books[0]))
    expect(displayCounts(library).completions).toBe(1)
    expect(readingCredit(details(library))).toEqual({ pages: 704, works: [whole, split, placed].includes(library) ? 3 : 2 })
  }
  const again = await update(combined, { ...details(combined), split: true })
  expect(intendedVolumes(again.books).map(v => v.copyId)).toEqual(titles.map(v => v.copyId))
})

test('a split primary and an extra edition have distinct placements through archival and correction', async () => {
  const start = await setup()
  const id = start.books[0].id
  const extra = await changeDisplay(start, id, { type: 'add', editionId: 'a' })
  const split = await update(extra, { ...trilogy, split: true })
  const [, second, third, audio] = intendedVolumes(split.books)
  await placeBook(second.book.id, shelves[1][3])
  await placeBook(third.book.id, shelves[1][4])
  const placed = await placeBook(audio.book.id, shelves[0][2])
  await expect(changeDisplay(placed, id, { type: 'remove', bookId: second.book.id })).rejects.toThrow()
  const corrected = await update(placed, { ...details(placed), works: details(placed).works.filter((_, i) => i !== 1) })
  expect(new Set(corrected.placements)).toEqual(new Set(placed.placements.filter(p => p.bookId !== second.book.id)))
  const removed = await changeDisplay(corrected, id, { type: 'remove', bookId: audio.book.id })
  expect(removed.placements).toEqual(corrected.placements.filter(p => p.bookId !== audio.book.id))
  const archived = await changeDisplay(removed, id, { type: 'archive' })
  expect(archived.placements).toEqual([])
  expect(readingCredit(details(archived))).toEqual({ works: 2, pages: 704 })
  const restored = await changeDisplay(archived, id, { type: 'restore' })
  expect(displayCounts(restored)).toMatchObject({ waiting: 2, completions: 1 })
  expect((await update(restored, null)).books[0].display?.omnibus).toBeUndefined()
})

test('a stale or failed recombination cannot free a new desk position or leave a partial update', async () => {
  const split = await update(await setup(), { ...trilogy, split: true })
  const [, second] = intendedVolumes(split.books)
  const history = new ShelfHistory()
  const placed = await history.confirm(split.placements, second.book.id, shelves[1][3])
  const desk = await history.toDesk(placed.placements, second.book.id)
  const draft = { ...details(placed), split: false }
  await expect(update(placed, draft)).rejects.toThrow(/changed/)
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => { throw new Error('Full') })
  await expect(update(desk, draft)).rejects.toThrow('Full')
  expect(await openLibrary()).toEqual(desk)
  const combined = await history.display(desk, desk.books[0].id, { type: 'omnibus', draft })
  expect(combined.placements).toEqual(split.placements)
  expect(history.canUndo).toBe(false)
  await expect(update(desk, details(desk))).rejects.toThrow(/changed/)
  await expect(placeBook(second.book.id, shelves[1][4])).rejects.toThrow(/unavailable/)
})

test('reject invalid titles, page counts and hidden duplicate bindings even with a valid checksum', async () => {
  const whole = await update(await setup(), { ...trilogy, pages: null })
  expect(readingCredit(details(whole)).pages).toBeNull()
  for (const edit of [
    (d: OmnibusDraft) => { d.pages = -1 },
    (d: OmnibusDraft) => { d.pages = 2.5 },
    (d: OmnibusDraft) => { d.works[1].title = '  A Wizard of Earthsea  ' },
    (d: OmnibusDraft) => { d.works[2].copyId = d.works[1].copyId },
    (d: OmnibusDraft) => { d.works.length = 1 },
  ]) {
    const data = structuredClone(whole)
    edit(details(data))
    await expect(verifyCatalog(await encodeCatalog(data))).rejects.toThrow()
    await expect(update(whole, details(data))).rejects.toThrow()
  }
  expect(await openLibrary()).toEqual(whole)
})

test('changing archived credit preserves undo and redo for another book', async () => {
  const split = await update(await setup(), { ...trilogy, split: true })
  const id = split.books[0].id
  await changeDisplay(split, id, { type: 'archive' })
  const other = await addCompletedBook({ title: 'Lavinia', author: 'Ursula K. Le Guin', completed: true })
  const history = new ShelfHistory()
  async function toggleCredit(library: GuestLibrary) {
    const draft = structuredClone(library.books.find(book => book.id === id)!.display!.omnibus!)
    draft.works[1].credited = !draft.works[1].credited
    return history.display(library, id, { type: 'omnibus', draft })
  }

  const placed = await history.confirm([], other.id, shelves[0][0])
  const edited = await toggleCredit(placed)
  expect(edited.placements).toEqual(placed.placements)
  expect(history.canUndo).toBe(true)
  const undone = await history.undo()
  expect(undone.placements).toEqual([])
  await toggleCredit(undone)
  expect(history.canRedo).toBe(true)
  expect(await history.redo()).toEqual(placed)
})
