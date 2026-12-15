import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  addCompletedBook, changeDisplay, changeJournalEntry, openLibrary, planBook, saveNote, saveRead,
  setBookPreference,
} from './catalog'
import { historyOf, type Edition } from './reading'
import {
  annualCandidates, approximateYearOf, buildRetrospective, datePrecision, defaultSelection,
  exactYearOf, retrospectiveYears,
} from './retrospective'

beforeEach(() => vi.stubGlobal('indexedDB', new IDBFactory()))
afterEach(() => vi.unstubAllGlobals())

const editions: Edition[] = [
  { id: 'p', format: 'Print', name: '' },
  { id: 'a', format: 'Audiobook', name: '' },
]
const png = new Blob([Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])], { type: 'image/png' })

test('date helpers respect exact, partial, approximate and unknown precision', () => {
  expect(datePrecision('2021-05-14')).toBe('day')
  expect(datePrecision('2021-05')).toBe('month')
  expect(datePrecision('2021')).toBe('year')
  expect(datePrecision('~2021')).toBe('approximate')
  expect(datePrecision(null)).toBe('unknown')
  expect(exactYearOf('2021-05')).toBe('2021')
  expect(exactYearOf('~2021')).toBeUndefined()
  expect(approximateYearOf('~2021')).toBe('2021')
  expect(approximateYearOf('2021')).toBeUndefined()
})

test('curating an earlier year keeps precision honest, excludes approximate/undated items, and preserves archive and omnibus credit', async () => {
  const piranesi = await addCompletedBook({ title: 'Piranesi', author: 'Susanna Clarke', completed: true })
  await saveRead(piranesi.id, historyOf(piranesi).reads[0], {
    started: null, finished: '2021-05', editionIds: ['p', 'a'],
    pages: { amount: 245, estimated: true }, rating: 5,
  }, editions)
  await setBookPreference(piranesi.id, 'favorite', true)

  const earthsea = await addCompletedBook({ title: 'The Books of Earthsea', author: 'Ursula K. Le Guin', completed: true })
  const earthseaSaved = await saveRead(earthsea.id, historyOf(earthsea).reads[0], {
    started: null, finished: '2021', editionIds: ['p'], rating: 4.5,
  }, editions)
  const earthseaOmnibus = await changeDisplay(earthseaSaved, earthsea.id, {
    type: 'omnibus',
    draft: {
      kind: 'Omnibus',
      pages: 992,
      split: true,
      works: [
        { title: 'A Wizard of Earthsea', credited: true },
        { title: 'The Tombs of Atuan', credited: true },
        { title: 'Essay', credited: false },
      ],
    },
  })
  await changeDisplay(earthseaOmnibus, earthsea.id, { type: 'archive' })

  const approxBook = await addCompletedBook({ title: 'Dune', author: 'Frank Herbert', completed: true })
  await saveRead(approxBook.id, historyOf(approxBook).reads[0], {
    started: null, finished: '~2021', editionIds: ['p'], pages: { amount: 600, estimated: false },
  }, editions)

  await addCompletedBook({ title: 'Undated Book', author: 'Anonymous', completed: true })

  const exactMemoryBook = await addCompletedBook({ title: 'Beloved', author: 'Toni Morrison', completed: true })
  await saveRead(exactMemoryBook.id, historyOf(exactMemoryBook).reads[0], {
    started: null, finished: '2024-02-10', editionIds: ['p'],
  }, editions)
  await saveNote(exactMemoryBook.id, null, {
    target: 'work', text: 'First discovered in winter.', eventDate: '2021-11-03',
  })

  // Approximate memory in ~2021 and trashed memory in 2021 must stay excluded.
  await saveNote(piranesi.id, null, {
    target: 'work', text: 'Approximate memory', eventDate: '~2021',
  })
  const withTrash = await saveNote(piranesi.id, null, {
    target: 'work', text: 'Trashed memory', eventDate: '2021-06-01',
  })
  const trashedEntry = withTrash.books.find(b => b.id === piranesi.id)!.journal!.at(-1)!
  await changeJournalEntry(piranesi.id, trashedEntry, 'trash')

  // Undated memory linked directly to Piranesi's 2021 read vs undated memory on whole work.
  await saveNote(piranesi.id, null, {
    target: `read:${historyOf(piranesi).reads[0].id}`, text: 'Read-linked memory without explicit event date', eventDate: null,
  })
  await saveNote(piranesi.id, null, {
    target: 'work', text: 'Undated whole-work note', eventDate: null,
  })

  const library = await openLibrary()
  expect(retrospectiveYears(library)).toEqual(['2024', '2021'])

  const candidates = annualCandidates(library, '2021')
  expect(candidates.books.map(b => b.book.title)).toEqual(['The Books of Earthsea', 'Piranesi'])
  expect(candidates.books[0].archived).toBe(true)
  expect(candidates.books[0].creditedTitles).toEqual(['A Wizard of Earthsea', 'The Tombs of Atuan'])
  expect(candidates.totals.works).toHaveLength(3)
  expect(candidates.totals.completions).toHaveLength(2)
  expect(candidates.totals.pages).toEqual({ known: 992, estimated: 245, missing: 0 })
  expect(candidates.totals.audioMinutes).toEqual({ known: 0, estimated: 0, missing: 1 })
  expect(candidates.precision).toEqual({ day: 0, month: 1, year: 1 })
  expect(candidates.months).toEqual([{ month: 5, label: 'May', completions: 1, titles: ['Piranesi'] }])
  expect(candidates.yearOnlyCount).toBe(1)
  expect(candidates.approximateForYear).toBe(1)
  expect(candidates.undatedReads).toBe(1)
  expect(candidates.approximateMemoriesForYear).toBe(1)
  expect(candidates.undatedMemoriesOnYearBooks).toBe(1)
  expect(candidates.milestonesReached.map(t => t.name)).toEqual(['Oak leaf'])
  expect(candidates.memories.map(m => m.entry.text)).toEqual([
    'First discovered in winter.',
    'Read-linked memory without explicit event date',
  ])
  expect(candidates.coverageNotes.some(n => n.includes('Partial dates are shown as recorded'))).toBe(true)
  expect(candidates.coverageNotes.some(n => n.includes('Around 2021 (~2021)'))).toBe(true)
  expect(candidates.coverageNotes.some(n => n.includes('Audio durations at 1× are missing'))).toBe(true)
  expect(candidates.coverageNotes.some(n => n.includes('estimates'))).toBe(true)
})

test('buildRetrospective isolates excluded books, memories, photos, ratings, and milestone credit without publishing', async () => {
  const b1 = await addCompletedBook({ title: 'Book One', author: 'Author A', completed: true })
  await saveRead(b1.id, historyOf(b1).reads[0], {
    started: null, finished: '2021-03-04', editionIds: ['p'], pages: { amount: 200, estimated: false }, rating: 4.5,
  }, editions)
  await setBookPreference(b1.id, 'favorite', true)
  const withM1 = await saveNote(b1.id, null, {
    target: 'work', text: 'Included memory with photo', eventDate: '2021-03-05',
  })
  const m1 = withM1.books.find(b => b.id === b1.id)!.journal![0]
  await changeJournalEntry(b1.id, m1, { attach: png, caption: 'Margin note' })
  await saveNote(b1.id, null, {
    target: 'work', text: 'Unselected private memory', eventDate: '2021-03-06',
  })

  const b2 = await addCompletedBook({ title: 'Book Two', author: 'Author B', completed: true })
  await saveRead(b2.id, historyOf(b2).reads[0], {
    started: null, finished: '2021-08-19', editionIds: ['p'], pages: { amount: 300, estimated: false }, rating: 3,
  }, editions)
  await saveNote(b2.id, null, {
    target: 'work', text: 'Excluded book memory', eventDate: '2021-08-20',
  })

  const b3 = await addCompletedBook({ title: 'Book Three', author: 'Author C', completed: true })
  await saveRead(b3.id, historyOf(b3).reads[0], {
    started: null, finished: '2021-10-01', editionIds: ['p'], pages: { amount: 150, estimated: false },
  }, editions)

  const before = JSON.stringify(await openLibrary())
  const library = await openLibrary()
  const candidates = annualCandidates(library, '2021')
  const defaults = defaultSelection(candidates)

  // Private by default: books and milestones selected, memories/photos/ratings unchecked.
  expect(defaults.bookIds).toHaveLength(3)
  expect(defaults.favoriteBookIds).toEqual([b1.id])
  expect(defaults.memoryKeys).toEqual([])
  expect(defaults.photoMemoryKeys).toEqual([])
  expect(defaults.includeRatings).toBe(false)
  expect(defaults.includeMilestones).toBe(true)

  const m1Key = `${b1.id}:${m1.id}`
  const m2Key = candidates.memories.find(m => m.book.id === b2.id)!.key

  // Exclude Book Two and keep its memory key in selection to verify forced isolation; keep photo unchecked.
  const preview = buildRetrospective(library, '2021', {
    bookIds: [b1.id, b3.id],
    favoriteBookIds: [b1.id],
    memoryKeys: [m1Key, m2Key],
    photoMemoryKeys: [],
    includeRatings: false,
    includeMilestones: true,
  })

  expect(preview.published).toBe(false)
  expect(preview.favorites.map(item => item.book.id)).toEqual([b1.id])
  expect(preview.otherBooks.map(item => item.book.id)).toEqual([b3.id])
  expect(preview.totals.works).toHaveLength(2)
  expect(preview.totals.pages).toEqual({ known: 350, estimated: 0, missing: 0 })
  // Only 2 books selected -> Oak leaf (3 works) is NOT leaked into preview!
  expect(preview.milestones).toEqual([])
  expect(preview.memories.map(m => m.key)).toEqual([m1Key])
  expect(preview.memories[0].includePhoto).toBe(false)
  expect(preview.memories[0].entry.photo).toBeUndefined()
  expect(preview.includeRatings).toBe(false)

  // Selecting photo and third book restores Oak leaf and photo attachment.
  const fullPreview = buildRetrospective(library, '2021', {
    bookIds: [b1.id, b2.id, b3.id],
    favoriteBookIds: [b1.id],
    memoryKeys: [m1Key],
    photoMemoryKeys: [m1Key],
    includeRatings: true,
    includeMilestones: true,
  })
  expect(fullPreview.milestones.map(t => t.name)).toEqual(['Oak leaf'])
  expect(fullPreview.memories[0].includePhoto).toBe(true)
  expect(fullPreview.includeRatings).toBe(true)

  // Nothing mutated or published.
  expect(JSON.stringify(await openLibrary())).toBe(before)
})

test('supports memory-only years including planned books without fabricating completions', async () => {
  const planned = await planBook({ title: 'Future Read', author: 'Writer' })
  await saveNote(planned.id, null, {
    target: 'work', text: 'Heard an author talk in 2019.', eventDate: '2019-09',
  })
  const library = await openLibrary()
  expect(retrospectiveYears(library)).toEqual(['2019'])
  const candidates = annualCandidates(library, '2019')
  expect(candidates.books).toEqual([])
  expect(candidates.memories).toHaveLength(1)
  expect(candidates.memories[0].entry.eventDate).toBe('2019-09')
  const preview = buildRetrospective(library, '2019', {
    ...defaultSelection(candidates),
    memoryKeys: [candidates.memories[0].key],
  })
  expect(preview.totals.completions).toEqual([])
  expect(preview.memories).toHaveLength(1)
})
