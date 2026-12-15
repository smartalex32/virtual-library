import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { encodeCatalog, verifyCatalog } from './backup'
import {
  addCompletedBook, changeDisplay, exportCatalog, importStatus, openLibrary, planBook, previewCsv,
  previewImportUndo, restoreCatalog, saveRead, updateMilestones,
} from './catalog'
import { lifetimeWorks } from './milestones'
import { readingTotals } from './readingTotals'

beforeEach(() => vi.stubGlobal('indexedDB', new IDBFactory()))
afterEach(() => vi.unstubAllGlobals())

const book = { title: 'Tehanu', author: 'Le Guin', completed: true }
const mapping = { title: 0, author: 1, finished: 2, source: 'Notebook' }
const file = 'Title,Author,Finished\nTehanu,Le Guin,1998\nKindred,Butler,2000\nBeloved,Morrison,2001'

test('correct a duplicate import, restore below the threshold and regain eligibility without another grant', async () => {
  await addCompletedBook(book)
  const review = await previewCsv(file, mapping)
  expect((await openLibrary()).milestones).toBeUndefined()
  const separate = review.rows[0].choices!.findIndex(choice => choice.label === 'Different work')
  const lines = review.rows.map(row => row.selectionId)
  const imported = await review.apply(lines, { [lines[0]]: separate })
  expect(imported.library.milestones).toEqual({ earnedThrough: 3 })
  await updateMilestones({ seenThrough: 3 })
  const displayed = await updateMilestones({ emblem: 3 })
  const undo = await previewImportUndo((await importStatus()).receipts[0].batchId)
  const corrected = await undo.apply()
  expect(lifetimeWorks(corrected.books)).toBe(1)
  expect(corrected.milestones).toEqual(displayed.milestones)
  const backup = await exportCatalog()
  vi.stubGlobal('indexedDB', new IDBFactory())
  expect(await restoreCatalog(backup)).toEqual(corrected)
  const linked = await (await previewCsv(file, mapping)).apply(lines, { [lines[0]]: 0 })
  expect(lifetimeWorks(linked.library.books)).toBe(3)
  expect(linked.library.milestones).toEqual({ earnedThrough: 3, seenThrough: 3, emblem: 3 })
  expect(await openLibrary()).toEqual(linked.library)
})

test('use the same lifetime credit as reading totals across archives, rereads and edited omnibus credits', async () => {
  const a = await addCompletedBook(book)
  await planBook({ ...book, title: 'Kindred' })
  await saveRead(a.id, null, { started: null, finished: null, editionIds: [] }, [])
  const archived = await changeDisplay(await openLibrary(), a.id, { type: 'archive' })
  expect(archived.milestones).toBeUndefined()
  const volume = await changeDisplay(archived, a.id, { type: 'omnibus', draft: {
    kind: 'Omnibus', pages: null, split: false,
    works: ['A', 'B', 'C', 'D', 'E'].map(title => ({ title, credited: true })),
  } })
  expect(lifetimeWorks(volume.books)).toBe(readingTotals(volume.books).works.length)
  expect(volume.milestones).toEqual({ earnedThrough: 5 })
  await updateMilestones({ seenThrough: 3 })
  expect((await openLibrary()).milestones).toEqual({ earnedThrough: 5, seenThrough: 3 })
  const single = await changeDisplay(volume, a.id, { type: 'omnibus', draft: null })
  expect(lifetimeWorks(single.books)).toBe(1)
  expect(single.milestones?.earnedThrough).toBe(5)
  await expect(updateMilestones({ emblem: 10 })).rejects.toThrow()
  expect(await openLibrary()).toEqual(single)
})

test('backfill old exports, keep higher awards after stale acknowledgments and reject damaged emblems', async () => {
  for (const title of ['A', 'B', 'C', 'D', 'E']) await addCompletedBook({ ...book, title })
  const { books } = await openLibrary()
  vi.stubGlobal('indexedDB', new IDBFactory())
  const library = await restoreCatalog(await encodeCatalog({ books, placements: [] }))
  expect(library.milestones).toEqual({ earnedThrough: 5 })
  await updateMilestones({ seenThrough: 5 })
  await updateMilestones({ seenThrough: 3 })
  expect((await openLibrary()).milestones?.seenThrough).toBe(5)
  const backup = JSON.parse(await exportCatalog())
  await expect(verifyCatalog(JSON.stringify({ ...backup, version: 13 }))).rejects.toThrow()
  for (const patch of [{ earnedThrough: 4 }, { seenThrough: 25 }, { emblem: 10 }, { emblem: '3' }]) {
    const damaged = { ...library, milestones: Object.assign({}, library.milestones!, patch) }
    await expect(verifyCatalog(await encodeCatalog(damaged))).rejects.toThrow()
  }
})

test('undoing the entire catalog keeps the original emblem even through a clean restore', async () => {
  const review = await previewCsv(file, mapping)
  await review.apply(review.rows.map(row => row.selectionId))
  await updateMilestones({ seenThrough: 3 })
  await updateMilestones({ emblem: 3 })
  const undo = await previewImportUndo((await importStatus()).receipts[0].batchId)
  const empty = await undo.apply()
  expect(empty.books).toHaveLength(0)
  expect(empty.milestones).toEqual({ earnedThrough: 3, seenThrough: 3, emblem: 3 })
  const backup = await exportCatalog()
  vi.stubGlobal('indexedDB', new IDBFactory())
  expect(await restoreCatalog(backup)).toEqual(empty)
  expect((await restoreCatalog(await encodeCatalog({ books: [], placements: [] }))).milestones).toEqual(empty.milestones)
})
