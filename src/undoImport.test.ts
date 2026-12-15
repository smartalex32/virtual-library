import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  addCompletedBook, changeDisplay, changeJournalEntry, restoreCatalog, saveNote, exportCatalog, importStatus, openLibrary, placeBook, previewCsv,
  previewImportUndo, saveRead, trackReading,
} from './catalog'
import { attachments } from './journal'
import { shelves } from './nook'
import { evidence, historyOf, overallRating } from './reading'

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

test('disputed updates retain the displayed score even when it differs from both current sources', async () => {
  await importRows('A', first)
  await importRows('B', first.replace(',4,a', ',3,b'))
  await importRows('A', first.replace(',4,a', ',2,a'))
  const latest = await importRows('A', first.replace(',4,a', ',1,a'))
  const before = historyOf(latest.books[0]).reads[0]
  expect(before.rating).toBe(4)
  const plan = await previewImportUndo(before.csv!.ratingChanges!.at(-1)!.batchId)
  const restored = historyOf((await plan.apply()).books[0]).reads[0]
  expect(restored.rating).toBe(4)
  expect(restored.csv?.ratingChanges).toMatchObject([{ rating: '2' }])
})

test('a surviving source can support the displayed score even if the first remaining source disagrees', async () => {
  await importRows('A', first)
  await importRows('B', first.replace(',4,a', ',2,b'))
  await importRows('C', first)
  const restored = await (await previewImportUndo(await batch('A'))).apply()
  expect(historyOf(restored.books[0]).reads[0].rating).toBe(4)
})

test('corrections survive even when the next primary source happens to match the reader', async () => {
  const { books: [book] } = await importRows('A', first)
  const read = historyOf(book).reads[0]
  const edition = { id: 'local', name: 'Mine', format: 'Ebook' } as const
  await saveRead(book.id, read, { ...read, finished: '2001-02-04', editionIds: ['local'] }, [edition])
  await importRows('B', audio.replace('Audiobook,Unabridged', 'Ebook,Mine'), { 2: 0 })
  await importRows('C', audio.replace('02-04', '02-05'), { 2: 0 })
  for (const source of ['A', 'B']) {
    const saved = await (await previewImportUndo(await batch(source))).apply()
    expect(historyOf(saved.books[0]).reads[0]).toMatchObject({
      finished: '2001-02-04', editionIds: ['local', expect.any(String)],
    })
  }
  expect((await previewImportUndo(await batch('C'))).items[0].conflict).toMatch(/edits/)
})

test('compare edition identities when a corrected label differs only in case', async () => {
  const { books: [book] } = await importRows('A', first)
  const read = historyOf(book).reads[0]
  const edition = { id: 'local', name: 'PAPERBACK', format: 'Print' } as const
  await saveRead(book.id, read, { ...read, editionIds: ['local'] }, [edition])
  await importRows('B', audio, { 2: 0 })
  const restored = await (await previewImportUndo(await batch('A'))).apply()
  expect(historyOf(restored.books[0]).reads[0].editionIds).toContain('local')
})

test('a deselected imported edition leaves with its last source', async () => {
  const original = await importRows('A', first)
  const { books: [book] } = await importRows('B', audio, { 2: 0 })
  const read = historyOf(book).reads[0]
  await saveRead(book.id, read, { ...read, editionIds: [read.editionIds[0]] }, [])
  const restored = await (await previewImportUndo(await batch('B'))).apply()
  expect(historyOf(restored.books[0]).editions).toEqual(historyOf(original.books[0]).editions)
})

test('a remembered score from an undone source cannot return when its revision is undone', async () => {
  await importRows('A', first)
  await importRows('B', first.replace(',4,a', ',3,b'))
  await importRows('C', first.replace(',4,a', ',2,c'))
  await importRows('B', first.replace(',4,a', ',1,b'))
  await (await previewImportUndo(await batch('A'))).apply()
  const read = historyOf((await openLibrary()).books[0]).reads[0]
  const plan = await previewImportUndo(read.csv!.ratingChanges!.at(-1)!.batchId)
  expect(plan.items[0].details.join()).not.toContain('4 / 5')
  const restored = historyOf((await plan.apply()).books[0]).reads[0]
  expect(restored.rating).toBe(3)
  expect(evidence(restored).map(r => r.rating)).toEqual(['3', '2'])
})

test('removing a disputing source resolves to the remaining undisputed rating', async () => {
  await importRows('A', first)
  await importRows('B', first.replace(',4,a', ',3,b'))
  const updated = await importRows('A', first.replace(',4,a', ',2,a'))
  expect(historyOf(updated.books[0]).reads[0].rating).toBe(4)
  const plan = await previewImportUndo(await batch('B'))
  expect(plan.items[0].details[0]).toContain('from 4 / 5 to 2 / 5')
  expect(historyOf((await plan.apply()).books[0]).reads[0].rating).toBe(2)
})

test('removing a link never adopts a score the reader of a manual read never displayed', async () => {
  await addCompletedBook({ title: 'Earthsea', author: 'Le Guin', completed: true })
  await importRows('X', first, { 2: 0 })
  await importRows('Y', first.replace(',4,a', ',3,b'), { 2: 0 })
  const { books } = await (await previewImportUndo(await batch('Y'))).apply()
  const read = historyOf(books[0]).reads[0]
  expect(read.rating ?? null).toBeNull()
  expect(read.links).toMatchObject([{ rating: '4' }])
})

test('undoing a middle revision restores the earlier score when it was the only support for the display', async () => {
  await importRows('A', first)
  const original = await batch('A')
  await importRows('A', first.replace(',4,a', ',2,a'))
  const revision = (await importStatus()).receipts.find(r => r.batchId !== original)!.batchId
  await importRows('B', first.replace(',4,a', ',3,b'))
  const latest = await importRows('A', first.replace(',4,a', ',1,a'))
  expect(overallRating(historyOf(latest.books[0]))).toBe(2)
  const plan = await previewImportUndo(revision)
  expect(plan.items[0].details[0]).toContain('from 2 / 5 to 4 / 5')
  const saved = (await plan.apply()).books[0]
  const read = historyOf(saved).reads[0]
  expect(read.rating).toBe(4)
  expect(read.csv?.ratingChanges).toMatchObject([{ rating: '1', previousScore: 4 }])
  expect(overallRating(historyOf((await openLibrary()).books[0]))).toBe(4)
})

test('undoing a middle revision keeps a displayed score that a later independent source still reports', async () => {
  await importRows('A', first)
  const original = await batch('A')
  await importRows('A', first.replace(',4,a', ',2,a'))
  const revision = (await importStatus()).receipts.find(r => r.batchId !== original)!.batchId
  await importRows('B', first.replace(',4,a', ',2,b'))
  await importRows('A', first.replace(',4,a', ',1,a'))
  const plan = await previewImportUndo(revision)
  expect(plan.items[0].details[0]).not.toContain('Rating from')
  const read = historyOf((await plan.apply()).books[0]).reads[0]
  expect(read.rating).toBe(2)
  expect(read.csv?.ratingChanges).toMatchObject([{ rating: '1', previousScore: 4 }])
})

const unrated = first.replace(',4,a', ',,a')
async function latestBatch(read: { csv?: { ratingChanges?: { batchId: string }[] } }, index = -1) {
  return read.csv!.ratingChanges!.at(index)!.batchId
}
async function displayed() {
  return historyOf((await openLibrary()).books[0]).reads[0]
}

test('removing a disputing link adopts the sole remaining revised score on an unrated read', async () => {
  await importRows('A', unrated)
  await importRows('B', first.replace(',4,a', ',3,b'))
  await importRows('A', first.replace(',4,a', ',2,a'))
  expect((await displayed()).rating ?? null).toBeNull()
  const plan = await previewImportUndo(await batch('B'))
  expect(plan.items[0].details[0]).toContain('from unrated to 2 / 5')
  await plan.apply()
  expect((await displayed()).rating).toBe(2)
})

test('an explicit Unrated choice survives removing the disputing link', async () => {
  const { books: [book] } = await importRows('A', unrated)
  await importRows('B', first.replace(',4,a', ',3,b'))
  await importRows('A', first.replace(',4,a', ',2,a'))
  const read = await displayed()
  await saveRead(book.id, read, { ...read, rating: null }, [], { override: true })
  const plan = await previewImportUndo(await batch('B'))
  expect(plan.items[0].details[0]).not.toContain('Rating from')
  await plan.apply()
  expect((await displayed()).rating ?? null).toBeNull()
})

test('undoing a cleared rating restores the earlier score once a later dispute is left', async () => {
  await importRows('A', first)
  await importRows('A', unrated)
  await importRows('B', first.replace(',4,a', ',3,b'))
  await importRows('A', first.replace(',4,a', ',1,a'))
  const before = await displayed()
  expect(before.rating ?? null).toBeNull()
  const plan = await previewImportUndo(await latestBatch(before, 0))
  expect(plan.items[0].details[0]).toContain('from unrated to 4 / 5')
  await plan.apply()
  const read = await displayed()
  expect(read.rating).toBe(4)
  expect(read.csv?.ratingChanges).toMatchObject([{ rating: '1', previousScore: 4 }])
})

test('an explicit Unrated choice survives undoing the cleared rating', async () => {
  const { books: [book] } = await importRows('A', first)
  await importRows('A', unrated)
  await importRows('B', first.replace(',4,a', ',3,b'))
  await importRows('A', first.replace(',4,a', ',1,a'))
  const read = await displayed()
  await saveRead(book.id, read, { ...read, rating: null }, [], { override: true })
  await (await previewImportUndo(await latestBatch(read, 0))).apply()
  expect((await displayed()).rating ?? null).toBeNull()
})

test('a never-rated manual read stays unrated when a cleared link rating is undone', async () => {
  await addCompletedBook({ title: 'Earthsea', author: 'Le Guin', completed: true })
  await importRows('X', first, { 2: 0 })
  await importRows('X', unrated)
  await importRows('Y', first.replace(',4,a', ',3,b'), { 2: 0 })
  await importRows('X', first.replace(',4,a', ',1,a'))
  const before = await displayed()
  expect(before.rating ?? null).toBeNull()
  const cleared = before.links![0].ratingChanges![0].batchId
  const plan = await previewImportUndo(cleared)
  expect(plan.items[0].details[0]).not.toContain('Rating from')
  await plan.apply()
  expect((await displayed()).rating ?? null).toBeNull()
})

test('undoing one side of a dispute keeps a displayed score the other source still reports', async () => {
  await importRows('A', first)
  await importRows('B', first.replace(',4,a', ',3,b'))
  await importRows('A', first.replace(',4,a', ',2,a'))
  await importRows('B', first.replace(',4,a', ',2,b'))
  const before = await displayed()
  expect(before.rating).toBe(2)
  const plan = await previewImportUndo(await latestBatch(before))
  expect(plan.items[0].details[0]).not.toContain('Rating from')
  await plan.apply()
  const kept = await displayed()
  expect(kept.rating).toBe(2)
  // Once no source reports 2, the score displayed before B's update returns.
  const last = await previewImportUndo(kept.links![0].ratingChanges![0].batchId)
  expect(last.items[0].details[0]).toContain('from 2 / 5 to 4 / 5')
  await last.apply()
  expect((await displayed()).rating).toBe(4)
})

test('successive undos keep a displayed score that a linked source still reports', async () => {
  await importRows('A', first)
  await importRows('A', first.replace(',4,a', ',2,a'))
  await importRows('B', first.replace(',4,a', ',2,b'))
  await importRows('A', first.replace(',4,a', ',1,a'))
  const before = await displayed()
  expect(before.rating).toBe(2)
  for (const index of [0, 0]) {
    const read = await displayed()
    const plan = await previewImportUndo(await latestBatch(read, index))
    expect(plan.items[0].details[0]).not.toContain('Rating from')
    await plan.apply()
    expect((await displayed()).rating).toBe(2)
  }
  expect((await displayed()).csv?.ratingChanges).toBeUndefined()
})

test('undoing a link update never adopts the link’s own earlier score on an unrated read', async () => {
  await importRows('A', unrated)
  await importRows('B', first.replace(',4,a', ',3,b'))
  await importRows('B', first.replace(',4,a', ',5,b'))
  const before = await displayed()
  expect(before.rating).toBe(5)
  const plan = await previewImportUndo(before.links![0].ratingChanges![0].batchId)
  expect(plan.items[0].details[0]).toContain('from 5 / 5 to unrated')
  await plan.apply()
  expect((await displayed()).rating ?? null).toBeNull()
})

// Each step imports one source's score for the same read. Blank is unrated.
// The undone step is identified by its position in the sequence.
async function sequence(steps: string[], batches: string[] = []) {
  for (const step of steps) {
    const [source, score] = step.split('=')
    const known = new Set(batches)
    await importRows(source, first.replace(',4,a', ',' + score + ',' + source.toLowerCase()))
    batches.push((await importStatus()).receipts.find(r => !known.has(r.batchId))!.batchId)
  }
  return batches
}
const text = (score: number | null) => score === null ? 'unrated' : score + ' / 5'

test.each([
  // The reported continuing disputes keep what is displayed.
  { steps: ['A=', 'B=3', 'A=2', 'C='], undo: 3, before: null, after: null },
  { steps: ['A=', 'B=3', 'A=2', 'C=5'], undo: 3, before: null, after: null },
  { steps: ['A=4', 'A=3', 'A=2', 'B=5', 'A=1'], undo: 1, before: 2, after: 2 },
  { steps: ['A=4', 'A=2', 'A=', 'B=3', 'A=1'], undo: 1, before: null, after: null },
  // An unrelated source revision leaves a disputed display alone.
  { steps: ['A=', 'B=3', 'A=2', 'B=5', 'C=4'], undo: 3, before: null, after: null },
  { steps: ['A=4', 'A=3', 'B=5', 'C=1', 'A=2'], undo: 1, before: 3, after: 4 },
  // The display has lost its only support, so the replaced score returns.
  { steps: ['A=4', 'A=', 'B=3', 'A=1'], undo: 1, before: null, after: 4 },
  { steps: ['A=4', 'A=', 'B=3', 'A=4.1'], undo: 1, before: null, after: 4 },
  { steps: ['A=', 'A=4', 'A=', 'B=3', 'C=5'], undo: 2, before: null, after: 4 },
  { steps: ['A=', 'A=4', 'B=3', 'A=2'], undo: 1, before: 4, after: null },
  { steps: ['A=4', 'A=2', 'B=5', 'A=1'], undo: 1, before: 2, after: 4 },
  // A score settled by the remaining sources still decides.
  { steps: ['A=4', 'A=2', 'B=5', 'A=5', 'C=1'], undo: 1, before: 5, after: 5 },
  { steps: ['A=4', 'B=3', 'A=3'], undo: 2, before: 3, after: 3 },
])('undo step $undo of $steps keeps the display only while surviving evidence supports it', async ({ steps, undo, before, after }) => {
  const batches = await sequence(steps)
  expect((await displayed()).rating ?? null).toBe(before)
  const plan = await previewImportUndo(batches[undo])
  const detail = plan.items[0].details[0]
  if (before === after) expect(detail).not.toContain('Rating from')
  else expect(detail).toContain('from ' + text(before) + ' to ' + text(after))
  await plan.apply()
  expect((await displayed()).rating ?? null).toBe(after)
})

test('an explicit rating survives undoing a source or revision during a dispute', async () => {
  const batches = await sequence(['A=', 'B=3', 'A=2', 'C=5'])
  const { books: [book] } = await openLibrary()
  const read = await displayed()
  await saveRead(book.id, read, { ...read, rating: 1 }, [], { override: true })
  for (const undo of [3, 2]) {
    const plan = await previewImportUndo(batches[undo])
    expect(plan.items[0].details[0]).not.toContain('Rating from')
    await plan.apply()
    expect((await displayed()).rating).toBe(1)
  }
})

test('a never-rated manual read stays unrated while its links dispute and change', async () => {
  await addCompletedBook({ title: 'Earthsea', author: 'Le Guin', completed: true })
  await importRows('X', first, { 2: 0 })
  await importRows('Y', first.replace(',4,a', ',3,b'), { 2: 0 })
  await importRows('X', first.replace(',4,a', ',2,a'))
  await importRows('Z', first.replace(',4,a', ',5,c'), { 2: 0 })
  expect((await displayed()).rating ?? null).toBeNull()
  for (const undo of [await batch('Z'), (await displayed()).links![0].ratingChanges![0].batchId]) {
    const plan = await previewImportUndo(undo)
    expect(plan.items[0].details[0]).not.toContain('Rating from')
    await plan.apply()
    expect((await displayed()).rating ?? null).toBeNull()
  }
})

// An original dispute between A and B continues while a passive link C comes
// and goes. Linking never changes the display, so removing it is neutral.
const disputes = [
  ['A=4.1', 'B=3', 'A=2'],
  ['A=4.1', 'B=3'],
  ['A=4.1', 'B=4.2', 'A=2'],
  ['A=4', 'B=3', 'A=2'],
  ['A=4', 'B=3'],
  ['A=', 'B=3', 'A=2'],
  ['A=4', 'A=', 'B=3', 'A=1'],
  ['A=4', 'A=2', 'B=5', 'A=1'],
]
test.each(disputes.flatMap(steps => ['5', '', '4.2', '2', '3'].map(score => ({ steps, score }))))(
  'adding then removing a passive link C=$score during dispute $steps is neutral', async ({ steps, score }) => {
    const batches = await sequence(steps)
    const original = (await displayed()).rating ?? null
    await sequence(['C=' + score], batches)
    expect((await displayed()).rating ?? null).toBe(original)
    const plan = await previewImportUndo(batches.at(-1)!)
    expect(plan.items[0].details[0]).not.toContain('Rating from')
    await plan.apply()
    const read = await displayed()
    expect(read.rating ?? null).toBe(original)
    expect(evidence(read).map(record => record.source)).toEqual(['A', 'B'])
  })

test.each([
  // The reported non-native case, with either a score or a blank on the link.
  { steps: ['A=4.1', 'B=3', 'A=2', 'C=5'], before: null, after: null },
  { steps: ['A=4.1', 'B=3', 'A=2', 'C='], before: null, after: null },
  // Once the dispute disappears, the settled score from an adopting source wins.
  { steps: ['A=4.1', 'C=3', 'A=2'], before: null, after: 2 },
  { steps: ['A=4.1', 'C=3', 'A='], before: 3, after: null },
  // A link's own score is never adopted, even when it is the only native one.
  { steps: ['A=4.1', 'C=3'], before: null, after: null },
])('removing passive link C from $steps leaves $before as $after', async ({ steps, before, after }) => {
  const batches = await sequence(steps)
  expect((await displayed()).rating ?? null).toBe(before)
  const plan = await previewImportUndo(batches[steps.findIndex(step => step.startsWith('C='))])
  const detail = plan.items[0].details[0]
  if (before === after) expect(detail).not.toContain('Rating from')
  else expect(detail).toContain('from ' + text(before) + ' to ' + text(after))
  await plan.apply()
  expect((await displayed()).rating ?? null).toBe(after)
})

test('removing the link that last supported a disputed score restores the score its revision replaced', async () => {
  const batches = await sequence(['A=4', 'A=2', 'B=2', 'C=5', 'A=1'])
  expect((await displayed()).rating).toBe(2)
  await (await previewImportUndo(batches[1])).apply()
  expect((await displayed()).rating).toBe(2)
  const plan = await previewImportUndo(batches[2])
  expect(plan.items[0].details[0]).toContain('from 2 / 5 to 4 / 5')
  await plan.apply()
  expect((await displayed()).rating).toBe(4)
})

test('removing the blank link that last supported Unrated restores the score its revision replaced', async () => {
  const batches = await sequence(['A=4', 'A=', 'B=3', 'C=', 'A=1'])
  expect((await displayed()).rating ?? null).toBeNull()
  await (await previewImportUndo(batches[1])).apply()
  expect((await displayed()).rating ?? null).toBeNull()
  const plan = await previewImportUndo(batches[3])
  expect(plan.items[0].details[0]).toContain('from unrated to 4 / 5')
  await plan.apply()
  expect((await displayed()).rating).toBe(4)
})

test('a never-rated manual read stays unrated when a passive link leaves a non-native dispute', async () => {
  await addCompletedBook({ title: 'Earthsea', author: 'Le Guin', completed: true })
  await importRows('X', first.replace(',4,a', ',4.1,a'), { 2: 0 })
  await importRows('Y', first.replace(',4,a', ',3,b'), { 2: 0 })
  await importRows('Z', first.replace(',4,a', ',,c'), { 2: 0 })
  expect((await displayed()).rating ?? null).toBeNull()
  const plan = await previewImportUndo(await batch('Z'))
  expect(plan.items[0].details[0]).not.toContain('Rating from')
  await plan.apply()
  expect((await displayed()).rating ?? null).toBeNull()
})

test('only a populated series name protects an otherwise untouched imported work', async () => {
  const imported = await importRows('Log', first)
  const id = imported.books[0].id
  const batchId = await batch('Log')
  const blank = await changeDisplay(imported, id, { type: 'series', name: '  ' })
  expect(blank).toEqual(imported)
  const grouped = await changeDisplay(blank, id, { type: 'series', name: 'Earthsea' })
  expect((await previewImportUndo(batchId)).items[0].conflict).toMatch(/series/)
  await changeDisplay(grouped, id, { type: 'series', name: '' })
  expect((await (await previewImportUndo(batchId)).apply()).books).toEqual([])
})

test('undo keeps a local edition for a quote when another source takes over the read', async () => {
  const { books: [book] } = await importRows('Print', first)
  const { editions: [print] } = historyOf(book)
  await importRows('Audio', audio, { 2: 0 })
  const linked = await importRows('Library', audio.replace(',c', ',d'), { 2: 0 })
  const [original] = historyOf(linked.books[0]).reads
  const saved = await saveNote(book.id, null, { text: 'In the margin', eventDate: null,
    target: `edition:${print.id}`, passage: { kind: 'Page', value: '14' } })
  const undo = await previewImportUndo(await batch('Print'))
  expect(undo.items[0].details.join(' ')).toContain('Keep Print · Paperback locally')
  await undo.apply()
  const [kept] = (await openLibrary()).books
  expect(kept.journal).toEqual(saved.books[0].journal)
  const history = historyOf(kept)
  expect(evidence(history.reads[0])).toEqual(original.links)
  expect(history.reads[0].editionIds).toEqual([history.editions[1].id])
  expect(history.editions[0]).toEqual({ id: print.id, name: 'Paperback', format: 'Print' })
  expect(attachments(kept).get(kept.journal![0].target)).toBe('Edition · Print · Paperback')
})

test('undo keeps only referenced context, including a trashed revision, across backup and re-import', async () => {
  const { books: [book] } = await importRows('Diary', first + '\n' + audio, { 3: 0 })
  const { editions: [print], reads: [read] } = historyOf(book)
  const original = await saveNote(book.id, null, { text: 'Earlier', target: `read:${read.id}`, eventDate: null })
  const revised = await saveNote(book.id, original.books[0].journal![0], {
    text: 'Later', target: `edition:${print.id}`, eventDate: null,
  })
  const trash = await changeJournalEntry(book.id, revised.books[0].journal![0], 'trash')
  const undo = await previewImportUndo(await batch('Diary'))
  expect(undo.items[0].details.join(' ')).toContain('Keep a local reference to Read 1')
  expect(await openLibrary()).toEqual(trash)
  const saved = await undo.apply()
  expect(saved.books).toEqual([])
  const local = saved.unfinished![0]
  expect(local.journal).toEqual(trash.books[0].journal)
  expect(local.attempts).toEqual([])
  expect(local.readingHistory).toBeUndefined()
  expect([...attachments(local).values()]).toEqual(['Whole work', 'Edition · Print · Paperback', 'Read 1 · 2001-02-03 · Journal only'])
  const file = await exportCatalog()
  vi.stubGlobal('indexedDB', new IDBFactory())
  await expect(restoreCatalog(JSON.stringify({ ...JSON.parse(file), version: 10 }))).rejects.toThrow()
  const restored = await restoreCatalog(file)
  const recovered = await changeJournalEntry(book.id, restored.unfinished![0].journal![0], 'recover')
  await changeJournalEntry(book.id, recovered.unfinished![0].journal![0], { restore: 0 })
  const again = await importRows('Diary', first, { 2: 0 })
  expect(again.unfinished).toBeUndefined()
  expect(again.books).toHaveLength(1)
  expect(again.books[0].id).toBe(book.id)
  expect(historyOf(again.books[0]).reads).toHaveLength(1)
  expect(historyOf(again.books[0]).editions.map(e => e.id)).toEqual([print.id])
  expect(attachments(again.books[0]).get(again.books[0].journal![0].target)).toBe('Read 1 · 2001-02-03 · Journal only')
})

test('undo removes a reading list source while preserving the note through a later finish', async () => {
  const csv = 'Title,Author,Exclusive Shelf,Date Read,Book Id\nA,B,currently-reading,,1'
  const { library } = await (await previewCsv(csv, 'goodreads')).apply([2])
  const book = library.unfinished![0]
  const target = `read:${book.attempts[0].id}` as const
  await saveNote(book.id, null, { text: 'Summer', eventDate: null, target })
  const local = (await (await previewImportUndo(await batch('Goodreads'))).apply()).unfinished![0]
  expect(local.listSource).toBeUndefined()
  expect(local.attempts).toEqual([])
  const again = await (await previewCsv(csv, 'goodreads')).apply([2], { 2: 0 })
  expect(again.library.unfinished).toHaveLength(1)
  const finished = await trackReading(again.library.unfinished![0], { type: 'finish', percent: 100 })
  expect(attachments(finished.books[0]).get(target)).toContain('Journal only')
  expect(finished.books[0].journal).toEqual(local.journal)
})

test('a work note keeps no unused editions, scores or completions and can be edited after undo', async () => {
  const { books: [book] } = await importRows('Diary', first)
  const note = { text: 'Winter', eventDate: null, target: 'work' } as const
  const saved = await saveNote(book.id, null, note)
  const plan = await previewImportUndo(await batch('Diary'))
  expect(plan.items[0].details.join(' ')).toContain('Keep the title and author locally for your journal')
  await plan.apply()
  const changed = await saveNote(book.id, saved.books[0].journal![0], { ...note, text: 'Summer' })
  expect(changed.books).toEqual([])
  const local = changed.unfinished![0]
  expect([...attachments(local).keys()]).toEqual(['work'])
  expect(local.journal![0].text).toBe('Summer')
  const reading = await trackReading(local, { type: 'start' })
  const finished = await trackReading(reading.unfinished![0], { type: 'finish', percent: 100 })
  expect(historyOf(finished.books[0]).reads).toHaveLength(1)
  expect(overallRating(historyOf(finished.books[0]))).toBeNull()
  expect(finished.books[0].journal).toEqual(local.journal)
})

test('re-importing two formats can link both rows to one read on the retained journal', async () => {
  const rows = first + '\n' + audio.replace('2001-02-04', '2001-02-03')
  const { books: [book] } = await importRows('Diary', rows, { 3: 2 })
  expect(historyOf(book).reads).toHaveLength(1)
  const saved = await saveNote(book.id, null, { text: 'On the train', eventDate: null, target: 'work' })
  const local = await (await previewImportUndo(await batch('Diary'))).apply()
  const preview = await previewCsv('Title,Author,Finished,Format,Edition,Rating,ID\n' + rows, {
    source: 'Diary', title: 0, author: 1, finished: 2, format: 3, edition: 4, rating: 5, recordId: 6,
  })
  const journal = preview.rows[0].choices!.findIndex(option => option.workId === book.id)
  const link = preview.rows[1].choices!.findIndex(option => option.label === 'Link to row 2')
  await expect(preview.apply([3], { 3: link })).rejects.toThrow(/Select row 2/)
  expect(await openLibrary()).toEqual(local)
  const { library } = await preview.apply([2, 3], { 2: journal, 3: link })
  expect(library.unfinished).toBeUndefined()
  expect(library.books).toHaveLength(1)
  expect(library.books[0].id).toBe(book.id)
  expect(library.books[0].journal).toEqual(saved.books[0].journal)
  const { reads } = historyOf(library.books[0])
  expect(reads).toHaveLength(1)
  expect(reads[0].editionIds).toHaveLength(2)
  expect(evidence(reads[0]).map(record => record.recordId)).toEqual(['a', 'c'])
})

test('undo cannot discard a reader’s page contribution on an imported read', async () => {
  const { books: [book] } = await importRows('Log', first)
  const read = historyOf(book).reads[0]
  const pages = { amount: 115, estimated: true }
  await saveRead(book.id, read, { ...read, pages }, [])
  const plan = await previewImportUndo(await batch('Log'))
  expect(plan.items[0].conflict).toMatch(/edits/)
  await expect(plan.apply()).rejects.toThrow(/No changes/)
  expect(historyOf((await openLibrary()).books[0]).reads[0].pages).toEqual(pages)
})

test('undo keeps a genre added after import until the reader clears it', async () => {
  const library = await importRows('Log', first)
  const book = library.books[0].id
  const id = await batch('Log')
  const tagged = await changeDisplay(library, book, { type: 'genre', name: 'Fantasy' })
  expect((await previewImportUndo(id)).items[0].conflict).toMatch(/genre/)
  expect(await openLibrary()).toEqual(tagged)
  await changeDisplay(tagged, book, { type: 'genre', name: '' })
  expect((await (await previewImportUndo(id)).apply()).books).toHaveLength(0)
})
