import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  addCompletedBook, exportCatalog, openLibrary, previewCsv, restoreCatalog, saveOverallRating, saveRead, separateImport,
} from './catalog'
import { proposedRating } from './csv'
import { evidence, historyOf, overallRating } from './reading'

const columns = { title: 0, author: 1, finished: 2, rating: 3, scale: 4, recordId: 5 }
const header = 'Title,Author,Finished,Rating,Scale,RecordId\n'
const row = (score: string, id = 'a', scale = '5') => `Tehanu,Le Guin,1990,${score},${scale},${id}`
const preview = (records: string, source = 'Diary') => previewCsv(header + records, { ...columns, source })
async function saved() {
  const book = (await openLibrary()).books.find(b => b.title === 'Tehanu')!
  return { book, read: historyOf(book).reads[0] }
}

beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  await (await preview(row('4') + '\nEarthsea,Le Guin,1980,3,5,b')).apply([2, 3])
})
afterEach(() => vi.unstubAllGlobals())

test('only selected rating updates apply once, keeping absent books, source history and the overall override', async () => {
  const { book } = await saved()
  await saveOverallRating(book, 2)
  const before = await openLibrary()
  const draft = await preview('\n' + row('0') + '\nTales,Le Guin,2001,4,5,c', 'DIARY')
  expect(draft.rows.map(r => r.status)).toEqual(['update', 'add'])
  expect(draft.missing.map(r => r.title)).toEqual(['Earthsea'])
  expect(proposedRating(draft.rows[0], [], {}).score).toBe(0)
  expect(await openLibrary()).toEqual(before)
  const changed = await draft.apply([3])
  expect(changed).toMatchObject({ added: 0, updated: 1 })
  expect((await draft.apply([3])).library).toEqual(changed.library)
  expect(changed.library.books[0]).toEqual(before.books[0])
  const { read, book: after } = await saved()
  expect(read.rating).toBe(0)
  expect(overallRating(historyOf(after))).toBe(2)
  expect(read.csv).toMatchObject({ rating: '4', ratingChanges: [{ rating: '0', scale: '5', line: 3 }] })
  expect((await preview(row('0'))).rows[0].status).toBe('skip')
  expect((await previewCsv(header + row('1'), { ...columns, source: 'Diary', rating: undefined, scale: undefined })).rows[0].status).toBe('skip')
  await (await preview(row(''))).apply([2])
  expect((await saved()).read.rating).toBeNull()
  await (await preview(row('4'))).apply([2])
  expect((await saved()).read.rating).toBe(4)
})

test('a reader correction, including Unrated, survives a matching source value and a later disagreement', async () => {
  const { book, read } = await saved()
  const stale = await preview(row('3') + '\nTales,Le Guin,2001,4,5,c')
  const edited = await saveRead(book.id, read, { ...read, rating: 3 }, [])
  await expect(stale.apply([2, 3])).rejects.toThrow(/changed/)
  expect(await openLibrary()).toEqual(edited)
  await (await preview(row('3'))).apply([2])
  await (await preview(row('1'))).apply([2])
  const corrected = (await saved()).read
  expect(corrected.rating).toBe(3)
  await saveRead(book.id, corrected, { ...corrected, rating: null }, [])
  const again = await preview(row('5'))
  expect(proposedRating(again.rows[0], [], {})).toMatchObject({ score: null, reason: expect.stringMatching(/priority/) })
  await again.apply([2])
  expect((await saved()).read.rating).toBeNull()
})

test('conflicts keep the displayed score until a preferred source resolves them, below reader edits', async () => {
  await (await preview(row('3'), 'Log')).apply([2], { 2: 0 })
  const conflict = await preview(row('2.25'), 'Log')
  expect(conflict.missing).toEqual([])
  expect(proposedRating(conflict.rows[0], [], {})).toMatchObject({ score: 4, reason: expect.stringMatching(/Conflicting/) })
  await conflict.apply([2])
  const { book, read } = await saved()
  expect(read.rating).toBe(4)
  const stale = await preview(row('1'))
  await saveRead(book.id, read, read, [], { preferred: 'Log', override: false })
  await expect(stale.apply([2])).rejects.toThrow(/changed/)
  await (await preview(row('1'))).apply([2])
  expect((await saved()).read.rating).toBe(2.25)
  await (await preview(row('4.75'), 'log')).apply([2])
  const preferred = (await saved()).read
  expect(preferred.rating).toBe(4.75)
  await saveRead(book.id, preferred, { ...preferred, rating: 0 }, [])
  await (await preview(row('5'), 'Log')).apply([2])
  const file = await exportCatalog()
  vi.stubGlobal('indexedDB', new IDBFactory())
  await restoreCatalog(file)
  const restored = await saved()
  expect(restored.read).toMatchObject({ preferredSource: 'Log', rating: 0 })
  expect(evidence(restored.read)).toHaveLength(2)
  const split = await separateImport(restored.book, { as: 'reread', readId: read.id, link: 0 })
  const reads = historyOf(split.books.find(b => b.id === book.id)!).reads
  expect(reads.map(r => r.rating)).toEqual([0, 5])
  expect(reads[0].preferredSource).toBeUndefined()
})

test('two changes on a single read share the selected outcome and retain non-native scales', async () => {
  await (await preview(row('4', 'c'))).apply([2], { 2: 0 })
  const draft = await preview(row('2', 'c') + '\n' + row('2'))
  expect(proposedRating(draft.rows[0], [], {}).score).toBe(4)
  for (const item of draft.rows) expect(proposedRating(item, draft.rows, {}).score).toBe(2)
  await draft.apply([3, 2])
  expect((await saved()).read.rating).toBe(2)
  await (await preview(row('8.30', 'c', '10'))).apply([2])
  expect((await saved()).read.rating).toBe(2)
  expect((await saved()).read.links![0].ratingChanges?.at(-1)).toMatchObject({ rating: '8.30', scale: '10' })
})

test('without an ID a score change is still a revision, and reusing an ID for another work is unsafe', async () => {
  const original = 'Tales,Le Guin,2001,4,5,'
  await (await preview(original)).apply([2])
  const next = await preview(original.replace(',4,', ',3,') + '\n' + row('0').replace('Tehanu', 'Lavinia'))
  expect(next.rows.map(r => r.status)).toEqual(['update', 'error'])
  await next.apply([2])
  expect(historyOf((await openLibrary()).books[0]).reads[0].rating).toBe(3)
})

test('conflicting revisions of one source record are held for review regardless of order', async () => {
  const before = await openLibrary()
  for (const scores of [['1', '5'], ['5', '1'], ['4', '1', '4'], ['1', '1', '5']]) {
    const draft = await preview(scores.map(score => row(score)).join('\n'))
    for (const item of draft.rows) {
      expect(item.reason).toMatch(/Conflicting/)
      await expect(draft.apply([item.line])).rejects.toThrow(/reviewed/)
    }
  }
  expect(await openLibrary()).toEqual(before)
  const same = await preview(row('1') + '\n' + row('1'))
  expect(same.rows.map(r => r.status)).toEqual(['update', 'skip'])
  await same.apply([2])
  expect((await saved()).read.rating).toBe(1)
})

test.each([undefined, 'Notebook'])('separating an imported score leaves a manual read unrated with preference %s', async preferred => {
  const manual = await addCompletedBook({ title: 'Lavinia', author: 'Le Guin', completed: true })
  const file = (score: string) => preview(row(score).replace('Tehanu', 'Lavinia'), 'Notebook')
  await (await file('4')).apply([2], { 2: 0 })
  const find = async () => (await openLibrary()).books.find(b => b.id === manual.id)!
  if (preferred) {
    const read = historyOf(await find()).reads[0]
    await saveRead(manual.id, read, read, [], { preferred, override: false })
  }
  await (await file('3')).apply([2])
  const book = await find()
  const read = historyOf(book).reads[0]
  expect(read.rating).toBe(3)
  await separateImport(book, { readId: read.id, link: 0, as: 'reread' })
  const reads = historyOf(await find()).reads
  expect(reads.map(r => r.rating ?? null)).toEqual([null, 3])
  expect(reads[0].preferredSource).toBeUndefined()
})
