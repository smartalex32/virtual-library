import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { encodeCatalog } from './backup'
import {
  addCompletedBook, changeJournalEntry, exportCatalog, openLibrary, placeBook, planBook, previewCsv, previewImportUndo,
  restoreCatalog, saveNote, saveRead, separateImport, trackReading,
} from './catalog'
import { historyOf } from './reading'

beforeEach(() => { vi.stubGlobal('indexedDB', new IDBFactory()) })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

const work = { title: 'Tehanu', author: 'Ursula K. Le Guin', completed: true }
const note = { target: 'work', text: 'Snow on the train home.', eventDate: '~1995' } as const

test('notes retain their own precision, writing times and attachments across edits and restore', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const createdAt = '2026-02-03T04:05:06.000Z'
  const modifiedAt = '2026-03-05T06:07:08.000Z'
  vi.setSystemTime(new Date(createdAt))
  const book = await addCompletedBook(work)
  const print = { format: 'Print', name: 'Paperback', id: 'print' } as const
  const saved = await saveRead(book.id, null, { started: null, finished: '2011', editionIds: ['print'] }, [print])
  const read = historyOf(saved.books[0]).reads[1]
  await saveNote(book.id, null, note)
  await saveNote(book.id, null, { target: 'edition:print', eventDate: null, text: 'Borrowed' })
  const draft = await saveNote(book.id, null, { target: `read:${read.id}`, eventDate: '2011-01', text: 'Reread' })
  const original = draft.books[0].journal![0]
  vi.setSystemTime(new Date(modifiedAt))
  await saveNote(book.id, original, { ...note, text: 'Snow on the train home.\nWith Dad.' })
  await expect(saveNote(book.id, original, note)).rejects.toThrow(/changed/)
  const file = await exportCatalog()
  vi.stubGlobal('indexedDB', new IDBFactory())
  const restored = await restoreCatalog(file)
  expect(restored.books[0].journal).toEqual([
    { ...original, text: 'Snow on the train home.\nWith Dad.', createdAt, modifiedAt, revisions: [{ ...note, modifiedAt: createdAt }], eventDate: '~1995' },
    ...draft.books[0].journal!.slice(1),
  ])
  expect(restored.books[0].journal).toMatchObject([{ eventDate: '~1995' },
    { target: 'edition:print', eventDate: null }, { target: `read:${read.id}`, eventDate: '2011-01' }])
  expect(await openLibrary()).toEqual(restored)
})

test('a reading list note and an active read note survive completion', async () => {
  const book = await planBook(work)
  const planned = await saveNote(book.id, null, note)
  const started = (await trackReading(planned.unfinished![0], { type: 'start' })).unfinished![0]
  const target = `read:${started.attempts[0].id}` as const
  await saveNote(book.id, null, { ...note, target, eventDate: '2000-02-29' })
  const finished = (await trackReading(started, { type: 'finish', percent: 100 })).books[0]
  expect(finished.journal).toMatchObject([note, { target: 'read:' + historyOf(finished).reads[0].id, eventDate: '2000-02-29' }])
})

test('invalid text, dates, stale attachments and damaged exports cannot replace a note', async () => {
  const book = await addCompletedBook(work)
  const saved = await saveNote(book.id, null, note)
  const entry = saved.books[0].journal![0]
  await expect(saveNote(book.id, entry, { ...note, text: '   ' })).rejects.toThrow(/Write/)
  await expect(saveNote(book.id, entry, { ...note, eventDate: '2001-02-29' })).rejects.toThrow(/date/)
  await expect(saveNote(book.id, entry, { ...note, target: 'read:missing' })).rejects.toThrow(/read/)
  expect(await openLibrary()).toEqual(saved)
  vi.stubGlobal('indexedDB', new IDBFactory())
  for (const change of [{ createdAt: '2020' }, { target: 'edition:gone' as const }]) {
    saved.books[0].journal![0] = { ...entry, ...change }
    await expect(restoreCatalog(await encodeCatalog(saved))).rejects.toThrow()
  }
  expect((await openLibrary()).books).toHaveLength(0)
})

test('separating an imported reread carries its note, and undo cannot orphan it', async () => {
  const book = await addCompletedBook(work)
  const csv = await previewCsv('Book,Writer,Date\nTehanu,Ursula K. Le Guin,2000-01-01', {
    source: 'Diary', title: 0, author: 1, finished: 2,
  })
  const { library } = await csv.apply([csv.rows[0].selectionId], { 2: 1 })
  const reread = historyOf(library.books[0]).reads[1]
  const id = reread.csv!.batchId
  const stale = await previewImportUndo(id)
  await saveNote(book.id, null, note)
  const saved = await saveNote(book.id, null, { ...note, target: `read:${reread.id}` })
  await expect(stale.apply()).rejects.toThrow(/changed/)
  expect((await previewImportUndo(id)).items[0].details.join(' ')).toMatch(/local reference to Read/)
  const split = await separateImport(saved.books[0], { as: 'work', readId: reread.id })
  expect(split.books[0].journal).toEqual([saved.books[0].journal![1]])
  expect(split.books[1].journal).toEqual([saved.books[0].journal![0]])
  expect((await previewImportUndo(id)).items[0].details.join(' ')).toMatch(/local reference to Read/)
  expect(await openLibrary()).toEqual(split)
})

test('upgrading a v8 library preserves its notes and shelf and fences out stale editors', async () => {
  // The v8 client used the same stores but understood only plain notes.
  const storage = indexedDB
  const previousClient = { open: (name: string) => storage.open(name, 8) }
  vi.stubGlobal('indexedDB', previousClient)
  const book = await addCompletedBook(work)
  await saveRead(book.id, historyOf(book).reads[0], { started: null, finished: null, editionIds: ['print'] },
    [{ id: 'print', format: 'Print', name: '' }])
  await saveNote(book.id, null, note)
  const original = await placeBook(book.id, { shelf: 1, offset: 0 })

  vi.stubGlobal('indexedDB', storage)
  expect(await openLibrary()).toEqual(original)
  const updated = await saveNote(book.id, null, {
    ...note, target: 'edition:print', passage: { kind: 'Page', value: '35' },
  })
  const quote = updated.books[0].journal![1]
  vi.stubGlobal('indexedDB', previousClient)
  await expect(saveNote(book.id, quote, note)).rejects.toMatchObject({ name: 'VersionError' })
  await expect(exportCatalog()).rejects.toMatchObject({ name: 'VersionError' })
  vi.stubGlobal('indexedDB', storage)
  expect(await openLibrary()).toEqual(updated)
})

test('passage references stay with their editions across edits, concurrent tabs and export', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const book = await addCompletedBook(work)
  const editions = [
    { id: 'paper', name: 'Paperback', format: 'Print' },
    { id: 'digital', name: '', format: 'Ebook' },
    { id: 'audio', name: 'Unabridged', format: 'Audiobook' },
  ] as const
  await saveRead(book.id, historyOf(book).reads[0], {
    started: null, finished: null, editionIds: editions.map(e => e.id),
  }, [...editions])
  const quotations = [
    ['paper', 'Page', 'iv–vi'], ['paper', 'Chapter', 'The Crossing'],
    ['digital', 'Ebook location', '1255–1302'], ['digital', 'Percentage', '37.5'],
    ['audio', 'Timestamp', '12:04:59'], ['audio', 'Custom', 'After the credits'],
    ['paper', 'Unknown', ''],
  ] as const
  for (const [id, kind, value] of quotations) {
    await saveNote(book.id, null, { ...note, target: `edition:${id}`, passage: { kind, value } })
  }
  const entries = (await openLibrary()).books[0].journal!
  expect(entries.map(entry => [entry.target, entry.passage?.kind, entry.passage?.value]))
    .toEqual(quotations.map(([id, ...rest]) => ['edition:' + id, ...rest]))
  const first = entries[0]
  const edited = await saveNote(book.id, first, { ...first, passage: { kind: 'Page', value: 'v–vi' } })
  await expect(saveNote(book.id, first, first)).rejects.toThrow(/changed/)
  const file = await exportCatalog()
  vi.stubGlobal('indexedDB', new IDBFactory())
  await expect(restoreCatalog(JSON.stringify({ ...JSON.parse(file), version: 6 }))).rejects.toThrow()
  expect(await restoreCatalog(file)).toEqual(edited)
  expect((await openLibrary()).books[0].journal![0].passage).toEqual({ kind: 'Page', value: 'v–vi' })
})

test('reject references with missing editions or invalid locations on write and restore', async () => {
  const book = await addCompletedBook(work)
  await saveRead(book.id, null, { started: null, finished: null, editionIds: ['a'] },
    [{ id: 'a', format: 'Audiobook', name: '' }])
  const quote = { ...note, target: 'edition:a', passage: { kind: 'Timestamp', value: '13:59' } } as const
  const saved = await saveNote(book.id, null, quote)
  const entry = saved.books[0].journal![0]
  for (const target of ['work', 'edition:missing', `read:${book.id}`] as const) {
    await expect(saveNote(book.id, entry, { ...quote, target })).rejects.toThrow(/edition/)
  }
  for (const [kind, value] of [
    ['Timestamp', '1:65:21'], ['Percentage', '101'], ['Percentage', '-1'],
    ['Unknown', '10'], ['Custom', '  '],
  ] as const) {
    await expect(saveNote(book.id, entry, { ...quote, passage: { kind, value } })).rejects.toThrow()
  }
  expect(await openLibrary()).toEqual(saved)
  vi.stubGlobal('indexedDB', new IDBFactory())
  for (const passage of [null, { kind: 'Other', value: '45' }, { kind: 'Page', value: 12 }]) {
    Object.assign(entry, { passage })
    await expect(restoreCatalog(await encodeCatalog(saved))).rejects.toThrow()
  }
  expect((await openLibrary()).books).toHaveLength(0)
})

test('restoring a review keeps its writing time, event precision and the displaced draft', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const book = await addCompletedBook(work)
  const review = { ...note, writing: 'Review', text: '**Keep** ||the ending||.' } as const
  const first = (await saveNote(book.id, null, review)).books[0].journal![0]
  expect((await saveNote(book.id, first, review)).books[0].journal).toEqual([first])
  const rewrite = { ...review, text: 'Second draft', eventDate: '1997-08' }
  const second = (await saveNote(book.id, first, rewrite)).books[0].journal![0]
  await expect(changeJournalEntry(book.id, first, 'trash')).rejects.toThrow(/changed/)
  await expect(changeJournalEntry(book.id, second, { restore: 2 })).rejects.toThrow(/unavailable/)
  vi.setSystemTime(new Date('2030-01-01'))
  const restored = (await changeJournalEntry(book.id, second, { restore: 0 })).books[0].journal![0]
  expect(restored).toEqual({ ...first, modifiedAt: new Date().toISOString(),
    revisions: [{ ...review, modifiedAt: first.modifiedAt }, { ...rewrite, modifiedAt: second.modifiedAt }] })
  await expect(saveNote(book.id, first, rewrite)).rejects.toThrow(/changed/)
  expect((await changeJournalEntry(book.id, restored, { restore: 1 })).books[0].journal![0]).toMatchObject(rewrite)
})

test('trash survives backup without extending its 30 days or reviving an expired reflection', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const book = await planBook(work)
  const saved = await saveNote(book.id, null, { ...note, writing: 'Reflection' })
  const first = saved.unfinished![0].journal![0]
  const next = await saveNote(book.id, first, { ...first, text: 'A new thought' })
  const latest = next.unfinished![0].journal![0]
  const trash = await changeJournalEntry(book.id, latest, 'trash')
  const removed = trash.unfinished![0].journal![0]
  await expect(saveNote(book.id, latest, first)).rejects.toThrow(/changed/)
  await expect(saveNote(book.id, removed, first)).rejects.toThrow(/Recover/)
  await expect(changeJournalEntry(book.id, removed, 'trash')).rejects.toThrow()
  const file = await exportCatalog()
  vi.stubGlobal('indexedDB', new IDBFactory())
  const expiry = Date.now() + 30 * 86400000
  vi.setSystemTime(expiry - 1)
  await expect(restoreCatalog(JSON.stringify({ ...JSON.parse(file), version: 7 }))).rejects.toThrow()
  expect(await restoreCatalog(file)).toEqual(trash)
  expect(await changeJournalEntry(book.id, removed, 'recover')).toEqual(next)
  vi.stubGlobal('indexedDB', new IDBFactory())
  await restoreCatalog(file)
  vi.setSystemTime(expiry)
  await expect(changeJournalEntry(book.id, removed, 'recover')).rejects.toThrow()
  expect((await openLibrary()).unfinished![0].journal).toEqual([])
  expect(await exportCatalog()).not.toContain(note.text)
  vi.stubGlobal('indexedDB', new IDBFactory())
  expect((await restoreCatalog(file)).unfinished![0].journal).toEqual([])
})

test('damaged versions and trash are refused and v9 clients cannot expose deleted entries', async () => {
  const storage = indexedDB
  const old = { open: (name: string) => storage.open(name, 9) }
  vi.stubGlobal('indexedDB', old)
  const book = await addCompletedBook(work)
  const original = await saveNote(book.id, null, note)
  const first = original.books[0].journal![0]
  vi.stubGlobal('indexedDB', storage)
  expect(await openLibrary()).toEqual(original)
  const second = (await saveNote(book.id, first, { ...note, text: 'A revision' })).books[0].journal![0]
  const trash = await changeJournalEntry(book.id, second, 'trash')
  vi.stubGlobal('indexedDB', old)
  await expect(exportCatalog()).rejects.toMatchObject({ name: 'VersionError' })
  await expect(saveNote(book.id, second, note)).rejects.toMatchObject({ name: 'VersionError' })
  vi.stubGlobal('indexedDB', new IDBFactory())
  for (const patch of [{ deletedAt: 'never' }, { revisions: {} }, { writing: 'Unknown' },
    { revisions: [{ ...first, eventDate: '2000-02-30' }] }, { revisions: [{ ...first, text: '' }] }]) {
    const bad = structuredClone(trash)
    Object.assign(bad.books[0].journal![0], patch)
    await expect(restoreCatalog(await encodeCatalog(bad))).rejects.toThrow()
  }
  expect((await openLibrary()).books).toHaveLength(0)
})

test('an original stays with the memory through text recovery, insert removal, trash and portable restore', async () => {
  const book = await addCompletedBook(work)
  const target = `read:${historyOf(book).reads[0].id}` as const
  const initial = await saveNote(book.id, null, { ...note, target })
  const entry = initial.books[0].journal![0]
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
  const attach = new Blob([png], { type: 'image/png' })
  const caption = 'At the station'
  const change = async (library: typeof initial, action: Parameters<typeof changeJournalEntry>[2]) =>
    changeJournalEntry(book.id, library.books[0].journal![0], action)
  await expect(change(initial, { attach: new Blob(['<svg/>'], { type: 'image/png' }), caption })).rejects.toThrow(/JPEG/)
  await expect(change(initial, { attach, caption: ' ' })).rejects.toThrow(/caption/)
  expect(await openLibrary()).toEqual(initial)
  const saved = await change(initial, { attach, caption })
  await expect(saveNote(book.id, entry, note)).rejects.toThrow(/changed/)
  await expect(change(saved, { attach, caption })).rejects.toThrow(/already/)
  const edited = await saveNote(book.id, saved.books[0].journal![0], { ...note, text: 'Another draft' })
  const removed = await change(edited, { insert: false })
  await expect(change(edited, { restore: 0 })).rejects.toThrow(/changed/)
  const restored = await change(removed, { restore: 0 })
  const trash = await change(restored, 'trash')
  await expect(change(trash, { insert: true })).rejects.toThrow(/Recover/)
  const file = await exportCatalog()
  vi.stubGlobal('indexedDB', new IDBFactory())
  await expect(restoreCatalog(JSON.stringify({ ...JSON.parse(file), version: 8 }))).rejects.toThrow()
  await expect(restoreCatalog(file.replace(png.toString('base64'), 'AA=='))).rejects.toThrow()
  const recovered = await change(await restoreCatalog(file), 'recover')
  const memory = recovered.books[0].journal![0]
  expect(memory).toMatchObject({ ...note, target, photo: { inserted: false, caption } })
  expect(Buffer.from(await memory.photo!.original.arrayBuffer())).toEqual(png)
  await change(recovered, { insert: true })
  expect((await openLibrary()).books[0].journal![0].photo?.inserted).toBe(true)
})
