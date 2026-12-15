import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  addCompletedBook, applyAutomaticPlacements, assignCollectionDestination, changeDisplay,
  createManualCollection, createSmartCollection, deleteCollection, openLibrary, placeBook,
  planBook, previewCsv, reserveGap, resolveDestinationReview, saveRead, setBookLocked,
  setBookcasePlacementRule, setShelfLocked, setShelfPlacementRule, ShelfHistory, trackReading,
} from './catalog'
import { listDestinationReviews, previewArrivals, resolveWorkDestination } from './destinations'
import { isShelved, shelfRow, shelves } from './nook'
import { previewOrganization } from './organize'

beforeEach(() => { vi.stubGlobal('indexedDB', new IDBFactory()) })
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function seedCompleted(
  title: string,
  author: string,
  opts?: { genre?: string; series?: string; rating?: number; shelfPos?: { shelf: number; offset: number } },
) {
  let book = await addCompletedBook({ title, author, completed: true })
  let lib = await openLibrary()
  if (opts?.genre) lib = await changeDisplay(lib, book.id, { type: 'genre', name: opts.genre })
  if (opts?.series) lib = await changeDisplay(lib, book.id, { type: 'series', name: opts.series })
  if (opts?.rating !== undefined) {
    lib = await saveRead(book.id, null, { started: null, finished: null, editionIds: [], rating: opts.rating }, [])
  }
  if (opts?.shelfPos) lib = await placeBook(book.id, opts.shelfPos)
  book = lib.books.find(b => b.id === book.id)!
  return { book, library: lib }
}

test('default mode is assisted with undefined placementRules when unchanged', async () => {
  const { book, library } = await seedCompleted('Piranesi', 'Susanna Clarke')
  expect(library.placementRules).toBeUndefined()
  expect(resolveWorkDestination(library, book.id)).toMatchObject({
    status: 'default',
    target: { scope: 'bookcase' },
    effectiveMode: 'assisted',
  })

  const afterReset = await setBookcasePlacementRule({ mode: 'assisted', order: 'genre', density: 'balanced' })
  expect(afterReset.placementRules).toBeUndefined()
})

test('competing collection destinations trigger review at equal priority and resolve by priority or explicit review without duplicating copies', async () => {
  const { book: earthsea } = await seedCompleted('A Wizard of Earthsea', 'Ursula K. Le Guin', {
    genre: 'Fantasy',
    rating: 5,
  })
  const { book: piranesi } = await seedCompleted('Piranesi', 'Susanna Clarke', {
    genre: 'Fantasy',
    rating: 4.5,
  })
  const { book: leftHand } = await seedCompleted('The Left Hand of Darkness', 'Ursula K. Le Guin', {
    genre: 'Science Fiction',
    rating: 5,
  })

  let library = await createManualCollection('Winter Picks', [earthsea.id, piranesi.id])
  library = await createSmartCollection('Top Fantasy', { genre: 'Fantasy', minRating: 4 })
  const winter = library.collections!.find(c => c.name === 'Winter Picks')!
  const fantasy = library.collections!.find(c => c.name === 'Top Fantasy')!

  await assignCollectionDestination(winter.id, { scope: 'shelf', shelf: 1 }, 1)
  library = await assignCollectionDestination(fantasy.id, { scope: 'shelf', shelf: 2 }, 1)

  // Both Earthsea and Piranesi overlap across Winter Picks (Shelf 1) and Top Fantasy (Shelf 2) at equal priority.
  expect(resolveWorkDestination(library, earthsea.id).status).toBe('review-required')
  expect(resolveWorkDestination(library, piranesi.id).status).toBe('review-required')
  const reviews = listDestinationReviews(library)
  expect(reviews.conflicts.map(c => c.work.id).sort()).toEqual([earthsea.id, piranesi.id].sort())

  // Assisted arrivals preview holds conflicted works for review and never creates extra physical copies.
  const tiedPlan = previewArrivals(library)
  expect(tiedPlan.reviewRequiredCount).toBe(2)
  expect(tiedPlan.items.filter(item => item.bookId === earthsea.id)).toHaveLength(1)
  expect(tiedPlan.items.find(item => item.bookId === earthsea.id)?.action).toBe('review-required')

  // Explicit per-work review settles Earthsea onto Shelf 2 while Piranesi remains awaiting review.
  library = await resolveDestinationReview(earthsea.id, fantasy.id)
  expect(resolveWorkDestination(library, earthsea.id)).toMatchObject({
    status: 'resolved-by-review',
    target: { scope: 'shelf', shelf: 2 },
  })
  expect(resolveWorkDestination(library, piranesi.id).status).toBe('review-required')

  // Adding a third equal-priority competing collection re-triggers review for Earthsea.
  library = await createSmartCollection('High Rated', { minRating: 4.5 })
  const highRated = library.collections!.find(c => c.name === 'High Rated')!
  library = await assignCollectionDestination(highRated.id, { scope: 'shelf', shelf: 3 }, 1)
  expect(resolveWorkDestination(library, earthsea.id).status).toBe('review-required')

  // Equal priorities pointing to the same shelf do NOT conflict.
  library = await assignCollectionDestination(winter.id, { scope: 'shelf', shelf: 2 }, 1)
  library = await assignCollectionDestination(highRated.id, { scope: 'shelf', shelf: 2 }, 1)
  expect(resolveWorkDestination(library, earthsea.id)).toMatchObject({
    status: 'resolved-by-priority',
    target: { scope: 'shelf', shelf: 2 },
  })

  // Reader priority settles all competing destinations deterministically without extra copies.
  library = await assignCollectionDestination(winter.id, { scope: 'shelf', shelf: 1 }, 2)
  library = await assignCollectionDestination(fantasy.id, { scope: 'shelf', shelf: 2 }, 2)
  library = await assignCollectionDestination(highRated.id, { scope: 'shelf', shelf: 3 }, 1)
  expect(resolveWorkDestination(library, leftHand.id)).toMatchObject({
    status: 'assigned',
    target: { scope: 'shelf', shelf: 3 },
  })
  expect(resolveWorkDestination(library, piranesi.id)).toMatchObject({
    status: 'resolved-by-priority',
    target: { scope: 'shelf', shelf: 3 },
  })

  // Deleting a collection cleans up its destination assignment and decisions.
  library = await deleteCollection(highRated.id)
  expect(library.placementRules?.assignments?.some(a => a.collectionId === highRated.id)).toBe(false)
})

test('manual leaves arrivals waiting, assisted previews with undo/redo, and automatic only places in allowed unlocked areas', async () => {
  // Existing book on Shelf 1 (locked) and reserved gap on Shelf 2.
  const { book: fixedBook } = await seedCompleted('Dune', 'Frank Herbert', {
    genre: 'Science Fiction',
    shelfPos: shelves[0][0],
  })
  await setBookLocked(fixedBook.id, true)
  await reserveGap({ shelf: 2, offset: 0, width: 30, label: 'Bookmark space' })
  await setShelfLocked(3, true)

  // Manual mode leaves new arrivals waiting across manual add, reading completion, and CSV import.
  await setBookcasePlacementRule({ mode: 'manual' })
  const manualBook = await addCompletedBook({ title: 'Manual Book', author: 'Author A', completed: true })
  const planned = await planBook({ title: 'Finished Later', author: 'Author B' })
  const startedPlanned = (await trackReading(planned, { type: 'start' })).unfinished!.find(b => b.id === planned.id)!
  await trackReading(startedPlanned, { type: 'finish', percent: 100 })
  const csv = await previewCsv('Title,Author,When\nImported Manual,Author C,2026-01-01', { title: 0, author: 1, finished: 2 })
  const { library: afterManual } = await csv.apply(csv.rows.map(r => r.selectionId))
  expect(afterManual.placements).toHaveLength(1) // Only Dune
  expect(previewArrivals(afterManual).manualWaitingCount).toBe(3)

  // Assisted mode previews by default and places atomically with full undo/redo.
  let library = await setBookcasePlacementRule({ mode: 'assisted' })
  const assistedPreview = previewArrivals(library)
  expect(assistedPreview.readyCount).toBe(3)
  expect(assistedPreview.items.every(item => item.action === 'assisted')).toBe(true)
  // Shelf 3 is locked, Shelf 2 has 0..30 reserved, Shelf 1 starts after locked Dune at 0..30.
  expect(assistedPreview.items.some(item => item.suggested?.shelf === 3)).toBe(false)

  const history = new ShelfHistory()
  const placedAssisted = await history.confirmArrivals(library, [manualBook.id])
  expect(placedAssisted.placements).toHaveLength(2)
  const undone = await history.undo()
  expect(undone.placements).toHaveLength(1)
  const redone = await history.redo()
  expect(redone.placements).toHaveLength(2)

  // Switch bookcase to Automatic, override Shelf 1 to Manual, keep Shelf 3 locked & Shelf 2 reserved gap at 0..30.
  await setShelfPlacementRule(1, { mode: 'manual' })
  library = await setBookcasePlacementRule({ mode: 'automatic' })

  // A newly finished book auto-places ONLY on Shelf 2 starting at 30 mm (respecting reserved gap 0..30 on Shelf 2,
  // Manual override on Shelf 1, lock on Shelf 3, and leaving previously waiting books undisturbed).
  const autoBook = await addCompletedBook({ title: 'Automatic Arrival', author: 'Author D', completed: true })
  const autoCsv = await previewCsv('Title,Author,When\nImported Auto,Author D,2026-01-02', { title: 0, author: 1, finished: 2 })
  const { library: afterAutoCsv } = await autoCsv.apply(autoCsv.rows.map(r => r.selectionId))
  let current = await openLibrary()
  const autoCopy = current.placements.find(p => p.bookId === autoBook.id)
  const autoCsvBook = afterAutoCsv.books.find(b => b.title === 'Imported Auto')!
  const autoCsvCopy = current.placements.find(p => p.bookId === autoCsvBook.id)
  expect(autoCopy).toMatchObject({ shelf: 2, offset: 30, orientation: 'upright' })
  expect(autoCsvCopy).toMatchObject({ shelf: 2, offset: 60, orientation: 'upright' })
  expect(current.placements.some(p => p.bookId === planned.id)).toBe(false)

  // Explicitly unshelving a book never auto-reshelves it, even in Automatic mode.
  current = await changeDisplay(current, autoBook.id, { type: 'unshelve', bookId: autoBook.id })
  expect(current.placements.some(p => p.bookId === autoBook.id)).toBe(false)

  // Unfinished books never auto-place.
  const stillReading = await planBook({ title: 'Still Reading', author: 'Author E' })
  current = await openLibrary()
  expect(current.placements.some(p => p.bookId === stillReading.id)).toBe(false)

  // Competing equal-priority arrivals hold for review instead of auto-placing.
  current = await createManualCollection('Manual Group', [stillReading.id])
  current = await createSmartCollection('Author F Picks', { author: 'Author F' })
  const mCol = current.collections!.find(c => c.name === 'Manual Group')!
  const sCol = current.collections!.find(c => c.name === 'Author F Picks')!
  await assignCollectionDestination(mCol.id, { scope: 'shelf', shelf: 2 }, 1)
  await assignCollectionDestination(sCol.id, { scope: 'shelf', shelf: 1 }, 1)
  const fBook = await addCompletedBook({ title: 'Conflicted Arrival', author: 'Author F', completed: true })
  await addCompletedBook({ title: 'Non-conflicted', author: 'Author F', completed: true })
  // Add fBook to manual collection too -> now fBook has competing rules if newly arriving, let's test via trackReading!
  const fPlanned = await planBook({ title: 'Conflicted Future', author: 'Author F' })
  current = await openLibrary()
  const m2 = await createManualCollection('Tie Manual', [fPlanned.id])
  const tieCol = m2.collections!.find(c => c.name === 'Tie Manual')!
  await assignCollectionDestination(tieCol.id, { scope: 'shelf', shelf: 2 }, 1)
  const startedF = (await trackReading(fPlanned, { type: 'start' })).unfinished!.find(b => b.id === fPlanned.id)!
  current = await trackReading(startedF, { type: 'finish', percent: 100 })
  expect(current.placements.some(p => p.bookId === fPlanned.id)).toBe(false)
  expect(resolveWorkDestination(current, fPlanned.id).status).toBe('review-required')
  expect(fBook).toBeDefined()

  // applyAutomaticPlacements respects shelf-specific Automatic override even when bookcase is Manual.
  await setBookcasePlacementRule({ mode: 'manual' })
  await setShelfPlacementRule(2, { mode: 'automatic' })
  await assignCollectionDestination(tieCol.id, { scope: 'shelf', shelf: 2 }, 1)
  await assignCollectionDestination(sCol.id, { scope: 'shelf', shelf: 2 }, 2)
  const afterApply = await applyAutomaticPlacements([fPlanned.id])
  expect(afterApply.placements.some(p => p.bookId === fPlanned.id && isShelved(p) && p.shelf === 2)).toBe(true)

  // Restoring an archived book or adding an extra edition honors Automatic mode and workId collection assignment.
  let withEditions = await saveRead(
    fPlanned.id,
    null,
    { started: null, finished: null, editionIds: ['ed1', 'ed2'] },
    [
      { id: 'ed1', format: 'Print', name: 'First' },
      { id: 'ed2', format: 'Audiobook', name: 'Collector' },
    ],
  )
  withEditions = await changeDisplay(withEditions, fPlanned.id, { type: 'add', editionId: 'ed2' })
  expect(withEditions.placements.some(p => p.bookId.startsWith(`${fPlanned.id}:`) && isShelved(p) && p.shelf === 2)).toBe(true)
  withEditions = await changeDisplay(withEditions, fPlanned.id, { type: 'archive' })
  expect(withEditions.placements.some(p => p.bookId.startsWith(fPlanned.id))).toBe(false)
  const restored = await changeDisplay(withEditions, fPlanned.id, { type: 'restore' })
  expect(restored.placements.some(p => p.bookId === fPlanned.id && isShelved(p) && p.shelf === 2)).toBe(true)
})

test('previewOrganization routes collection-assigned shelves and flags unresolved conflicts', async () => {
  const { book: a } = await seedCompleted('Sci-Fi Pick', 'Author A', { genre: 'Science Fiction', shelfPos: shelves[0][0] })
  const { book: b } = await seedCompleted('Tied Book', 'Author B', { genre: 'Fantasy', shelfPos: shelves[0][1] })

  let library = await createManualCollection('Shelf 3 Picks', [a.id, b.id])
  library = await createSmartCollection('Shelf 2 Fantasy', { genre: 'Fantasy' })
  const colA = library.collections!.find(c => c.name === 'Shelf 3 Picks')!
  const colB = library.collections!.find(c => c.name === 'Shelf 2 Fantasy')!
  await assignCollectionDestination(colA.id, { scope: 'shelf', shelf: 3 }, 1)
  library = await assignCollectionDestination(colB.id, { scope: 'shelf', shelf: 2 }, 1)

  const preview = previewOrganization(library)
  expect(shelfRow(preview.placements, 3).map(p => p.bookId)).toContain(a.id)
  expect(preview.unresolvedConflicts?.map(c => c.bookId)).toEqual([b.id])
})
