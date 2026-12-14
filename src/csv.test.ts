import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  addCompletedBook, exportCatalog, openLibrary, placeBook, planBook, previewCsv, restoreCatalog, saveRead,
} from './catalog'
import { historyOf } from './reading'
import { shelves } from './nook'

const mapping = { title: 1, author: 0, finished: 2 }
const sample = '\uFEFFWriter,Book,When\r\n"Le Guin, Ursula","A ""Wizard"", at Sea",2000-02-29\r\n' +
  '小川,雪,unknown\r\nAnonymous,,2024\r\nMorrison,Beloved,~1988\r\n'

beforeEach(() => { vi.stubGlobal('indexedDB', new IDBFactory()) })
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

test('preview is read-only and only reviewed additions enter the catalog once', async () => {
  const preview = await previewCsv(sample, mapping)
  expect(preview.rows.map(row => row.status)).toEqual(['add', 'add', 'error', 'add'])
  expect(preview.rows[2].reason).toMatch(/title/)
  await expect(preview.apply([2, 4])).rejects.toThrow(/reviewed/)
  await expect(preview.apply([1])).rejects.toThrow(/reviewed/)
  expect(await openLibrary()).toEqual({ books: [], placements: [] })
  const { library } = await preview.apply([2, 3, 3])
  expect(library.books.map(b => [b.title, b.author, historyOf(b).reads.map(read => read.finished)])).toEqual([
    ['雪', '小川', [null]], ['A "Wizard", at Sea', 'Le Guin, Ursula', ['2000-02-29']],
  ])
  expect(await preview.apply([2, 3])).toEqual({ library, added: 0 })
  expect((await previewCsv(sample, mapping)).rows.map(r => r.status)).toEqual(['skip', 'skip', 'error', 'add'])
  expect(await openLibrary()).toEqual(library)
})

test('honor row boundaries, date precision, mismatched widths and bad quotes', async () => {
  const preview = await previewCsv('A,B,C\n"two\nlines",Title,1980-12\n\nA,B,~1980\n' +
    'a, b ,1980\nA,C,1900-02-29\n,D,\nA,E\nA,F,,\nBad"quote,G,\nH,I,\nJ,"K,', mapping)
  expect(preview.rows.map(r => [r.line, r.status])).toEqual([
    [2, 'add'], [5, 'add'], [6, 'skip'], [7, 'error'], [8, 'error'], [9, 'error'],
    [10, 'error'], [11, 'error'], [12, 'add'], [13, 'error'],
  ])
  expect(preview.rows[2].reason).toMatch(/row 5/)
  expect(preview.rows[3].reason).toMatch(/date/)
  expect(preview.rows[4].reason).toMatch(/author/)
  expect(preview.rows[5].reason).toMatch(/columns/)
  expect(preview.rows.at(-1)?.reason).toMatch(/quote/)
  const { library } = await preview.apply([2, 5, 12])
  expect(library.books.map(book => historyOf(book).reads[0].finished)).toEqual([null, '~1980', '1980-12'])
})

test('reject invalid mappings and unsupported files without partial imports', async () => {
  for (const text of ['X,Y,Z', 'A,,B\nx,y,z', 'A,B,C\n' + 'x,y,z\n'.repeat(501), 'x'.repeat(262145)]) {
    await expect(previewCsv(text, mapping)).rejects.toThrow()
  }
  for (const title of [0, 2, 3, -1, 1.5]) {
    await expect(previewCsv(sample, { ...mapping, title })).rejects.toThrow(/column/)
  }
  expect((await openLibrary()).books).toEqual([])
})

test('original dates and batch links survive corrections, export, restore and reordered re-import', async () => {
  const preview = await previewCsv(sample, mapping)
  const { library: { books: [book, other] } } = await preview.apply([2, 3])
  const read = historyOf(book).reads[0]
  await saveRead(book.id, read, { started: null, finished: '2001', editionIds: [] }, [])
  const file = await exportCatalog()
  vi.stubGlobal('indexedDB', new IDBFactory())
  const restored = await restoreCatalog(file)
  const again = await previewCsv('Book,Writer,When\n雪,小川,unknown', { ...mapping, title: 0, author: 1 })
  expect(again.rows[0].status).toBe('skip')
  expect(historyOf(restored.books[0]).reads).toEqual([{
    ...read, finished: '2001', finishedOverride: true, csv: {
      batchId: historyOf(other).reads[0].csv!.batchId, line: 3, title: '雪', author: '小川', finished: 'unknown',
    },
  }])
})

test('overlapping changes require another review and leave other books and placements alone', async () => {
  const book = await addCompletedBook({ title: 'A', author: 'X', completed: true })
  await placeBook(book.id, shelves[1][3])
  const preview = await previewCsv(sample, mapping)
  await planBook({ title: '雪', author: '小川' })
  const before = await openLibrary()
  await expect(preview.apply([2, 3])).rejects.toThrow(/changed/)
  expect(await openLibrary()).toEqual(before)
  const revised = await previewCsv('Name,By\nＡ,X\n雪,小川\nB,Y', { title: 0, author: 1, finished: null })
  expect(revised.rows.map(r => r.status)).toEqual(['skip', 'skip', 'add'])
  const { library } = await revised.apply([4])
  expect(library.placements).toEqual(before.placements)
  expect(library.unfinished).toEqual(before.unfinished)
  expect(historyOf(library.books[0]).reads[0].finished).toBeNull()
})

test('failure on the second addition rolls back both, then simultaneous retries commit once', async () => {
  const preview = await previewCsv(sample, mapping)
  const add = IDBObjectStore.prototype.add
  vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementationOnce(add).mockImplementationOnce(() => {
    throw new DOMException('Full', 'QuotaExceededError')
  })
  await expect(preview.apply([2, 3])).rejects.toThrow()
  expect((await openLibrary()).books).toEqual([])
  const results = await Promise.all([preview.apply([2, 3]), preview.apply([2, 3])])
  expect(results.map(r => r.added).sort()).toEqual([0, 2])
  expect((await openLibrary()).books).toHaveLength(2)
})
