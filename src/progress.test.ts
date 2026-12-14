import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  addCompletedBook, exportCatalog, listCompletedBooks, openLibrary, placeBook, planBook, restoreCatalog,
  saveRead, ShelfHistory, trackReading,
} from './catalog'
import { historyOf } from './reading'
import { shelves } from './nook'

const work = { title: 'Lavinia', author: 'Ursula K. Le Guin' }
const start = { type: 'start' } as const
const finish = { type: 'finish', percent: 100 } as const

beforeEach(() => { vi.stubGlobal('indexedDB', new IDBFactory()) })
afterEach(() => { vi.unstubAllGlobals() })

test('only confirmed completion unlocks display, retaining earlier attempts and the same work through a reread', async () => {
  const plan = await planBook(work)
  expect(plan.attempts[0].state).toBe('planned')
  await expect(trackReading(plan, finish)).rejects.toThrow()
  await expect(saveRead(plan.id, null, { editionIds: [], started: null, finished: null }, [])).rejects.toThrow()
  const reading = (await trackReading(plan, start)).unfinished![0]
  const advanced = (await trackReading(reading, { type: 'progress', percent: 100 })).unfinished![0]
  const abandoned = (await trackReading(advanced, { type: 'abandon', percent: 100 })).unfinished![0]
  for (const book of [plan, reading, advanced, abandoned]) expect(book.completed).toBe(false)
  expect(await listCompletedBooks()).toEqual([])
  await expect(placeBook(plan.id, shelves[0][0])).rejects.toThrow()
  await expect(new ShelfHistory().confirm([], plan.id, shelves[0][0])).rejects.toThrow()
  const restarted = (await trackReading(abandoned, start)).unfinished![0]
  expect(restarted.attempts).toMatchObject([{ state: 'abandoned', percent: 100 }, { state: 'reading', percent: 0 }])
  const completed = (await trackReading(restarted, finish)).books[0]
  expect(completed.id).toBe(plan.id)
  expect(historyOf(completed).reads).toHaveLength(1)
  expect(historyOf(completed).reads[0].id).toBe(restarted.attempts[1].id)
  const { placements } = await placeBook(plan.id, shelves[1][3])
  const reread = (await trackReading(completed, start)).books[0]
  expect(historyOf(reread)).toEqual(historyOf(completed))
  const saved = await trackReading(reread, finish)
  expect(saved.books).toHaveLength(1)
  expect(saved.placements).toEqual(placements)
  expect(saved.books[0].attempts).toEqual(abandoned.attempts)
  expect(historyOf(saved.books[0]).reads).toHaveLength(2)
  expect(await openLibrary()).toEqual(saved)
})

test('invalid progress, conflicting edits and duplicate confirmation cannot replace history', async () => {
  const book = await addCompletedBook({ ...work, completed: true })
  const reading = (await trackReading(book, start)).books[0]
  for (const percent of [-1, 101, 2.5, NaN]) {
    await expect(trackReading(reading, { type: 'progress', percent })).rejects.toThrow()
  }
  const saved = (await trackReading(reading, { type: 'progress', percent: 52 })).books[0]
  await expect(trackReading(reading, { type: 'abandon', percent: 0 })).rejects.toThrow(/another tab/)
  await saveRead(book.id, historyOf(book).reads[0], { started: null, finished: '2008', editionIds: [] }, [])
  const results = await Promise.allSettled([trackReading(saved, finish), trackReading(saved, finish)])
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1)
  const [reopened] = await listCompletedBooks()
  expect(historyOf(reopened).reads.map(r => r.finished)).toEqual(['2008', null])
})

test('offline restore keeps both kinds of progress, including an unsaved plan, without granting shelf access', async () => {
  const book = await addCompletedBook({ ...work, completed: true })
  await trackReading(book, start)
  const other = await planBook({ ...work, title: 'Tehanu' })
  const reading = (await trackReading(other, start)).unfinished![0]
  const saved = await trackReading(reading, { type: 'progress', percent: 58 })
  const file = await exportCatalog({ ...work, title: 'The Tombs of Atuan', completed: false })
  vi.stubGlobal('indexedDB', new IDBFactory())
  const restored = await restoreCatalog(file)
  expect(restored.books).toEqual(saved.books)
  expect(restored.unfinished).toMatchObject([
    { title: 'The Tombs of Atuan', attempts: [{ state: 'planned' }] },
    { id: other.id, attempts: [{ state: 'reading', percent: 58 }] },
  ])
  expect(await openLibrary()).toEqual(restored)
  await expect(placeBook(other.id, shelves[1][0])).rejects.toThrow()
})
