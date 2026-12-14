import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { addCompletedBook, exportCatalog, openLibrary, placeBook, restoreCatalog, saveRead } from './catalog'
import { shelves } from './nook'
import { historyOf, type Edition } from './reading'

const work = { title: 'The Dispossessed', author: 'Ursula K. Le Guin', completed: true }
const editions: Edition[] = [
  { id: 'print', format: 'Print', name: 'Paperback' },
  { id: 'audio', format: 'Audiobook', name: 'Unabridged' },
  { id: 'digital', format: 'Ebook', name: '' },
]
const mixed = { started: '1999-03', finished: '2000-02-29', editionIds: ['print', 'audio'] }
const later = { started: null, finished: '~2014', editionIds: ['audio'] }

beforeEach(() => { vi.stubGlobal('indexedDB', new IDBFactory()) })
afterEach(() => { vi.unstubAllGlobals() })

test('mixed editions and distinct reads survive reopening, editing and portable restore without extra copies', async () => {
  const book = await addCompletedBook(work)
  const other = await addCompletedBook({ ...work, title: 'Tehanu' })
  const { placements } = await placeBook(book.id, shelves[1][4])
  const original = historyOf(book).reads[0]
  await saveRead(book.id, original, mixed, editions)
  await saveRead(book.id, null, later, [])
  const reopened = await openLibrary()
  const { reads } = historyOf(reopened.books[1])
  expect(reads).toEqual([{ id: original.id, ...mixed }, { id: expect.any(String), ...later }])
  expect(reads[1].id).not.toBe(original.id)
  const correction = { ...later, started: '2013', editionIds: ['digital'] }
  await saveRead(book.id, reads[1], correction, [])
  await saveRead(book.id, null, { started: null, finished: null, editionIds: [] }, [])
  const file = await exportCatalog()
  vi.stubGlobal('indexedDB', new IDBFactory())
  const restored = await restoreCatalog(file)
  expect(restored.books.map(b => b.id)).toEqual([other.id, book.id])
  expect(restored.placements).toEqual(placements)
  expect(historyOf(restored.books[1])).toEqual({
    editions,
    reads: [reads[0], { ...correction, id: reads[1].id },
      { id: expect.any(String), started: null, finished: null, editionIds: [] }],
  })
  expect(await openLibrary()).toEqual(restored)
})

test('independent edits combine and a stale edit leaves both saved reads intact', async () => {
  const book = await addCompletedBook(work)
  const library = await saveRead(book.id, null, later, editions)
  const [first, second] = historyOf(library.books[0]).reads
  await Promise.all([
    saveRead(book.id, first, mixed, []),
    saveRead(book.id, second, { ...later, finished: '2014' }, []),
  ])
  await expect(saveRead(book.id, second, mixed, [])).rejects.toThrow(/another tab/)
  expect(historyOf((await openLibrary()).books[0]).reads).toEqual([
    { id: first.id, ...mixed }, { ...second, finished: '2014' },
  ])
})

test('impossible dates and unrelated editions cannot change the catalog', async () => {
  const book = await addCompletedBook(work)
  const first = historyOf(book).reads[0]
  for (const finished of ['2023-02-29', '1900-02-29', '2023-04-31', '2020-13', '~2020-01', '0000', '1999-02']) {
    await expect(saveRead(book.id, first, { ...mixed, finished }, editions)).rejects.toThrow()
  }
  await expect(saveRead(book.id, first, mixed, editions.slice(1))).rejects.toThrow()
  expect((await openLibrary()).books).toEqual([book])
})
