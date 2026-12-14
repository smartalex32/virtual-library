import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { encodeCatalog } from './backup'
import {
  addCompletedBook, exportCatalog, openLibrary, planBook, previewCsv, previewImportUndo,
  restoreCatalog, saveNote, saveRead, separateImport, trackReading,
} from './catalog'
import { historyOf } from './reading'

beforeEach(() => { vi.stubGlobal('indexedDB', new IDBFactory()) })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

const work = { title: 'Tehanu', author: 'Ursula K. Le Guin', completed: true }
const note = { target: 'work', text: 'Snow on the train home.', eventDate: '~1995' } as const

test('notes retain their own precision, writing times and attachments across edits and restore', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const createdAt = '2026-02-03T04:05:06.000Z'
  const modifiedAt = '2026-03-05T06:07:08.000Z'
  vi.setSystemTime(new Date(createdAt))
  const book = await addCompletedBook(work)
  const print = { format: 'Print', name: 'Paperback', id: 'print' } as const
  const saved = await saveRead(book.id, null, { started: null, finished: '2011', editionIds: ['print'] }, [print])
  const read = historyOf(saved.books[0]).reads[1]
  await saveNote(book.id, null, note)
  await saveNote(book.id, null, { target: 'edition:print', eventDate: null, text: 'Borrowed' })
  const draft = await saveNote(book.id, null, { target: `read:${read.id}`, eventDate: '2011-01', text: 'Reread' })
  const original = draft.books[0].journal![0]
  vi.setSystemTime(new Date(modifiedAt))
  await saveNote(book.id, original, { ...note, text: 'Snow on the train home.\nWith Dad.' })
  await expect(saveNote(book.id, original, note)).rejects.toThrow(/changed/)
  const file = await exportCatalog()
  vi.stubGlobal('indexedDB', new IDBFactory())
  const restored = await restoreCatalog(file)
  expect(restored.books[0].journal).toEqual([
    { ...original, text: 'Snow on the train home.\nWith Dad.', createdAt, modifiedAt, eventDate: '~1995' },
    ...draft.books[0].journal!.slice(1),
  ])
  expect(restored.books[0].journal).toMatchObject([{ eventDate: '~1995' },
    { target: 'edition:print', eventDate: null }, { target: `read:${read.id}`, eventDate: '2011-01' }])
  expect(await openLibrary()).toEqual(restored)
})

test('a reading list note and an active read note survive completion', async () => {
  const book = await planBook(work)
  const planned = await saveNote(book.id, null, note)
  const started = (await trackReading(planned.unfinished![0], { type: 'start' })).unfinished![0]
  const target = `read:${started.attempts[0].id}` as const
  await saveNote(book.id, null, { ...note, target, eventDate: '2000-02-29' })
  const finished = (await trackReading(started, { type: 'finish', percent: 100 })).books[0]
  expect(finished.journal).toMatchObject([note, { target: 'read:' + historyOf(finished).reads[0].id, eventDate: '2000-02-29' }])
})

test('invalid text, dates, stale attachments and damaged exports cannot replace a note', async () => {
  const book = await addCompletedBook(work)
  const saved = await saveNote(book.id, null, note)
  const entry = saved.books[0].journal![0]
  await expect(saveNote(book.id, entry, { ...note, text: '   ' })).rejects.toThrow(/Write/)
  await expect(saveNote(book.id, entry, { ...note, eventDate: '2001-02-29' })).rejects.toThrow(/date/)
  await expect(saveNote(book.id, entry, { ...note, target: 'read:missing' })).rejects.toThrow(/read/)
  expect(await openLibrary()).toEqual(saved)
  vi.stubGlobal('indexedDB', new IDBFactory())
  for (const change of [{ createdAt: '2020' }, { target: 'edition:gone' as const }]) {
    saved.books[0].journal![0] = { ...entry, ...change }
    await expect(restoreCatalog(await encodeCatalog(saved))).rejects.toThrow()
  }
  expect((await openLibrary()).books).toHaveLength(0)
})

test('separating an imported reread carries its note, and undo cannot orphan it', async () => {
  const book = await addCompletedBook(work)
  const csv = await previewCsv('Book,Writer,Date\nTehanu,Ursula K. Le Guin,2000-01-01', {
    source: 'Diary', title: 0, author: 1, finished: 2,
  })
  const { library } = await csv.apply([csv.rows[0].selectionId], { 2: 1 })
  const reread = historyOf(library.books[0]).reads[1]
  const id = reread.csv!.batchId
  const stale = await previewImportUndo(id)
  await saveNote(book.id, null, note)
  const saved = await saveNote(book.id, null, { ...note, target: `read:${reread.id}` })
  await expect(stale.apply()).rejects.toThrow(/changed/)
  expect((await previewImportUndo(id)).items[0].conflict).toMatch(/journal/)
  const split = await separateImport(saved.books[0], { as: 'work', readId: reread.id })
  expect(split.books[0].journal).toEqual([saved.books[0].journal![1]])
  expect(split.books[1].journal).toEqual([saved.books[0].journal![0]])
  expect((await previewImportUndo(id)).items[0].conflict).toMatch(/journal/)
  expect(await openLibrary()).toEqual(split)
})
