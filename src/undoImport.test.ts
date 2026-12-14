import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  addCompletedBook, changeDisplay, exportCatalog, importStatus, openLibrary, placeBook, previewCsv,
  previewImportUndo, saveRead, trackReading,
} from './catalog'
import { shelves } from './nook'
import { evidence, historyOf } from './reading'

beforeEach(() => { vi.stubGlobal('indexedDB', new IDBFactory()) })
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

const first = 'Earthsea,Le Guin,2001-02-03,Print,Paperback,4,a'
const other = 'Tehanu,Le Guin,2002-03-04,Ebook,Digital,3,b'
const audio = 'Earthsea,Le Guin,2001-02-04,Audiobook,Unabridged,5,c'
async function importRows(source: string, rows: string, choices: Record<number, number> = {}) {
  const file = await previewCsv('Title,Author,Finished,Format,Edition,Rating,ID\n' + rows, {
    source, title: 0, author: 1, finished: 2, format: 3, edition: 4, rating: 5, recordId: 6,
  })
  return (await file.apply(file.rows.map(row => row.selectionId), choices)).library
}
async function batch(source: string) {
  return (await importStatus()).receipts.find(r => r.source === source)!.batchId
}

test('preview is read-only, undo preserves later additions and retries cannot remove a new import', async () => {
  await importRows('Log', first + '\n' + other)
  const id = await batch('Log')
  const before = await exportCatalog()
  const plan = await previewImportUndo(id)
  expect(plan.items.map(item => item.title)).toEqual(['Earthsea', 'Tehanu'])
  expect(await exportCatalog()).toEqual(before)
  expect((await importStatus()).receipts[0].undo).toBeUndefined()
  const manual = await addCompletedBook({ title: 'New', author: 'Author', completed: true })
  const one = await plan.apply()
  expect(one.books).toEqual([manual])
  const again = await importRows('Log', first)
  expect(await plan.apply()).toEqual(again)
  expect((await importStatus()).receipts.find(r => r.batchId === id)?.undo?.remaining).toBe(0)
  await expect(previewImportUndo(id)).rejects.toThrow()
})

test('promote remaining evidence with its own dates and edition while keeping a correction and a placement', async () => {
  const { books: [book] } = await importRows('Print', first)
  const { placements } = await placeBook(book.id, shelves[0][1])
  const linked = await importRows('Audio', audio, { 2: 0 })
  const read = historyOf(linked.books[0]).reads[0]
  await saveRead(book.id, read, { ...read, rating: 2.25 }, [])
  const saved = await (await previewImportUndo(await batch('Print'))).apply()
  expect(saved.placements).toEqual(placements)
  const { reads, editions } = historyOf(saved.books[0])
  expect(editions.map(e => e.format)).toEqual(['Audiobook'])
  expect(reads).toMatchObject([{ id: read.id, rating: 2.25, finished: '2001-02-04', editionIds: [editions[0].id] }])
  expect(evidence(reads[0]).map(r => r.source)).toEqual(['Audio'])
  expect((await previewImportUndo(await batch('Audio'))).items[0].conflict).toMatch(/edits/)
})

test('an undo never removes a manual read, a reader edition or a later reread', async () => {
  const manual = await addCompletedBook({ title: 'Earthsea', author: 'Le Guin', completed: true })
  const read = historyOf(manual).reads[0]
  const edition = { id: 'mine', format: 'Print', name: 'Paperback' } as const
  await saveRead(manual.id, read, { ...read, editionIds: [edition.id], rating: 2 }, [edition])
  await importRows('Log', first, { 2: 0 })
  await importRows('Audio', audio, { 2: 0 })
  await importRows('Diary', first.replace('2001', '2020'), { 2: 1 })
  for (const source of ['Log', 'Audio']) await (await previewImportUndo(await batch(source))).apply()
  const { reads, editions } = historyOf((await openLibrary()).books[0])
  expect(editions).toEqual([edition])
  expect(reads).toMatchObject([{ rating: 2, editionIds: ['mine'] }, { csv: { source: 'Diary' } }])
  expect(evidence(reads[0])).toEqual([])
})

test('review dependencies, reverse only safe books, then retry once the extra display copy is removed', async () => {
  const { books: [book] } = await importRows('Log', first)
  const linked = await importRows('More', audio + '\n' + other, { 2: 0 })
  const id = await batch('More')
  const editionId = historyOf(linked.books[1]).editions[1].id
  const displayed = await changeDisplay(linked, book.id, { type: 'add', editionId })
  const plan = await previewImportUndo(id)
  expect(plan.items[0].conflict).toMatch(/extra copy/)
  expect((await plan.apply()).books).toEqual([displayed.books[1]])
  expect((await importStatus()).receipts.find(r => r.batchId === id)?.undo?.remaining).toBe(1)
  const copy = displayed.books[1].display!.extras[0]
  const saved = await changeDisplay(await openLibrary(), book.id, { type: 'remove', bookId: book.id + ':' + copy.copyId })
  expect(await plan.apply()).toEqual(saved)
  const final = await (await previewImportUndo(id)).apply()
  expect(historyOf(final.books[0]).editions).toEqual(historyOf(book).editions)
})

test('undo a rating revision independently, preserving later revisions and explicit Unrated', async () => {
  await importRows('Log', first)
  const original = await batch('Log')
  await importRows('Log', first.replace(',4,a', ',2,a'))
  const middle = (await importStatus()).receipts.find(r => r.batchId !== original)!.batchId
  const { books: [book] } = await importRows('Log', first.replace(',4,a', ',5,a'))
  const last = (await importStatus()).receipts.find(r => ![original, middle].includes(r.batchId))!.batchId
  expect((await previewImportUndo(original)).items[0].conflict).toMatch(/later rating/)
  const saved = await (await previewImportUndo(middle)).apply()
  const read = historyOf(saved.books[0]).reads[0]
  expect(read.rating).toBe(5)
  expect(read.csv?.ratingChanges).toMatchObject([{ rating: '5' }])
  expect((await previewImportUndo(last)).items[0].details[0]).toContain('from 5 / 5 to 4 / 5')
  await saveRead(book.id, read, { ...read, rating: null }, [])
  const undone = await (await previewImportUndo(last)).apply()
  const corrected = historyOf(undone.books[0]).reads[0]
  expect(corrected.rating).toBeNull()
  expect(corrected.csv?.ratingChanges).toBeUndefined()
})

test('reading list progress and a later finish are kept, untouched entries leave the list', async () => {
  const file = await previewCsv('Title,Author,Exclusive Shelf,Date Read,Book Id\nA,B,currently-reading,,1\nC,D,to-read,,2\nE,F,currently-reading,,3', 'goodreads')
  const { library } = await file.apply([2, 3, 4])
  const [finished, , reading] = library.unfinished!
  await trackReading(reading, { type: 'progress', percent: 70 })
  const saved = await trackReading(finished, { type: 'finish', percent: 100 })
  const plan = await previewImportUndo(await batch('Goodreads'))
  expect(plan.items.filter(i => i.conflict)).toHaveLength(2)
  expect(await plan.apply()).toEqual({ ...saved, unfinished: [saved.unfinished![1]] })
})

test('revalidate under the write lock and roll back all changes when the receipt cannot be saved', async () => {
  const { books: [book] } = await importRows('Diary', first + '\n' + other)
  const id = await batch('Diary')
  const stale = await previewImportUndo(id)
  const placed = await placeBook(book.id, shelves[0][0])
  await expect(stale.apply()).rejects.toThrow(/changed/)
  expect(await openLibrary()).toEqual(placed)
  const plan = await previewImportUndo(id)
  expect(plan.items.find(i => i.title === book.title)?.conflict).toMatch(/placement/)
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => { throw new DOMException('Full', 'QuotaExceededError') })
  await expect(plan.apply()).rejects.toThrow()
  expect(await openLibrary()).toEqual(placed)
  expect((await importStatus()).receipts[0].undo).toBeUndefined()
})

test('restoring a previous source rating does not adopt a score the reader never displayed', async () => {
  const manual = await addCompletedBook({ title: 'Earthsea', author: 'Le Guin', completed: true })
  await importRows('Log', first, { 2: 0 })
  const original = await batch('Log')
  const rated = await importRows('Log', first.replace(',4,a', ',2,a'))
  expect(historyOf(rated.books[0]).reads[0].rating).toBe(2)
  const update = (await importStatus()).receipts.find(r => r.batchId !== original)!
  const { books } = await (await previewImportUndo(update.batchId)).apply()
  expect(books[0].id).toBe(manual.id)
  expect(historyOf(books[0]).reads[0]).toMatchObject({ rating: null, links: [{ rating: '4' }] })
})
