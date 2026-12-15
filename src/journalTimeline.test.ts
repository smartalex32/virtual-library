import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { encodeCatalog } from './backup'
import {
  addCompletedBook, changeJournalEntry, exportCatalog, openLibrary, planBook, previewCsv,
  previewImportUndo, restoreCatalog, saveNote, saveOverallRating, setAnniversaries, setBookPreference,
} from './catalog'
import { journalTimeline } from './journalTimeline'
import { historyOf, overallRating } from './reading'

beforeEach(() => vi.stubGlobal('indexedDB', new IDBFactory()))
afterEach(() => vi.unstubAllGlobals())

const book = { title: 'Kindred', author: 'Octavia E. Butler', completed: true }
const note = { text: 'Snow on the train', target: 'work', eventDate: '2000-02-29' } as const

test('the event timeline searches current text and shared tags without guessing partial dates', async () => {
  const first = await addCompletedBook(book)
  const second = await planBook({ title: 'Tehanu', author: 'Ursula K. Le Guin' })
  const saved = await saveNote(first.id, null, note)
  const tagged = await changeJournalEntry(first.id, saved.books[0].journal![0], { tags: [' Café ', 'café', 'Rail'] })
  await saveNote(first.id, tagged.books[0].journal![0], { ...note, text: 'Summer on the train' })
  const draft = await saveNote(second.id, null, { ...note, text: 'Winter', eventDate: '2001-01' })
  await changeJournalEntry(second.id, draft.unfinished![0].journal![0], { tags: ['CAFE\u0301'] })
  await saveNote(first.id, null, { ...note, text: 'Unknown', eventDate: null })
  const library = await saveNote(first.id, null, { ...note, text: 'Autumn', eventDate: '~1990' })
  const timeline = journalTimeline(library)
  expect(timeline.entries.map(row => row.entry.text)).toEqual(['Winter', 'Summer on the train', 'Autumn', 'Unknown'])
  expect(timeline.tags).toEqual(['Café', 'Rail'])
  expect(journalTimeline(library, { tag: 'café' }).entries).toHaveLength(2)
  expect(journalTimeline(library, { text: 'sNOw' }).entries).toHaveLength(0)
  expect(journalTimeline(library, { date: '2001-01-01' }).entries).toHaveLength(0)
  expect(journalTimeline(library, { text: 'SUMMER', tag: 'rail', date: note.eventDate }).entries).toHaveLength(1)
  const entry = library.books[0].journal![0]
  const trashed = await changeJournalEntry(first.id, entry, 'trash')
  expect(journalTimeline(trashed, { tag: 'Rail' }).entries).toHaveLength(0)
  expect(journalTimeline(trashed).tags).toEqual(['CAFÉ'.normalize('NFD')])
})

test('anniversaries require opt-in, exact past local days and both levels of consent across restore', async () => {
  const today = new Date(2024, 1, 29, 23, 59)
  const first = await addCompletedBook(book)
  const other = await planBook(book)
  const saved = await saveNote(first.id, null, note)
  const original = saved.books[0].journal![0]
  await saveNote(first.id, null, { ...note, text: 'Another memory' })
  await saveNote(other.id, null, note)
  for (const eventDate of [null, '2024-02-29', '2028-02-29', '2000-02', '~2000', '2001-03-01']) {
    await saveNote(first.id, null, { ...note, eventDate })
  }
  const count = async () => journalTimeline(await openLibrary(), { today: true }, undefined, today).entries.length
  expect(await count()).toBe(0)
  await setAnniversaries(true)
  expect(await count()).toBe(3)
  const excluded = await changeJournalEntry(first.id, original, { excludeAnniversaries: true })
  await expect(changeJournalEntry(first.id, original, { tags: ['lost'] })).rejects.toThrow(/changed/)
  const edited = await saveNote(first.id, excluded.books[0].journal![0], { ...note, text: 'Edited' })
  await changeJournalEntry(first.id, edited.books[0].journal![0], { restore: 0 })
  expect(await count()).toBe(2)
  await setBookPreference(first.id, 'excludeAnniversaries', true)
  expect(await count()).toBe(1)
  await saveOverallRating(first, 1)
  const favorite = await setBookPreference(first.id, 'favorite', true)
  expect(overallRating(historyOf(favorite.books[0]))).toBe(1)
  expect(journalTimeline(favorite, { favorites: true }).entries).toHaveLength(8)
  const file = await exportCatalog()
  vi.stubGlobal('indexedDB', new IDBFactory())
  expect(await restoreCatalog(file)).toEqual(favorite)
  expect(await count()).toBe(1)
  const trashed = await changeJournalEntry(other.id, favorite.unfinished![0].journal![0], 'trash')
  expect(journalTimeline(trashed, {}, undefined, today).anniversaries).toBe(0)
  await setBookPreference(first.id, 'excludeAnniversaries', false)
  expect(await count()).toBe(1)
  await setAnniversaries(false)
  expect(await count()).toBe(0)
  expect(journalTimeline(await openLibrary()).entries).toHaveLength(8)
})

test('bad preferences cannot enable reminders or replace a catalog, and import undo protects favorites', async () => {
  const preview = await previewCsv('Book,Author,Date\nTehanu,Le Guin,2001', { source: 'Diary', title: 0, author: 1, finished: 2 })
  const { library } = await preview.apply([preview.rows[0].selectionId])
  const work = library.books[0]
  await setBookPreference(work.id, 'favorite', true)
  const undo = await previewImportUndo(historyOf(work).reads[0].csv!.batchId)
  expect(undo.items[0].conflict).toMatch(/favorite/)
  const saved = await saveNote(work.id, null, note)
  vi.stubGlobal('indexedDB', new IDBFactory())
  await expect(restoreCatalog(await encodeCatalog({ ...saved, anniversaries: 'yes' as never }))).rejects.toThrow()
  saved.books[0].journal![0].tags = ['Home', 'home']
  await expect(restoreCatalog(await encodeCatalog(saved))).rejects.toThrow()
  expect((await openLibrary()).books).toEqual([])
})
