import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { addCompletedBook, listCompletedBooks, openLibrary, placeBook, searchCompletedBooks } from './catalog'
import { shelves } from './nook'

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
