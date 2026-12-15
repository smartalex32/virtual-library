import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  addCompletedBook, addWorkToCollection, changeDisplay, changeJournalEntry, createManualCollection,
  createSmartCollection, deleteCollection, importStatus, openLibrary, placeBook, planBook, previewCsv,
  previewImportUndo, removeWorkFromCollection, restoreWorkToSmartCollection, saveNote, saveOverallRating,
  saveRead, setBookPreference, updateCollection, type CompletedBook, type GuestLibrary, type ReaderCollection,
} from './catalog'
import {
  collectFilterOptions, collectionMembers, collectionsForWork, describeCriteria,
  matchesCriteria, normalizeCollections, normalizeCriteria, validateCollections,
} from './collections'
import { displayCounts } from './display'
import { inspectionVolumes, relatedVolumes } from './inspection'
import { shelves } from './nook'

const input = { title: 'A Wizard of Earthsea', author: 'Ursula K. Le Guin', completed: true }

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory())
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

test('normalizeCriteria and validateCollections enforce rule and uniqueness invariants', () => {
  expect(() => normalizeCriteria({})).toThrow(/at least one rule/)
  expect(() => normalizeCriteria({ tag: 'cozy, winter' })).toThrow(/without commas/)
  expect(() => normalizeCriteria({ minRating: 4.1 })).toThrow(/quarter stars/)
  expect(() => normalizeCriteria({ format: 'Scroll' as never })).toThrow(/valid format/)
  expect(() => normalizeCriteria({ status: 'paused' as never })).toThrow(/reading status/)

  expect(normalizeCriteria({
    genre: '  Fantasy ',
    author: ' ',
    minRating: 4.25,
    favorite: true,
    tag: ' cozy ',
  })).toEqual({
    genre: 'Fantasy',
    minRating: 4.25,
    favorite: true,
    tag: 'cozy',
  })

  const valid = new Set(['book-1', 'book-2'])
  validateCollections([
    { id: 'c1', kind: 'manual', name: 'Winter Reads', workIds: ['book-1'] },
    { id: 'c2', kind: 'smart', name: 'Top Fantasy', criteria: { genre: 'Fantasy', minRating: 4 }, excludedWorkIds: ['book-2'] },
  ], valid)

  const invalidCases: ReaderCollection[][] = [
    [],
    [{ id: 'c1', kind: 'manual', name: '  Winter', workIds: [] }],
    [
      { id: 'c1', kind: 'manual', name: 'Reads', workIds: [] },
      { id: 'c2', kind: 'smart', name: 'ＲＥＡＤＳ', criteria: { favorite: true } },
    ],
    [{ id: 'c1', kind: 'manual', name: 'Bad', workIds: ['missing'] }],
    [{ id: 'c1', kind: 'manual', name: 'Bad', workIds: [], criteria: { favorite: true } } as unknown as ReaderCollection],
    [{ id: 'c1', kind: 'smart', name: 'Bad', criteria: {} }],
    [{ id: 'c1', kind: 'smart', name: 'Bad', criteria: { genre: 'Fantasy' }, excludedWorkIds: [] }],
    [{ id: 'c1', kind: 'smart', name: 'Bad', criteria: { favorite: false as unknown as true } }],
  ]
  for (const invalid of invalidCases) {
    expect(() => validateCollections(invalid, valid)).toThrow()
  }

  expect(normalizeCollections([
    { id: 'c1', kind: 'manual', name: 'List', workIds: ['book-1', 'book-1', 'gone'] },
    { id: 'c2', kind: 'smart', name: 'Filter', criteria: { favorite: true }, excludedWorkIds: ['gone'] },
  ], valid)).toEqual([
    { id: 'c1', kind: 'manual', name: 'List', workIds: ['book-1'] },
    { id: 'c2', kind: 'smart', name: 'Filter', criteria: { favorite: true } },
  ])
  expect(normalizeCollections([], valid)).toBeUndefined()
})

test('matchesCriteria evaluates completed and unfinished works across all rule types', () => {
  const completed: CompletedBook = {
    id: 'w1',
    title: 'The Tombs of Atuan',
    author: 'Ursula K. Le Guin',
    completed: true,
    genre: 'Fantasy',
    series: 'Earthsea',
    favorite: true,
    completionDate: null,
    edition: null,
    isbn: null,
    cover: null,
    readingHistory: {
      editions: [{ id: 'e1', format: 'Print', name: 'Hardcover' }],
      reads: [{ id: 'r1', editionIds: ['e1'], started: null, finished: '2024-01-02', rating: 4.5, audioMinutes: { amount: 120, estimated: false } }],
    },
    journal: [
      { id: 'j1', createdAt: '2024-01-02T00:00:00.000Z', modifiedAt: '2024-01-02T00:00:00.000Z', target: 'work', text: 'Atmospheric', eventDate: null, tags: ['Winter Read'] },
      { id: 'j2', createdAt: '2024-01-02T00:00:00.000Z', modifiedAt: '2024-01-02T00:00:00.000Z', target: 'work', text: 'Old', eventDate: null, tags: ['Removed Tag'], deletedAt: '2024-01-03T00:00:00.000Z' },
    ],
  }
  const unfinished = {
    id: 'w2',
    title: 'Tehanu',
    author: 'Ursula K. Le Guin',
    completed: false as const,
    attempts: [{ id: 'a1', state: 'planned' as const, percent: 0 }],
    completionDate: null,
    edition: null,
    isbn: null,
    cover: null,
  }

  expect(matchesCriteria(completed, {
    genre: 'ＦＡＮＴＡＳＹ',
    author: 'ursula k.   le guin',
    series: 'earthsea',
    format: 'Audiobook',
    minRating: 4.5,
    favorite: true,
    tag: 'winter read',
    status: 'completed',
  })).toBe(true)
  expect(matchesCriteria(completed, { tag: 'Removed Tag' })).toBe(false)
  expect(matchesCriteria(completed, { minRating: 4.75 })).toBe(false)
  expect(matchesCriteria(unfinished, { status: 'unfinished', author: 'Ursula K. Le Guin' })).toBe(true)
  expect(matchesCriteria(unfinished, { genre: 'Fantasy' })).toBe(false)
  expect(describeCriteria({ genre: 'Fantasy', minRating: 4, favorite: true, status: 'completed' }))
    .toBe('Genre: Fantasy · Rating ≥ 4 / 5 · Favorites · Completed only')
})

test('overlapping manual and saved-filter collections share one physical copy and stay isolated on updates and removals', async () => {
  const first = await addCompletedBook(input)
  const second = await addCompletedBook({ ...input, title: 'The Tombs of Atuan' })
  await planBook({ title: 'Tehanu', author: 'Ursula K. Le Guin' })

  await placeBook(first.id, shelves[0][0])
  let lib = await changeDisplay(await openLibrary(), first.id, { type: 'genre', name: 'Fantasy' })
  lib = await changeDisplay(lib, second.id, { type: 'genre', name: 'Fantasy' })
  lib = await saveOverallRating(lib.books.find(b => b.id === first.id)!, 4.5)
  lib = await saveOverallRating(lib.books.find(b => b.id === second.id)!, 4.25)
  lib = await saveRead(first.id, lib.books.find(b => b.id === first.id)!.readingHistory?.reads[0] ?? {
    id: first.id, editionIds: [], started: null, finished: '2024-02-01',
  }, { started: null, finished: '2024-02-01', editionIds: [] }, [])
  lib = await setBookPreference(first.id, 'favorite', true)
  lib = await saveNote(first.id, null, { target: 'work', text: 'Revisit in January', eventDate: null })
  const entry = lib.books.find(b => b.id === first.id)!.journal![0]
  lib = await changeJournalEntry(first.id, entry, { tags: ['cozy'] })

  lib = await createManualCollection('Winter Reads', [first.id])
  lib = await createSmartCollection('Top Fantasy', { genre: 'Fantasy', minRating: 4 })

  const manual = lib.collections!.find(c => c.kind === 'manual')!
  const smart = lib.collections!.find(c => c.kind === 'smart')!

  expect(collectionsForWork(lib, first.id).map(c => c.name)).toEqual(['Winter Reads', 'Top Fantasy'])
  expect(lib.placements).toHaveLength(1)
  expect(displayCounts(lib)).toEqual({ intended: 2, placed: 1, waiting: 1, archived: 0, completions: 2 })
  expect(collectionMembers(smart, lib).map(b => b.title)).toEqual(['The Tombs of Atuan', 'A Wizard of Earthsea'])
  expect(collectFilterOptions(lib)).toEqual({
    authors: ['Ursula K. Le Guin'],
    genres: ['Fantasy'],
    series: [],
    tags: ['cozy'],
  })

  // Inspection relates volumes sharing a collection without duplicating the current book.
  const index = inspectionVolumes(lib)
  const related = relatedVolumes(lib, index, index.get(first.id)!)
  expect(related.find(g => g.label === 'Collection · Top Fantasy')?.options.map(o => o.label))
    .toEqual(['The Tombs of Atuan'])

  // Changing eligibility updates only the saved filter; manual list, reading history, and physical copy stay intact.
  lib = await saveOverallRating(lib.books.find(b => b.id === first.id)!, 3)
  expect(collectionsForWork(lib, first.id).map(c => c.name)).toEqual(['Winter Reads'])
  expect(lib.placements).toHaveLength(1)

  // Restoring eligibility brings it back into the saved filter automatically.
  lib = await saveOverallRating(lib.books.find(b => b.id === first.id)!, 4.5)
  expect(collectionsForWork(lib, first.id).map(c => c.name)).toEqual(['Winter Reads', 'Top Fantasy'])

  // Removing from manual collection keeps saved filter, reading history, and physical copy intact.
  lib = await removeWorkFromCollection(manual.id, first.id)
  expect(collectionsForWork(lib, first.id).map(c => c.name)).toEqual(['Top Fantasy'])
  expect(lib.books.find(b => b.id === first.id)!.readingHistory?.overallOverride).toBe(4.5)
  expect(lib.placements).toHaveLength(1)

  // Re-adding to manual, then removing from saved filter excludes only from that filter without mutating metadata or placement.
  lib = await addWorkToCollection(manual.id, first.id)
  lib = await removeWorkFromCollection(smart.id, first.id)
  expect(collectionsForWork(lib, first.id).map(c => c.name)).toEqual(['Winter Reads'])
  expect(lib.books.find(b => b.id === first.id)!.genre).toBe('Fantasy')
  expect(lib.books.find(b => b.id === first.id)!.readingHistory?.overallOverride).toBe(4.5)
  expect(lib.placements).toHaveLength(1)

  // Restoring smart membership and deleting one collection keeps the other intact.
  lib = await restoreWorkToSmartCollection(smart.id, first.id)
  expect(collectionsForWork(lib, first.id).map(c => c.name)).toEqual(['Winter Reads', 'Top Fantasy'])
  lib = await updateCollection(manual.id, { name: 'Cozy Winter Reads' })
  lib = await deleteCollection(smart.id)
  expect(collectionsForWork(lib, first.id).map(c => c.name)).toEqual(['Cozy Winter Reads'])
  expect(lib.placements).toHaveLength(1)

  // Validation guards on write operations.
  await expect(createManualCollection('cozy winter reads')).rejects.toThrow(/distinct name/)
  await expect(createSmartCollection('Empty', {})).rejects.toThrow(/at least one rule/)
  lib = await createSmartCollection('Favorites', { favorite: true })
  const fav = lib.collections!.find(c => c.name === 'Favorites')!
  await expect(addWorkToCollection(fav.id, second.id)).rejects.toThrow(/automatically/)

  // Reloading from IndexedDB preserves collections cleanly.
  expect(await openLibrary()).toEqual(lib)
})

test('undoing an import prunes deleted works from manual lists and smart exclusions', async () => {
  const manualBook = await addCompletedBook({ title: 'Kept Book', author: 'Author', completed: true })
  const file = await previewCsv('Title,Author,Finished,Format,Edition,Rating,ID\nImported,Writer,2024-01-01,Print,Paperback,5,x', {
    source: 'Log', title: 0, author: 1, finished: 2, format: 3, edition: 4, rating: 5, recordId: 6,
  })
  const { library } = await file.apply(file.rows.map(r => r.selectionId))
  const imported = library.books.find(b => b.title === 'Imported')!

  let lib: GuestLibrary = await createManualCollection('Imported Mix', [manualBook.id, imported.id])
  lib = await createSmartCollection('Five Stars', { minRating: 5 })
  const smart = lib.collections!.find(c => c.kind === 'smart')!
  lib = await removeWorkFromCollection(smart.id, imported.id)

  const batchId = (await importStatus()).receipts[0].batchId
  const plan = await previewImportUndo(batchId)
  const after = await plan.apply()
  expect(after.collections).toEqual([
    { id: expect.any(String), kind: 'manual', name: 'Imported Mix', workIds: [manualBook.id] },
    { id: smart.id, kind: 'smart', name: 'Five Stars', criteria: { minRating: 5 } },
  ])
})
