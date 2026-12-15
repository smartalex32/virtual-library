import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  addCompletedBook, changeDisplay, exportCatalog, openLibrary, planBook, restoreCatalog, saveRead,
} from './catalog'
import { historyOf, type Edition } from './reading'
import { readingTotals } from './readingTotals'

beforeEach(() => vi.stubGlobal('indexedDB', new IDBFactory()))
afterEach(() => vi.unstubAllGlobals())

const work = { title: 'Earthsea', author: 'Ursula K. Le Guin', completed: true }
const editions: Edition[] = [
  { id: 'p', format: 'Print', name: '' },
  { id: 'a', format: 'Audiobook', name: '' },
]
const mixed = { started: null, finished: '2024-03', editionIds: ['p', 'a'] }
const known = { amount: 130, estimated: false }
const estimate = { amount: 50, estimated: true }

test('annual reads keep lifetime reread status and exclude unknown and approximate dates', async () => {
  const book = await addCompletedBook(work)
  await saveRead(book.id, historyOf(book).reads[0], { ...mixed, pages: known }, editions)
  await saveRead(book.id, null, { ...mixed, finished: '2021', audioMinutes: known }, [])
  await saveRead(book.id, null, { ...mixed, finished: '2024-11-25', audioMinutes: estimate }, [])
  await saveRead(book.id, null, { ...mixed, finished: '~2024', pages: estimate }, [])
  await addCompletedBook({ ...work, title: 'The Dispossessed' })
  await planBook({ title: 'Tehanu', author: work.author })
  const { books } = await openLibrary()
  const all = readingTotals(books)
  expect(all).toMatchObject({
    years: ['2024', '2021'], undated: 1, approximate: 1, unresolved: 1,
    pages: { known: 130, estimated: 50, missing: 2 },
    audioMinutes: { known: 130, estimated: 50, missing: 2 },
  })
  expect(all.works).toHaveLength(2)
  expect(all.completions).toHaveLength(5)
  expect(all.rereads.map(row => row.number)).toEqual([1, 3, 4])
  const year = readingTotals(books, '2024')
  expect(year.works.map(row => row.title)).toEqual(['Earthsea'])
  expect(year.works[0].reads).toEqual(year.completions)
  expect(year.rereads).toEqual(year.completions)
  expect(year.completions.map(row => row.read.finished)).toEqual(['2024-03', '2024-11-25'])
  expect(year.pages).toEqual({ known: 130, estimated: 0, missing: 1 })
  expect(year.audioMinutes).toEqual({ known: 0, estimated: 50, missing: 1 })
  expect(readingTotals(books, '2021').rereads).toHaveLength(0)
})

test('credited titles survive display and archive changes without multiplying length or guessing a mixed split', async () => {
  const book = await addCompletedBook(work)
  const original = await saveRead(book.id, historyOf(book).reads[0], { ...mixed, editionIds: ['p'] }, editions)
  const volume = await changeDisplay(original, book.id, { type: 'omnibus', draft: {
    kind: 'Omnibus', pages: 704, split: true,
    works: ['One', 'Two', 'Three'].map(title => ({ title, credited: title !== 'Two' })),
  } })
  const archived = await changeDisplay(volume, book.id, { type: 'archive' })
  for (const { books } of [volume, archived]) {
    const totals = readingTotals(books, '2024')
    expect(totals.works.map(work => work.title)).toEqual(['One', 'Three'])
    expect(totals.pages.known).toBe(704)
    expect(totals.audioMinutes.missing).toBe(0)
    expect(totals.completions).toHaveLength(1)
  }
  const changed = await saveRead(book.id, historyOf(archived.books[0]).reads[0], mixed, [])
  expect(readingTotals(changed.books).pages).toEqual({ known: 0, estimated: 0, missing: 1 })
})

test('contributions survive restore, reject invalid amounts and stale edits, and can be cleared', async () => {
  const book = await addCompletedBook(work)
  const first = historyOf(book).reads[0]
  for (const amount of [0, -1, 0.25, Number.MAX_SAFE_INTEGER + 1]) {
    await expect(saveRead(book.id, first, { ...mixed, pages: { amount, estimated: false } }, editions)).rejects.toThrow()
  }
  const before = await saveRead(book.id, first, mixed, editions)
  const read = historyOf(before.books[0]).reads[0]
  await saveRead(book.id, read, { ...mixed, pages: estimate, audioMinutes: known }, [])
  await expect(saveRead(book.id, read, mixed, [])).rejects.toThrow(/another tab/)
  const file = await exportCatalog()
  vi.stubGlobal('indexedDB', new IDBFactory())
  const restored = await restoreCatalog(file)
  const saved = historyOf(restored.books[0]).reads[0]
  expect(saved).toMatchObject({ pages: estimate, audioMinutes: known })
  const cleared = await saveRead(book.id, saved, { ...mixed, pages: undefined }, [])
  expect(readingTotals(cleared.books).pages.missing).toBe(1)
  expect(readingTotals(cleared.books).audioMinutes.known).toBe(130)
})
