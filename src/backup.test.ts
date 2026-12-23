import { encodeCatalog, verifyCatalog } from './backup'
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  addCompletedBook, applyEditionEnrichment, applySeriesCoordination, assignCollectionDestination, createManualCollection, createSmartCollection,
  exportCatalog, openLibrary, placeBook, planBook, removeWorkFromCollection, reserveGap,
  resolveDestinationReview, restoreCatalog, saveShelfGroup, saveVolumeBinding, setBookLocked,
  setBookcasePlacementRule, setShelfLocked, setShelfPlacementRule, ShelfHistory, type GuestLibrary,
} from './catalog'
import { isShelved, shelves } from './nook'
import { previewOrganization } from './organize'

const input = { title: '雪国', author: '川端 康成', completed: true }

beforeEach(() => { vi.stubGlobal('indexedDB', new IDBFactory()) })
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function example() {
  const a = await addCompletedBook(input)
  const b = await addCompletedBook({ ...input, title: '古都' })
  const history = new ShelfHistory()
  const shelf = await history.confirm([], a.id, { shelf: 1, offset: 37 })
  const both = await history.confirm(shelf.placements, b.id, { shelf: 2, offset: 0 })
  return history.toDesk(both.placements, b.id)
}

// Model a different writer of the same file format, including a valid digest.
async function rewrite(file: string, edit: (library: GuestLibrary) => void) {
  const data = JSON.parse(file)
  edit(data.library)
  const bytes = new TextEncoder().encode(JSON.stringify(data.library))
  data.sha256 = Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex')
  return JSON.stringify(data)
}

test('a portable catalog retains order, identities, unknown details and the exact arrangement', async () => {
  const library = await example()
  const extra = { annotation: { language: '日本語', date: null } }
  const file = await rewrite(await exportCatalog(), data => Object.assign(data.books[0], extra))
  Object.assign(library.books[0], extra)
  vi.stubGlobal('indexedDB', new IDBFactory())
  expect(await restoreCatalog(file)).toEqual(library)
  expect(await openLibrary()).toEqual(library)
  expect(JSON.parse(await exportCatalog()).library).toEqual(library)
})

test('invalid files fail before any book or placement is saved', async () => {
  await example()
  const file = await exportCatalog()
  vi.stubGlobal('indexedDB', new IDBFactory())
  const edits: ((data: GuestLibrary) => void)[] = [
    data => { data.books[0].title = ' ' },
    data => { data.books.push(data.books[0]) },
    data => { data.books.pop() },
    data => { data.books[0].readingHistory = { editions: [], reads: [] } },
    data => {
      data.books[0].readingHistory = {
        editions: [], reads: [{ id: 'a', editionIds: ['missing'], started: null, finished: null }],
      }
    },
    data => {
      data.books[0].readingHistory = {
        editions: [], reads: [{ id: 'b', editionIds: [], started: null, finished: '2001-02-29' }],
      }
    },
    data => { data.placements[0].dimensions.height = 0 },
    data => { data.placements[1].copyId = data.placements[0].copyId },
    data => { Object.assign(data.placements.find(isShelved)!, { offset: 271 }) },
    data => { Object.assign(data.placements.find(isShelved)!, { surface: 'desk' }) },
    data => {
      const shelf = data.placements.find(isShelved)!
      const desk = data.placements.find(p => p.orientation === 'flat')!
      data.placements = [shelf, { ...shelf, bookId: desk.bookId, copyId: desk.copyId, offset: 38 }]
    },
  ]
  for (const invalid of ['{', 'null', file.replace('古都', '雪国'),
    JSON.stringify({ ...JSON.parse(file), version: 2 }), ...await Promise.all(edits.map(edit => rewrite(file, edit)))]) {
    await expect(restoreCatalog(invalid)).rejects.toThrow()
    expect(await openLibrary()).toEqual({ books: [], placements: [] })
  }
})

test('a failed restore rolls back every write and a retry cannot replace concurrent work', async () => {
  const original = await example()
  const file = await exportCatalog()
  vi.stubGlobal('indexedDB', new IDBFactory())
  const add = IDBObjectStore.prototype.add
  vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementationOnce(add).mockImplementationOnce(() => {
    throw new DOMException('Full', 'QuotaExceededError')
  })
  await expect(restoreCatalog(file)).rejects.toThrow()
  expect(await openLibrary()).toEqual({ books: [], placements: [] })
  const results = await Promise.allSettled([restoreCatalog(file), restoreCatalog(file)])
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1)
  await expect(restoreCatalog(file.replace('古都', '雪国'))).rejects.toThrow()
  expect(await openLibrary()).toEqual(original)
})

test('a rescue includes the unsaved book and the current library without changing the original', async () => {
  const saved = await example()
  const draft = { ...input, title: '伊豆の踊子' }
  const rescue = await exportCatalog(draft)
  expect(await openLibrary()).toEqual(saved)
  vi.stubGlobal('indexedDB', new IDBFactory())
  const restored = await restoreCatalog(rescue)
  expect(restored.books).toEqual([expect.objectContaining(draft), ...saved.books])
  expect(restored.placements).toEqual(saved.placements)
})

test('even a checksummed file cannot place an unfinished work or invent progress or completions', async () => {
  await example()
  const plan = await planBook({ title: '山の音', author: '川端 康成' })
  const file = await exportCatalog()
  vi.stubGlobal('indexedDB', new IDBFactory())
  const edits: ((data: GuestLibrary) => void)[] = [
    data => { data.placements[0].bookId = plan.id },
    data => { data.unfinished![0].id = data.books[0].id },
    data => { data.unfinished![0].attempts[0].percent = 80 },
    data => { data.unfinished![0].attempts = [] },
    data => { Object.assign(data.unfinished![0], { readingHistory: { editions: [], reads: [] } }) },
    data => { Object.assign(data.unfinished![0], { completed: true }) },
    data => { data.books[0].attempts = [{ id: data.books[0].id, state: 'reading', percent: 30 }] },
  ]
  for (const edit of edits) {
    await expect(restoreCatalog(await rewrite(file, edit))).rejects.toThrow()
    expect(await openLibrary()).toEqual({ books: [], placements: [] })
  }
})

test('the portable format accepts an explicitly empty reading list', async () => {
  const library = { ...await example(), unfinished: [] }
  expect(await verifyCatalog(await encodeCatalog(library))).toEqual(library)
})

test('version 15 export and restore preserve shelf locks, book locks and reserved gaps', async () => {
  const saved = await example()
  const shelved = saved.placements.find(p => p.orientation === 'upright')!
  await setBookLocked(shelved.bookId, true)
  await setShelfLocked(3, true)
  await reserveGap({ shelf: 2, offset: 30, width: 45, label: 'Volume 2' })
  const original = await openLibrary()
  const exported = await exportCatalog()
  expect(JSON.parse(exported).version).toBe(15)

  vi.stubGlobal('indexedDB', new IDBFactory())
  expect(await restoreCatalog(exported)).toEqual(original)
  expect(await openLibrary()).toEqual(original)

  vi.stubGlobal('indexedDB', new IDBFactory())
  await placeBook((await addCompletedBook(input)).id, shelves[0][0])
  await setShelfLocked(3, true)
  await expect(restoreCatalog(exported)).rejects.toThrow(/empty guest library/)

  vi.stubGlobal('indexedDB', new IDBFactory())
  const invalidEdits: ((data: GuestLibrary) => void)[] = [
    data => {
      const s = data.placements.find(isShelved)!
      data.protection!.reservedGaps.push({ id: 'overlap', shelf: s.shelf, offset: s.offset, width: 30 })
    },
    data => {
      const desk = data.placements.find(p => p.orientation === 'flat')!
      Object.assign(desk, { locked: true })
    },
  ]
  for (const invalid of [
    JSON.stringify({ ...JSON.parse(exported), version: 14 }),
    ...await Promise.all(invalidEdits.map(edit => rewrite(exported, edit))),
  ]) {
    await expect(restoreCatalog(invalid)).rejects.toThrow()
    expect(await openLibrary()).toEqual({ books: [], placements: [] })
  }
})

test('version 16 export and restore preserve every shelf orientation and stack elevation', async () => {
  const history = new ShelfHistory()
  let library = await openLibrary()
  const titles = ['lean', 'face', 'angle', 'base', 'middle', 'top']
  const poses = [
    { shelf: 1, offset: 0, orientation: 'leaning' as const },
    { shelf: 1, offset: 100, orientation: 'face-out' as const },
    { shelf: 2, offset: 0, orientation: 'angled' as const },
    { shelf: 3, offset: 40, orientation: 'stacked' as const },
    { shelf: 3, offset: 40, orientation: 'stacked' as const },
    { shelf: 3, offset: 40, orientation: 'stacked' as const },
  ]
  for (const [i, title] of titles.entries()) {
    const added = await addCompletedBook({ ...input, title })
    library = await history.confirm(library.placements, added.id, poses[i])
  }
  expect(library.placements.map(p => isShelved(p) && p.elevation)).toEqual(
    expect.arrayContaining([30, 60]))
  const exported = await exportCatalog()
  expect(JSON.parse(exported).version).toBe(16)

  vi.stubGlobal('indexedDB', new IDBFactory())
  expect(await restoreCatalog(exported)).toEqual(library)
  expect(await openLibrary()).toEqual(library)

  // Older readers cannot understand these poses, and a stack cannot float or overlap.
  vi.stubGlobal('indexedDB', new IDBFactory())
  const invalidEdits: ((data: GuestLibrary) => void)[] = [
    data => { Object.assign(data.placements.filter(isShelved).find(p => p.elevation === 30)!, { elevation: 31 }) },
    data => { Object.assign(data.placements.filter(isShelved).find(p => p.orientation === 'leaning')!, { elevation: 30 }) },
    data => { Object.assign(data.placements.filter(isShelved).find(p => p.orientation === 'face-out')!, { offset: 170 }) },
    data => { Object.assign(data.placements.filter(isShelved).find(p => p.orientation === 'angled')!, { orientation: 'sideways' }) },
  ]
  for (const invalid of [
    JSON.stringify({ ...JSON.parse(exported), version: 15 }),
    ...await Promise.all(invalidEdits.map(edit => rewrite(exported, edit))),
  ]) {
    await expect(restoreCatalog(invalid)).rejects.toThrow()
    expect(await openLibrary()).toEqual({ books: [], placements: [] })
  }
})

test('upright-only arrangements keep the earlier format version', async () => {
  await example()
  expect(JSON.parse(await exportCatalog()).version).toBeLessThan(16)
})

test('version 17 export and restore preserve saved shelf groups and reject invalid group payloads', async () => {
  const base = await example()
  const third = await addCompletedBook({ ...input, title: '伊豆の踊子' })
  await placeBook(third.id, shelves[0][3])
  const grouped = await saveShelfGroup([base.books[1].id, third.id], 'Kawabata')
  const exported = await exportCatalog()
  expect(JSON.parse(exported).version).toBe(17)

  vi.stubGlobal('indexedDB', new IDBFactory())
  expect(await restoreCatalog(exported)).toEqual(grouped)
  expect(await openLibrary()).toEqual(grouped)

  vi.stubGlobal('indexedDB', new IDBFactory())
  const invalidEdits: ((data: GuestLibrary) => void)[] = [
    data => { data.groups![0].copyIds = [data.groups![0].copyIds[0]] },
    data => { data.groups![0].copyIds.push('missing-copy') },
    data => { data.groups!.push({ id: 'g2', copyIds: [...data.groups![0].copyIds] }) },
  ]
  for (const invalid of [
    JSON.stringify({ ...JSON.parse(exported), version: 16 }),
    ...await Promise.all(invalidEdits.map(edit => rewrite(exported, edit))),
  ]) {
    await expect(restoreCatalog(invalid)).rejects.toThrow()
    expect(await openLibrary()).toEqual({ books: [], placements: [] })
  }
})

test('version 18 export and restore preserve manual and saved-filter collections and reject invalid payloads', async () => {
  const base = await example()
  expect(JSON.parse(await exportCatalog()).version).toBeLessThan(18)

  await createManualCollection('Winter Reads', [base.books[0].id])
  let withCollections = await createSmartCollection('Kawabata Picks', { author: '川端 康成', status: 'completed' })
  const smart = withCollections.collections!.find(c => c.kind === 'smart')!
  withCollections = await removeWorkFromCollection(smart.id, base.books[1].id)

  const exported = await exportCatalog()
  expect(JSON.parse(exported).version).toBe(18)

  vi.stubGlobal('indexedDB', new IDBFactory())
  expect(await restoreCatalog(exported)).toEqual(withCollections)
  expect(await openLibrary()).toEqual(withCollections)
  await expect(restoreCatalog(exported)).rejects.toThrow(/empty guest library/)

  vi.stubGlobal('indexedDB', new IDBFactory())
  const invalidEdits: ((data: GuestLibrary) => void)[] = [
    data => {
      const first = data.collections![0]
      if (first.kind === 'manual') first.workIds.push('missing-work')
    },
    data => { data.collections!.push({ id: 'dup', kind: 'manual', name: 'winter reads', workIds: [] }) },
    data => { data.collections![1] = { id: smart.id, kind: 'smart', name: 'Empty', criteria: {} } },
    data => { data.collections![1] = { id: smart.id, kind: 'smart', name: 'Bad rating', criteria: { minRating: 4.1 } } },
    data => { data.collections![1] = { id: smart.id, kind: 'smart', name: 'Bad tag', criteria: { tag: 'a,b' } } },
  ]
  for (const invalid of [
    JSON.stringify({ ...JSON.parse(exported), version: 17 }),
    ...await Promise.all(invalidEdits.map(edit => rewrite(exported, edit))),
  ]) {
    await expect(restoreCatalog(invalid)).rejects.toThrow()
    expect(await openLibrary()).toEqual({ books: [], placements: [] })
  }
})

test('version 19 export and restore preserve layout snapshots and reject invalid snapshot payloads', async () => {
  const base = await example()
  expect(JSON.parse(await exportCatalog()).version).toBeLessThan(19)

  const history = new ShelfHistory()
  const preview = previewOrganization(base, { order: 'title', density: 'balanced' })
  const organized = await history.confirmOrganization(base, preview)
  expect(organized.layoutSnapshots).toHaveLength(1)

  const exported = await exportCatalog()
  expect(JSON.parse(exported).version).toBe(19)

  vi.stubGlobal('indexedDB', new IDBFactory())
  expect(await restoreCatalog(exported)).toEqual(organized)
  expect(await openLibrary()).toEqual(organized)
  await expect(restoreCatalog(exported)).rejects.toThrow(/empty guest library/)

  vi.stubGlobal('indexedDB', new IDBFactory())
  const invalidEdits: ((data: GuestLibrary) => void)[] = [
    data => { data.layoutSnapshots![0].name = '  ' },
    data => { data.layoutSnapshots![0].createdAt = 'not-a-date' },
    data => { data.layoutSnapshots![0].placements[0].bookId = 'missing-book' },
    data => { data.layoutSnapshots = [] },
  ]
  for (const invalid of [
    JSON.stringify({ ...JSON.parse(exported), version: 18 }),
    ...await Promise.all(invalidEdits.map(edit => rewrite(exported, edit))),
  ]) {
    await expect(restoreCatalog(invalid)).rejects.toThrow()
    expect(await openLibrary()).toEqual({ books: [], placements: [] })
  }
})

test('version 20 export and restore preserve placement rules, collection destinations, and decisions while rejecting invalid payloads', async () => {
  const base = await example()
  expect(JSON.parse(await exportCatalog()).version).toBeLessThan(20)

  let lib = await createManualCollection('Shelf One Picks', [base.books[0].id, base.books[1].id])
  lib = await createSmartCollection('Kawabata Smart', { author: '川端 康成' })
  const manual = lib.collections!.find(c => c.kind === 'manual')!
  const smart = lib.collections!.find(c => c.kind === 'smart')!

  await setBookcasePlacementRule({ mode: 'automatic', order: 'title', density: 'dense' })
  await setShelfPlacementRule(1, { mode: 'manual', density: 'spacious' })
  await assignCollectionDestination(manual.id, { scope: 'shelf', shelf: 1 }, 1)
  await assignCollectionDestination(smart.id, { scope: 'shelf', shelf: 2 }, 1)
  const expected = await resolveDestinationReview(base.books[0].id, manual.id)

  const exported = await exportCatalog()
  expect(JSON.parse(exported).version).toBe(20)

  vi.stubGlobal('indexedDB', new IDBFactory())
  expect(await restoreCatalog(exported)).toEqual(expected)
  expect(await openLibrary()).toEqual(expected)
  await expect(restoreCatalog(exported)).rejects.toThrow(/empty guest library/)

  vi.stubGlobal('indexedDB', new IDBFactory())
  const invalidEdits: ((data: GuestLibrary) => void)[] = [
    data => { data.placementRules!.assignments![0].collectionId = 'missing-col' },
    data => { data.placementRules!.assignments![0].priority = 0 },
    data => { data.placementRules!.shelfRules![0].shelf = 9 },
    data => { data.placementRules!.decisions![0].competingIds = [manual.id] },
    data => { data.placementRules = {} },
  ]
  for (const invalid of [
    JSON.stringify({ ...JSON.parse(exported), version: 19 }),
    ...await Promise.all(invalidEdits.map(edit => rewrite(exported, edit))),
  ]) {
    await expect(restoreCatalog(invalid)).rejects.toThrow()
    expect(await openLibrary()).toEqual({ books: [], placements: [] })
  }
})

test('version 21 export and restore preserve personalized bindings, artwork blobs, and custom dimensions while rejecting invalid payloads', async () => {
  const base = await example()
  expect(JSON.parse(await exportCatalog()).version).toBeLessThan(21)

  const png = new Blob([
    Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')),
  ], { type: 'image/png' })
  const targetId = base.placements.find(p => p.orientation !== 'flat')!.bookId
  const targetIndex = base.books.findIndex(b => b.id === targetId)
  let lib = await saveVolumeBinding(targetId, targetId, {
    binding: {
      palette: 'plum',
      coverStyle: 'framed',
      spineType: 'italic-literary',
      material: 'velvet',
      formatMarker: 'ebook',
      wear: 'light',
      coverImage: png,
      spineImage: png,
      frameSquareArt: true,
    },
    recordedDimensions: { thickness: 46, height: 198, depth: 142 },
  })
  const history = new ShelfHistory()
  lib = await history.resize(lib.placements, targetId, { thickness: 46, height: 198, depth: 142 })

  const exported = await exportCatalog()
  expect(JSON.parse(exported).version).toBe(21)

  vi.stubGlobal('indexedDB', new IDBFactory())
  const restored = await restoreCatalog(exported)
  expect(restored.placements).toEqual(lib.placements)
  const restoredBinding = restored.books.find(b => b.id === targetId)?.bindings?.primary
  expect(restoredBinding?.recordedDimensions).toEqual({ thickness: 46, height: 198, depth: 142 })
  expect(restoredBinding?.binding?.palette).toBe('plum')
  expect(restoredBinding?.binding?.coverImage).toBeInstanceOf(Blob)
  expect(restoredBinding?.binding?.spineImage).toBeInstanceOf(Blob)
  expect(await restoredBinding?.binding?.coverImage?.arrayBuffer()).toEqual(await png.arrayBuffer())
  expect(await openLibrary()).toEqual(restored)

  vi.stubGlobal('indexedDB', new IDBFactory())
  const invalidEdits: ((data: GuestLibrary) => void)[] = [
    data => { data.books[targetIndex].bindings!.unknown = { recordedDimensions: { thickness: 30, height: 220, depth: 150 } } },
    data => { data.books[targetIndex].bindings!.primary.recordedDimensions!.thickness = 5 },
    data => { (data.books[targetIndex].bindings!.primary.binding as Record<string, unknown>).palette = 'bad-color' },
    data => { (data.books[targetIndex].bindings!.primary.binding as Record<string, unknown>).coverImage = { type: 'image/png', base64: 'bm90LWEtcG5n' } },
  ]
  for (const invalid of [
    JSON.stringify({ ...JSON.parse(exported), version: 20 }),
    ...await Promise.all(invalidEdits.map(edit => rewrite(exported, edit))),
  ]) {
    await expect(restoreCatalog(invalid)).rejects.toThrow()
    expect(await openLibrary()).toEqual({ books: [], placements: [] })
  }
})

test('version 22 export and restore preserve edition enrichment metadata while rejecting older versions or invalid enrichment payloads', async () => {
  const base = await example()
  expect(JSON.parse(await exportCatalog()).version).toBeLessThan(22)

  const targetId = base.placements.find(p => p.orientation !== 'flat')!.bookId
  const targetIndex = base.books.findIndex(b => b.id === targetId)
  const lib = await applyEditionEnrichment(targetId, targetId, {
    match: {
      id: 'OL7353617M',
      source: 'Open Library',
      sourceHost: 'openlibrary.org',
      sourceUrl: 'https://openlibrary.org/books/OL7353617M',
      title: 'Dune',
      author: 'Frank Herbert',
      isbn: '9780441172719',
      publisher: 'Ace Books',
      publishYear: 1965,
      pages: 688,
      dimensions: { thickness: 41, height: 235, depth: 160 },
      cover: { permission: 'missing', attribution: 'Open Library' },
    },
    selectedFields: ['isbn', 'publisher', 'publishYear', 'pages', 'recordedDimensions'],
    enrichedAt: '2026-12-15T12:00:00.000Z',
  })

  const exported = await exportCatalog()
  expect(JSON.parse(exported).version).toBe(22)

  vi.stubGlobal('indexedDB', new IDBFactory())
  const restored = await restoreCatalog(exported)
  expect(restored.placements).toEqual(lib.placements)
  expect(restored.books.find(b => b.id === targetId)?.bindings?.primary?.enrichment).toEqual(
    lib.books.find(b => b.id === targetId)?.bindings?.primary?.enrichment,
  )
  expect(await openLibrary()).toEqual(restored)

  vi.stubGlobal('indexedDB', new IDBFactory())
  const invalidEdits: ((data: GuestLibrary) => void)[] = [
    data => { data.books[targetIndex].bindings!.primary.enrichment!.isbn = 'bad' },
    data => { data.books[targetIndex].bindings!.primary.enrichment!.appliedFields = [] },
    data => { (data.books[targetIndex].bindings!.primary.enrichment as Record<string, unknown>).artworkStatus = 'bogus' },
  ]
  for (const invalid of [
    JSON.stringify({ ...JSON.parse(exported), version: 21 }),
    ...await Promise.all(invalidEdits.map(edit => rewrite(exported, edit))),
  ]) {
    await expect(restoreCatalog(invalid)).rejects.toThrow()
    expect(await openLibrary()).toEqual({ books: [], placements: [] })
  }
})

test('series coordination travels as version 23 and is refused in older files', async () => {
  const first = await addCompletedBook(input)
  const second = await addCompletedBook({ ...input, title: '古都' })
  await placeBook(first.id, { shelf: 1, offset: 0 })
  await placeBook(second.id, { shelf: 1, offset: 30 })
  expect(JSON.parse(await exportCatalog()).version).toBeLessThan(23)
  const png = new Blob([Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64',
  )], { type: 'image/png' })

  for (const panorama of ['constellation', 'custom'] as const) {
    await applySeriesCoordination([first.id, second.id], {
      numbering: 'volume', panorama, ...(panorama === 'custom' ? { panoramaImage: png } : {}),
    })
    const saved = await openLibrary()
    const file = await exportCatalog()
    expect(JSON.parse(file).version).toBe(23)
    const restored = await verifyCatalog(file)
    const series = restored.books[0].bindings!.primary.binding!.series!
    expect(series).toMatchObject({ panorama, count: 2 })
    if (panorama === 'custom') {
      expect(new Uint8Array(await series.panoramaImage!.arrayBuffer()))
        .toEqual(new Uint8Array(await png.arrayBuffer()))
    } else expect(restored).toEqual(saved)
    await expect(verifyCatalog(JSON.stringify({ ...JSON.parse(file), version: 22 })))
      .rejects.toThrow('Unsupported series coordination.')
  }
})
