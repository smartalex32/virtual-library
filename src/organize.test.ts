import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  addCompletedBook, changeDisplay, openLibrary, placeBook, reserveGap, saveRead,
  saveShelfGroup, setBookLocked, setShelfLocked, ShelfHistory, type CompletedBook,
} from './catalog'
import { isShelved, shelfRow, shelves } from './nook'
import {
  compareOrganizationPresets, defaultOrganizationOptions, normalizeLayoutSnapshots,
  previewOrganization,
} from './organize'

beforeEach(() => { vi.stubGlobal('indexedDB', new IDBFactory()) })
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function seedBook(
  title: string,
  author: string,
  opts?: { genre?: string; series?: string; rating?: number; finished?: string; shelfPos?: { shelf: number; offset: number } },
) {
  let book = await addCompletedBook({ title, author, completed: true })
  let lib = await openLibrary()
  if (opts?.genre) {
    lib = await changeDisplay(lib, book.id, { type: 'genre', name: opts.genre })
  }
  if (opts?.series) {
    lib = await changeDisplay(lib, book.id, { type: 'series', name: opts.series })
  }
  if (opts?.rating !== undefined || opts?.finished !== undefined) {
    lib = await saveRead(
      book.id,
      null,
      {
        started: null,
        finished: opts?.finished ?? null,
        editionIds: [],
        ...(opts?.rating !== undefined ? { rating: opts.rating } : {}),
      },
      [],
    )
  }
  if (opts?.shelfPos) {
    lib = await placeBook(book.id, opts.shelfPos)
  }
  book = lib.books.find(b => b.id === book.id)!
  return { book, library: lib }
}

test('default organization uses Balanced density and Genre, author & series order while skipping unknown genres without dropping titles', async () => {
  expect(defaultOrganizationOptions).toEqual({
    order: 'genre',
    density: 'balanced',
    includeUnshelved: true,
  })

  await seedBook('Dune', 'Frank Herbert', { genre: 'Science Fiction', shelfPos: shelves[2][0] })
  await seedBook('Unclassified Work', 'Anonymous Author', { shelfPos: shelves[1][0] })
  await seedBook('A Wizard of Earthsea', 'Ursula K. Le Guin', { genre: 'Fantasy', series: 'Earthsea', shelfPos: shelves[0][5] })
  const { library } = await seedBook('The Tombs of Atuan', 'Ursula K. Le Guin', { genre: 'Fantasy', series: 'Earthsea' })

  const preview = previewOrganization(library)
  expect(preview.order).toBe('genre')
  expect(preview.density.id).toBe('balanced')
  expect(preview.counts.intended).toBe(4)
  expect(preview.counts.placed).toBe(4)
  expect(preview.counts.overflow).toBe(0)
  expect(preview.counts.skippedUnknownGenre).toBe(1)

  const titlesInOrder = shelfRow(preview.placements, 1).map(p => library.books.find(b => b.id === p.bookId)!.title)
  expect(titlesInOrder).toEqual([
    'A Wizard of Earthsea',
    'The Tombs of Atuan',
    'Dune',
    'Unclassified Work',
  ])

  // Even when every title lacks a genre, genre order skips unknown data and keeps all titles.
  const allUnknown = {
    ...library,
    books: library.books.map(({ genre: _, ...rest }) => rest),
  }
  const unknownPreview = previewOrganization(allUnknown)
  expect(unknownPreview.counts.skippedUnknownGenre).toBe(4)
  expect(unknownPreview.counts.placed).toBe(4)
  expect(unknownPreview.counts.overflow).toBe(0)
})

test('compareOrganizationPresets evaluates all density budgets (Exhibition to Maximum) and all orders', async () => {
  let library = await openLibrary()
  for (let i = 1; i <= 29; i++) {
    const title = `Book ${String(i).padStart(2, '0')}`
    const seeded = await seedBook(title, i <= 15 ? 'Author A' : 'Author B', {
      genre: i % 2 === 0 ? 'History' : 'Fiction',
      rating: i === 29 ? 5 : 3,
      finished: `2025-01-${String((i % 28) + 1).padStart(2, '0')}`,
    })
    library = seeded.library
  }

  const comparison = compareOrganizationPresets(library, { order: 'title', density: 'balanced' })
  const byDensity = new Map(comparison.densities.map(entry => [entry.density.id, entry]))

  // 300 mm shelves -> Exhibition 55% = 165 mm (5/shelf = 15), Spacious 70% = 210 mm (7/shelf = 21),
  // Balanced 85% = 255 mm (8/shelf = 24), Dense 95% = 285 mm (9/shelf = 27), Maximum 100% = 300 mm (30 max -> 29 fit).
  expect(byDensity.get('exhibition')).toMatchObject({ placed: 15, overflow: 14, remainingPhysicalMm: 450 })
  expect(byDensity.get('spacious')).toMatchObject({ placed: 21, overflow: 8, remainingPhysicalMm: 270 })
  expect(byDensity.get('balanced')).toMatchObject({ placed: 24, overflow: 5, remainingPhysicalMm: 180 })
  expect(byDensity.get('dense')).toMatchObject({ placed: 27, overflow: 2, remainingPhysicalMm: 90 })
  expect(byDensity.get('maximum')).toMatchObject({ placed: 29, overflow: 0, remainingPhysicalMm: 30 })

  const ratingPreview = previewOrganization(library, { order: 'rating', density: 'maximum' })
  const topTitle = library.books.find(b => b.id === shelfRow(ratingPreview.placements, 1)[0].bookId)!.title
  expect(topTitle).toBe('Book 29')

  const byDatePreview = previewOrganization(library, { order: 'completed', density: 'maximum' })
  const latestTitle = library.books.find(b => b.id === shelfRow(byDatePreview.placements, 1)[0].bookId)!.title
  expect(latestTitle).toBe('Book 27')
})

test('protected shelves, locked books, locked stack bases, reserved gaps, and reading desk stay fixed', async () => {
  const { book: lockedShelfBook } = await seedBook('Locked Shelf Book', 'Zed Author', { genre: 'Mystery', shelfPos: shelves[0][4] })
  const { book: lockedBook } = await seedBook('Locked Book', 'Zed Author', { genre: 'Mystery', shelfPos: shelves[1][3] })
  const { book: stackBase } = await seedBook('Stack Base', 'Zed Author', { genre: 'Mystery' })
  const { book: stackLockedTop } = await seedBook('Stack Locked Top', 'Zed Author', { genre: 'Mystery' })
  const { book: deskBook } = await seedBook('Desk Book', 'Zed Author', { genre: 'Mystery', shelfPos: shelves[2][0] })
  const { book: movableA } = await seedBook('Alpha', 'Ada Author', { genre: 'Biography', shelfPos: shelves[2][9] })
  await seedBook('Beta', 'Ada Author', { genre: 'Biography' })

  const history = new ShelfHistory()
  let lib = await openLibrary()
  lib = await history.confirm(lib.placements, stackBase.id, { shelf: 3, offset: 80, orientation: 'stacked' })
  lib = await history.confirm(lib.placements, stackLockedTop.id, { shelf: 3, offset: 80, orientation: 'stacked' })
  lib = await history.toDesk(lib.placements, deskBook.id)
  lib = await setShelfLocked(1, true)
  lib = await setBookLocked(lockedBook.id, true)
  lib = await setBookLocked(stackLockedTop.id, true)
  lib = await reserveGap({ shelf: 2, offset: 0, width: 30, label: 'Future sequel' })

  const preview = previewOrganization(lib, { order: 'genre', density: 'balanced' })
  // Locked shelf 1 stays fixed.
  expect(shelfRow(preview.placements, 1).map(p => [p.bookId, p.offset])).toEqual([[lockedShelfBook.id, 120]])
  // Locked book and reserved gap on shelf 2 stay untouched; movable books start after the reserved gap at 30 mm.
  const row2 = shelfRow(preview.placements, 2)
  expect(row2.find(p => p.bookId === lockedBook.id)).toMatchObject({ offset: 90, locked: true })
  expect(row2.some(p => p.offset < 30)).toBe(false)
  expect(row2.find(p => p.bookId === movableA.id)?.offset).toBe(30)
  // Locked stack (base + top) on shelf 3 stays fixed at 80 mm.
  const row3 = shelfRow(preview.placements, 3)
  expect(row3.find(p => p.bookId === stackBase.id)).toMatchObject({ offset: 80, orientation: 'stacked' })
  expect(row3.find(p => p.bookId === stackBase.id)?.elevation).toBeUndefined()
  expect(row3.find(p => p.bookId === stackLockedTop.id)).toMatchObject({ offset: 80, orientation: 'stacked', elevation: 30, locked: true })
  // Desk placement remains untouched.
  expect(preview.placements.find(p => p.bookId === deskBook.id)).toMatchObject({ surface: 'desk', orientation: 'flat' })
  expect(preview.counts.lockedShelves).toBe(1)
  expect(preview.counts.reservedGaps).toBe(1)
  expect(preview.counts.protectedBooks).toBe(5)
})

test('series stay intact on the next shelf when possible and fall back to adjacent shelves in order when oversized', async () => {
  // Fill 4 books in genre A (120 mm), then a 3-book series (90 mm) in genre B.
  // Under Exhibition (max 165 mm = 5 books/shelf), Shelf 1 only has 1 book left after 4 books,
  // so the 3-book series skips to Shelf 2 to stay intact.
  for (let i = 1; i <= 4; i++) {
    await seedBook(`Essay ${i}`, 'Author One', { genre: 'Essays' })
  }
  for (const [title] of [['Part 1'], ['Part 2'], ['Part 3']]) {
    await seedBook(title, 'Author Two', { genre: 'Mythology', series: 'Trilogy' })
  }
  const { library } = await seedBook('Standalone', 'Author Three', { genre: 'Philosophy' })

  const preview = previewOrganization(library, { order: 'genre', density: 'exhibition' })
  expect(shelfRow(preview.placements, 1)).toHaveLength(4)
  expect(shelfRow(preview.placements, 2).slice(0, 3).map(p => library.books.find(b => b.id === p.bookId)!.title)).toEqual([
    'Part 1', 'Part 2', 'Part 3',
  ])
  expect(preview.groupedSeries).toEqual([
    expect.objectContaining({
      name: 'Trilogy',
      shelves: [2],
      keptIntactOnNextShelf: true,
      status: 'kept-together',
    }),
  ])

  // A 7-book series under Exhibition (max 5/shelf) cannot fit intact on any shelf and splits in order.
  let oversizedLib = await openLibrary()
  for (let i = 1; i <= 7; i++) {
    const seeded = await seedBook(`Chronicles Book ${i}`, 'Sage', { series: 'Chronicles' })
    oversizedLib = seeded.library
  }
  const splitPreview = previewOrganization(oversizedLib, { order: 'series', density: 'exhibition' })
  const seriesSummary = splitPreview.groupedSeries.find(s => s.name === 'Chronicles')!
  expect(seriesSummary.status).toBe('split')
  expect(seriesSummary.shelves).toEqual([1, 2])
  expect(shelfRow(splitPreview.placements, 1)).toHaveLength(5)
  expect(shelfRow(splitPreview.placements, 2).length).toBeGreaterThanOrEqual(2)
})

test('saved groups move intact together, require permission before splitting, and support atomic confirm/undo/redo + layout snapshot restore', async () => {
  const { book: g1 } = await seedBook('Zebra', 'Author Z', { genre: 'Zoology', shelfPos: shelves[2][4] })
  const { book: g2 } = await seedBook('Alpha', 'Author A', { genre: 'Art', shelfPos: shelves[2][5] })
  const { book: f1 } = await seedBook('Botany 1', 'Botanist', { genre: 'Botany', shelfPos: shelves[0][0] })
  const { book: unshelved } = await seedBook('Botany 2', 'Botanist', { genre: 'Botany' })

  let library = await openLibrary()
  library = await saveShelfGroup([g1.id, g2.id], 'Paired Favorites')
  const history = new ShelfHistory()
  // Put f1 leaning to confirm undo restores original non-upright orientations cleanly too.
  library = await history.confirm(library.placements, f1.id, { shelf: 1, offset: 0, orientation: 'leaning' })

  const preview = previewOrganization(library, { order: 'genre', density: 'balanced' })
  expect(preview.movedGroups).toEqual([
    expect.objectContaining({ name: 'Paired Favorites', status: 'intact' }),
  ])
  expect(preview.splitGroups).toEqual([])
  expect(preview.counts.newlyShelved).toBe(1)

  const organized = await history.confirmOrganization(library, preview)
  expect(organized.layoutSnapshots).toHaveLength(1)
  expect(organized.layoutSnapshots![0].name).toContain('Before organizing')
  expect(organized.placements.some(p => p.bookId === unshelved.id)).toBe(true)
  expect(shelfRow(organized.placements, 1).find(p => p.bookId === f1.id)?.orientation).toBe('upright')

  // Stale preview rejection if protection changed concurrently.
  await reserveGap({ shelf: 3, offset: 270, width: 30 })
  await expect(history.undo()).rejects.toThrow(/changed/)

  // Re-run cleanly from fresh state without concurrent interference to test undo/redo + snapshot restore.
  vi.stubGlobal('indexedDB', new IDBFactory())
  const { book: a } = await seedBook('Zeta', 'Z', { genre: 'History', shelfPos: shelves[0][2] })
  const { book: b } = await seedBook('Alpha', 'A', { genre: 'Art', shelfPos: shelves[1][4] })
  const { book: c } = await seedBook('Beta', 'B', { genre: 'Art' })
  let clean = await openLibrary()
  clean = await saveShelfGroup([a.id, b.id], 'Paired')
  const cleanHistory = new ShelfHistory()
  clean = await cleanHistory.confirm(clean.placements, a.id, { shelf: 1, offset: 60, orientation: 'angled' })

  const orgPreview = previewOrganization(clean, { order: 'genre', density: 'balanced' })
  const afterOrg = await cleanHistory.confirmOrganization(clean, orgPreview)
  expect(afterOrg.layoutSnapshots).toHaveLength(1)
  const snapId = afterOrg.layoutSnapshots![0].id

  const undone = await cleanHistory.undo()
  expect(undone.placements).toEqual(clean.placements)
  expect(undone.groups).toEqual(clean.groups)
  expect(undone.layoutSnapshots).toEqual(afterOrg.layoutSnapshots)

  const redone = await cleanHistory.redo()
  expect(redone).toEqual(afterOrg)

  // Move something manually, then restore the automatic pre-organization snapshot.
  const nudged = await cleanHistory.confirm(redone.placements, c.id, { shelf: 3, offset: 240 })
  expect(shelfRow(nudged.placements, 3).map(p => p.bookId)).toContain(c.id)

  const restored = await cleanHistory.restoreLayoutSnapshot(nudged, snapId)
  expect(restored.placements).toEqual(clean.placements)
  expect(restored.groups).toEqual(clean.groups)
  expect(await cleanHistory.undo()).toEqual(nudged)
  expect(await cleanHistory.redo()).toEqual(restored)

  // Archiving a book in the snapshot prunes it cleanly from the saved snapshot.
  const afterArchive = await cleanHistory.display(restored, a.id, { type: 'archive' })
  expect(afterArchive.layoutSnapshots![0].placements.some(p => p.bookId === a.id)).toBe(false)
  expect(afterArchive.layoutSnapshots![0].groups).toBeUndefined()
  expect(normalizeLayoutSnapshots(afterArchive.layoutSnapshots, afterArchive.books)).toEqual(afterArchive.layoutSnapshots)

  // Confirming an arrangement that splits a saved group into overflow fails unless allowGroupSplit is true.
  vi.stubGlobal('indexedDB', new IDBFactory())
  const splitHistory = new ShelfHistory()
  const members: CompletedBook[] = []
  for (let i = 1; i <= 16; i++) {
    const seeded = await seedBook(`Item ${String(i).padStart(2, '0')}`, 'Author', {
      shelfPos: shelves[Math.floor((i - 1) / 10)][(i - 1) % 10],
    })
    members.push(seeded.book)
  }
  let splitLib = await openLibrary()
  splitLib = await saveShelfGroup([members[14].id, members[15].id], 'Bookends')
  const splitPreview = previewOrganization(splitLib, { order: 'title', density: 'exhibition' })
  expect(splitPreview.splitGroups).toHaveLength(1)
  await expect(splitHistory.confirmOrganization(splitLib, splitPreview)).rejects.toThrow(/splits saved group “Bookends”/)
  const confirmedSplit = await splitHistory.confirmOrganization(splitLib, splitPreview, { allowGroupSplit: true })
  expect(confirmedSplit.groups).toBeUndefined()
  expect(shelfRow(confirmedSplit.placements, 1).length + shelfRow(confirmedSplit.placements, 2).length + shelfRow(confirmedSplit.placements, 3).length).toBe(15)
  const undoneSplit = await splitHistory.undo()
  expect(undoneSplit.placements).toEqual(splitLib.placements)
  expect(undoneSplit.groups).toEqual(splitLib.groups)

  // A 6-book saved group moving together under Exhibition (5 books/shelf) splits across Shelf 1 and Shelf 2 and also requires permission.
  vi.stubGlobal('indexedDB', new IDBFactory())
  const hexHistory = new ShelfHistory()
  const hexBooks: CompletedBook[] = []
  for (let i = 1; i <= 6; i++) {
    const seeded = await seedBook(`Hex ${i}`, 'Author H', { shelfPos: shelves[0][i - 1] })
    hexBooks.push(seeded.book)
  }
  let hexLib = await openLibrary()
  hexLib = await saveShelfGroup(hexBooks.map(b => b.id), 'Hexalogy')
  const hexPreview = previewOrganization(hexLib, { order: 'title', density: 'exhibition' })
  expect(hexPreview.counts.overflow).toBe(0)
  expect(hexPreview.splitGroups).toHaveLength(1)
  expect(hexPreview.movedGroups).toEqual([
    expect.objectContaining({ name: 'Hexalogy', status: 'split', shelves: [1, 2] }),
  ])
  await expect(hexHistory.confirmOrganization(hexLib, hexPreview)).rejects.toThrow(/splits saved group “Hexalogy”/)
  const confirmedHex = await hexHistory.confirmOrganization(hexLib, hexPreview, { allowGroupSplit: true })
  expect(shelfRow(confirmedHex.placements, 1)).toHaveLength(5)
  expect(shelfRow(confirmedHex.placements, 2)).toHaveLength(1)
  const undoneHex = await hexHistory.undo()
  expect(undoneHex.placements).toEqual(hexLib.placements)
  expect(undoneHex.groups).toEqual(hexLib.groups)
})
