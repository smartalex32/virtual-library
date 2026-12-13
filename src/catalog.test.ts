import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { addCompletedBook, listCompletedBooks } from './catalog'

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
