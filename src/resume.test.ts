import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  addCompletedBook, applyStagedCsv, discardCsv, exportCatalog, importStatus, openLibrary,
  resumeCsv, saveCsvSelection, stageCsv,
} from './catalog'
import { parseCsv } from './csv'
import { historyOf } from './reading'

const mapping = { title: 0, author: 1, finished: null, source: 'Notebook' }
const large = parseCsv('Title,Author,Notes\n' +
  Array.from({ length: 500 }, (_, i) => `Book ${i},Writer,"private\nnotes"`).join('\n'))
const ignore = () => {}

beforeEach(() => { vi.stubGlobal('indexedDB', new IDBFactory()) })
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

test('interrupt a large review, resume from its checkpoint and discard without publishing anything', async () => {
  await addCompletedBook({ title: 'Saved', author: 'Writer', completed: true })
  const before = await exportCatalog()
  const ticket = await stageCsv('books.csv', large, mapping)
  let checkpoint = 0
  await expect(resumeCsv(ticket, (done, total) => {
    expect(total).toBe(500)
    checkpoint = done
    throw new Error('Interrupted')
  })).rejects.toThrow('Interrupted')
  expect(checkpoint).toBeGreaterThan(0)
  expect(checkpoint).toBeLessThan(500)
  const { pending } = await importStatus()
  expect(pending?.processed).toBe(checkpoint)
  await expect(stageCsv('other.csv', large, mapping)).rejects.toThrow(/pending/)
  const progress: number[] = []
  const review = await resumeCsv(pending!, done => progress.push(done))
  expect(progress[0]).toBeGreaterThan(checkpoint)
  expect(progress.at(-1)).toBe(500)
  expect(review.rows).toHaveLength(500)
  expect(await exportCatalog()).toBe(before)
  await discardCsv(ticket)
  await expect(resumeCsv(ticket, ignore)).rejects.toThrow()
  expect(await importStatus()).toEqual({ pending: undefined, receipts: [] })
  expect(await exportCatalog()).toBe(before)
})

test('a failed write preserves the exact confirmation and simultaneous retries commit one batch', async () => {
  const ticket = await stageCsv('books.csv', large, mapping)
  const review = await resumeCsv(ticket, ignore)
  const ids = review.rows.map(row => row.selectionId)
  const confirmed = await saveCsvSelection(review, ids, {}, true)
  await expect(discardCsv(ticket)).rejects.toThrow(/changed/)
  const add = IDBObjectStore.prototype.add
  vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (this: IDBObjectStore, value) {
    if (value.batchId) throw new DOMException('Full', 'QuotaExceededError')
    return add.call(this, value)
  })
  await expect(applyStagedCsv(confirmed)).rejects.toThrow()
  vi.restoreAllMocks()
  expect(await openLibrary()).toEqual({ books: [], placements: [] })
  const { pending, receipts } = await importStatus()
  expect(receipts).toEqual([])
  expect(pending).toMatchObject({ confirmed: true, count: 500 })
  const resumed = await resumeCsv(pending!, ignore)
  expect(resumed.selected).toEqual(ids)
  const outcomes = await Promise.all([applyStagedCsv(resumed.ticket), applyStagedCsv(confirmed)])
  expect(outcomes.map(r => r.added).sort()).toEqual([0, 500])
  const { books } = await openLibrary()
  expect(books).toHaveLength(500)
  expect(new Set(books.map(b => historyOf(b).reads[0].csv?.batchId))).toEqual(new Set([ticket.id]))
  expect(await exportCatalog()).not.toContain('private')
  expect(await importStatus()).toEqual({ pending: undefined, receipts: [
    expect.objectContaining({ source: 'Notebook', batchId: ticket.id, added: 500, updated: 0 }),
  ] })
})

test('resuming never applies a stale choice to a new match', async () => {
  const ticket = await stageCsv('a.csv', parseCsv('Title,Author\nA,B'), mapping)
  const review = await resumeCsv(ticket, ignore)
  const confirmed = await saveCsvSelection(review, [2], {}, true)
  await addCompletedBook({ title: 'A', author: 'B', completed: true })
  await expect(applyStagedCsv(confirmed)).rejects.toThrow(/changed/)
  const next = await resumeCsv(confirmed, ignore)
  expect(next).toMatchObject({ changed: true, selected: [], decisions: {} })
  expect(next.rows[0].status).toBe('match')
  expect((await openLibrary()).books).toHaveLength(1)
  expect((await importStatus()).receipts).toEqual([])
})

test('retrying an older confirmation after a newer rating cannot replay the edit or consume another file', async () => {
  async function rate(score: number) {
    const file = parseCsv('Title,Author,Rating\nA,B,' + score)
    const draft = await stageCsv('a.csv', file, { ...mapping, rating: 2 })
    const review = await resumeCsv(draft, ignore)
    const confirmation = await saveCsvSelection(review, [2], {}, true)
    await applyStagedCsv(confirmation)
    return confirmation
  }
  await rate(1)
  const old = await rate(2)
  await rate(3)
  const next = await stageCsv('other.csv', large, mapping)
  const before = await importStatus()
  expect(before.pending?.id).toBe(next.id)
  expect(before.receipts).toHaveLength(3)
  const { library } = await applyStagedCsv(old)
  expect(historyOf(library.books[0]).reads[0].rating).toBe(3)
  expect(await importStatus()).toEqual(before)
})
