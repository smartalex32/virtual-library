import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { encodeCatalog, verifyCatalog } from './backup'
import {
  addCompletedBook, exportCatalog, openLibrary, restoreCatalog, saveOverallRating, saveRead, trackReading,
} from './catalog'
import { historyOf, overallRating } from './reading'

const work = { title: 'Kindred', author: 'Octavia E. Butler', completed: true }
const details = { started: null, finished: null, editionIds: [] }

beforeEach(() => { vi.stubGlobal('indexedDB', new IDBFactory()) })
afterEach(() => { vi.unstubAllGlobals() })

test('the latest rated read skips unrated reads and uses finish precision before entry order', async () => {
  const book = await addCompletedBook(work)
  expect(overallRating(historyOf(book))).toBeNull()
  async function record(finished: string | null, rating: number | null) {
    const saved = await saveRead(book.id, null, { ...details, finished, rating }, [])
    return overallRating(historyOf(saved.books[0]))
  }
  expect(await record('2022-06-09', 3.25)).toBe(3.25)
  expect(await record('2022-03', 5)).toBe(3.25)
  expect(await record('~2022', 4.75)).toBe(4.75)
  expect(await record('2023', null)).toBe(4.75)
  expect(await record(null, 0)).toBe(0)
  expect(await record('2021', 3)).toBe(0)
  expect(await record('2024', 0.25)).toBe(0.25)
})

test('a separate score survives a tracked reread, new ratings and portable restore', async () => {
  const book = await addCompletedBook(work)
  const first = historyOf(book).reads[0]
  const saved = await saveRead(book.id, first, { ...details, rating: 4.25 }, [])
  const pinned = (await saveOverallRating(saved.books[0], 0)).books[0]
  const reading = (await trackReading(pinned, { type: 'start' })).books[0]
  const reread = (await trackReading(reading, { type: 'finish', percent: 100 })).books[0]
  const second = historyOf(reread).reads[1]
  await saveRead(book.id, second, { ...details, rating: 4.75 }, [])
  const file = await exportCatalog()
  vi.stubGlobal('indexedDB', new IDBFactory())
  const restored = (await restoreCatalog(file)).books[0]
  expect(overallRating(historyOf(restored))).toBe(0)
  const cleared = (await saveOverallRating(restored, null)).books[0]
  expect(overallRating(historyOf(cleared))).toBe(4.75)
  expect(historyOf(cleared).reads.map(read => read.rating)).toEqual([4.25, 4.75])
  await saveRead(book.id, historyOf(cleared).reads[1], { ...details, rating: null }, [])
  expect(overallRating(historyOf((await openLibrary()).books[0]))).toBe(4.25)
})

test('original scores keep their exact values and scales through reader edits and export', async () => {
  const book = await addCompletedBook(work)
  const originalRatings = [
    { source: 'Reading log', value: '8.30', scale: '10' },
    { source: 'Notebook', value: 'B+', scale: 'A–F' },
  ]
  const history = historyOf(book)
  history.reads[0].originalRatings = originalRatings
  const file = await encodeCatalog({ books: [{ ...book, readingHistory: history }], placements: [] })
  vi.stubGlobal('indexedDB', new IDBFactory())
  const saved = (await restoreCatalog(file)).books[0]
  await saveRead(book.id, historyOf(saved).reads[0], { ...details, rating: 4.25 }, [])
  const exported = await verifyCatalog(await exportCatalog())
  expect(historyOf(exported.books[0]).reads[0]).toMatchObject({ rating: 4.25, originalRatings })
})

test('independent scores combine while stale edits to the same score fail', async () => {
  const book = await addCompletedBook(work)
  const first = historyOf(book).reads[0]
  await Promise.all([
    saveOverallRating(book, 2.75),
    saveRead(book.id, first, { ...details, rating: 5 }, []),
  ])
  await expect(saveOverallRating(book, null)).rejects.toThrow(/another tab/)
  await expect(saveRead(book.id, first, { ...details, rating: 1 }, [])).rejects.toThrow(/another tab/)
  const history = historyOf((await openLibrary()).books[0])
  expect(history.overallOverride).toBe(2.75)
  expect(history.reads[0].rating).toBe(5)
})

test('invalid scores cannot enter through edits or checksummed files', async () => {
  const book = await addCompletedBook(work)
  const first = historyOf(book).reads[0]
  for (const rating of [-0.25, 5.25, 4.1, NaN, Infinity]) {
    await expect(saveOverallRating(book, rating)).rejects.toThrow()
    await expect(saveRead(book.id, first, { ...details, rating }, [])).rejects.toThrow()
  }
  expect((await openLibrary()).books).toEqual([book])
  for (const change of [
    { overallOverride: 6 }, { reads: [{ ...first, rating: '4' }] },
    { reads: [{ ...first, rating: 2.8 }] }, { reads: [{ ...first, originalRatings: [{}] }] },
  ]) {
    const readingHistory = Object.assign(historyOf(book), change)
    const file = await encodeCatalog({ books: [{ ...book, readingHistory }], placements: [] })
    await expect(verifyCatalog(file)).rejects.toThrow()
  }
})
