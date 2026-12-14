import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  changeDisplay, exportCatalog, openLibrary, placeBook, previewCsv, restoreCatalog, saveRead, separateImport,
} from './catalog'
import { displayCounts } from './display'
import { shelves } from './nook'
import { evidence, historyOf } from './reading'

const header = 'title,author,finished,format,edition,rating,scale,recordId\n'
const first = 'Earthsea,Le Guin,2024-02-28,Print,Paperback,4.25,5,a'
const other = 'EARTHSEA,Le Guin,2024-02-28,Print,paperback,8.30,10,b'
const audio = 'Earthsea,Le Guin,2024-02-28,Audiobook,Unabridged,B+,A–F,c'
function preview(source: string, rows: string) {
  return previewCsv(header + rows, { source, title: 0, author: 1, finished: 2,
    format: 3, edition: 4, rating: 5, scale: 6, recordId: 7 })
}

beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  const { library } = await (await preview('Notebook', first)).apply([2])
  await placeBook(library.books[0].id, shelves[1][3])
})
afterEach(() => vi.unstubAllGlobals())

test('exact editions associate once across sources and retain independent evidence through a work split', async () => {
  const before = await openLibrary()
  const match = await preview('Tracker', other)
  expect(match.rows[0].reason).toBe('Same edition and date. Link without adding a completion.')
  expect(match.rows[0].choices?.[0].read?.matched).toBeUndefined()
  const results = await Promise.all([match.apply([2]), match.apply([2])])
  expect(results.map(r => r.added).sort()).toEqual([0, 1])
  const saved = await openLibrary()
  expect(displayCounts(saved)).toMatchObject({ completions: 1, intended: 1 })
  const history = historyOf(saved.books[0])
  expect(history.editions).toHaveLength(1)
  const read = history.reads[0]
  expect(read.rating).toBe(4.25)
  expect(evidence(read).map(r => [r.source, r.title, r.finished, r.rating, r.scale])).toEqual([
    ['Notebook', 'Earthsea', '2024-02-28', '4.25', '5'],
    ['Tracker', 'EARTHSEA', '2024-02-28', '8.30', '10'],
  ])
  const corrected = await saveRead(saved.books[0].id, read, { ...read, rating: 5, finished: '~2024' }, [])
  const action = { readId: read.id, link: 0, as: 'work' } as const
  await expect(separateImport(saved.books[0], action)).rejects.toThrow(/changed/)
  const separated = await separateImport(corrected.books[0], action)
  expect(displayCounts(separated)).toMatchObject({ completions: 2, intended: 2 })
  expect(separated.placements).toEqual(before.placements)
  expect(historyOf(separated.books[1]).reads[0]).toMatchObject({ finished: '~2024', rating: 5 })
  expect(historyOf(separated.books[0]).reads[0].csv).toEqual(evidence(read)[1])
  const file = await exportCatalog()
  vi.stubGlobal('indexedDB', new IDBFactory())
  expect(await restoreCatalog(file)).toEqual(separated)
  expect((await preview('Tracker', '\n' + other)).rows[0].status).toBe('skip')
  expect((await preview('Notebook', first)).rows[0].status).toBe('skip')
  expect((await preview('Third', other)).rows[0].defaultChoice).toBeUndefined()
})

test('near days, missing precision and format alone never silently merge, distant dates count as rereads', async () => {
  for (const [date, reason] of [
    ['2024-02-27', /within three/], ['2024-03-02', /within three/],
    ['2024-02', /inconclusive/], ['~2024', /inconclusive/], ['', /inconclusive/],
  ] as const) {
    const match = await preview('Tracker', other.replace('2024-02-28', date))
    expect(match.rows[0].reason).toMatch(reason)
    await expect(match.apply([2])).rejects.toThrow(/Choose/)
  }
  expect((await preview('Notebook', other)).rows[0].defaultChoice).toBeUndefined()
  expect((await preview('Tracker', other.replace('paperback', ''))).rows[0].defaultChoice).toBeUndefined()
  const later = other.replace('2024-02-28', '2024-03-03')
  const { library } = await (await preview('Tracker', later)).apply([2])
  expect(displayCounts(library)).toMatchObject({ completions: 2, intended: 1 })
  const history = historyOf(library.books[0])
  expect(history.editions).toHaveLength(1)
  const saved = await separateImport(library.books[0], { readId: history.reads[1].id, as: 'work' })
  expect(displayCounts(saved)).toMatchObject({ completions: 2, intended: 2 })
  expect((await preview('Tracker', later)).rows[0].status).toBe('skip')
})

test('one mixed-format read can become two distinct completions without losing a displayed edition', async () => {
  const match = await preview('Player', audio)
  expect(match.rows[0].reason).toMatch(/mixed-format/)
  await expect(match.apply([2])).rejects.toThrow(/Choose/)
  const { library } = await match.apply([2], { 2: 0 })
  const book = library.books[0]
  const { reads, editions } = historyOf(book)
  expect(reads).toHaveLength(1)
  expect(reads[0].editionIds).toEqual(editions.map(e => e.id))
  const displayed = await changeDisplay(library, book.id, { type: 'add', editionId: editions[1].id })
  const action = { readId: reads[0].id, link: 0 } as const
  await expect(separateImport(displayed.books[0], { ...action, as: 'work' })).rejects.toThrow(/extra copy/)
  expect(await openLibrary()).toEqual(displayed)
  const saved = await separateImport(displayed.books[0], { ...action, as: 'reread' })
  expect(displayCounts(saved)).toMatchObject({ completions: 2, intended: 2 })
  expect(historyOf(saved.books[0]).reads.map(r => r.editionIds)).toEqual(editions.map(e => [e.id]))
  expect((await preview('Player', audio)).rows[0].status).toBe('skip')
})

test('stale matches abort the whole import, then explicit reread choices survive reordered files without IDs', async () => {
  const rows = other.slice(0, -1) + '\nTehanu,Le Guin,~2000,,,,,'
  const match = await preview('Tracker', rows)
  const book = (await openLibrary()).books[0]
  const read = historyOf(book).reads[0]
  const edited = await saveRead(book.id, read, { ...read, finished: '2024-02-29' }, [])
  await expect(match.apply([2, 3])).rejects.toThrow(/changed/)
  expect(await openLibrary()).toEqual(edited)
  const fresh = await preview('Tracker', rows)
  const { library } = await fresh.apply([2, 3], { 2: 1 })
  expect(displayCounts(library)).toMatchObject({ completions: 3, intended: 2 })
  const again = await preview('Tracker', rows.split('\n').reverse().join('\n'))
  expect(again.rows.map(r => r.status)).toEqual(['skip', 'skip'])
})

test('two new rows in one file can be reviewed as rereads and only commit together', async () => {
  const rows = 'Tehanu,Le Guin,1991,Print,Hardcover,,,1\nTehanu,Le Guin,2000,Print,Hardcover,,,2'
  const draft = await preview('Tracker', rows)
  await expect(draft.apply([3], { 3: 0 })).rejects.toThrow(/Select row/)
  const { library } = await draft.apply([2, 3], { 3: 0 })
  expect(displayCounts(library)).toMatchObject({ completions: 3, intended: 2 })
  expect(historyOf(library.books[0]).reads.map(r => r.finished)).toEqual(['1991', '2000'])
})

test('two distinct record IDs that match one saved read require review before either is linked', async () => {
  const draft = await preview('Tracker', other + '\n' + other.slice(0, -1) + 'c')
  await expect(draft.apply([2, 3])).rejects.toThrow(/Choose/)
  const { library } = await draft.apply([2, 3], { 2: 0, 3: 1 })
  expect(displayCounts(library)).toMatchObject({ completions: 2, intended: 1 })
  expect(historyOf(library.books[0]).reads.map(r => evidence(r).map(item => item.recordId))).toEqual([['a', 'b'], ['c']])
})

test('a third source matches the retained edition and date together, without replacing the displayed date', async () => {
  const second = other.replace('2024-02-28', '2024-03-07').replace('paperback', 'Hardback')
  const match = await preview('Tracker', second)
  await match.apply([2], { 2: 0 })
  const exact = await preview('Third', second)
  expect(exact.rows[0].defaultChoice).toBe(0)
  // Name the retained record that supports the match, apart from the displayed date.
  expect(exact.rows[0].reason).toMatch(/Same edition and date as the Tracker record \(2024-03-07\)/)
  expect(exact.rows[0].choices?.[0].read).toMatchObject({
    finished: '2024-02-28', rating: '4.25 / 5',
    matched: { name: 'Tracker', finished: '2024-03-07', edition: 'Print · Hardback' },
    sources: [
      { name: 'Notebook', finished: '2024-02-28', edition: 'Print · Paperback' },
      { name: 'Tracker', finished: '2024-03-07', edition: 'Print · Hardback' },
    ],
  })
  const { library } = await exact.apply([2])
  const { reads } = historyOf(library.books[0])
  expect(reads).toHaveLength(1)
  expect(reads[0].finished).toBe('2024-02-28')
  expect(evidence(reads[0]).map(r => r.source)).toEqual(['Notebook', 'Tracker', 'Third'])
  const near = await preview('Fourth', second.replace('2024-03-07', '2024-03-10'))
  expect(near.rows[0].reason).toMatch(/within three/)
  expect(near.rows[0].defaultChoice).toBeUndefined()
  // Do not infer a Hardback dated Feb 28 by combining different source records.
  const unrelated = await preview('Fourth', second.replace('2024-03-07', '2024-02-28'))
  expect(unrelated.rows[0].defaultChoice).toBeUndefined()
})

test('two matching experiences require review even if only one displays the matching date', async () => {
  const second = other.replace('2024-02-28', '2024-03-01')
  await (await preview('Tracker', second)).apply([2], { 2: 0 })
  const third = await preview('Third', second)
  expect(third.rows[0].defaultChoice).toBe(0)
  await third.apply([2], { 2: 1 })
  const fourth = await preview('Fourth', second)
  expect(fourth.rows[0].defaultChoice).toBeUndefined()
  await expect(fourth.apply([2])).rejects.toThrow(/Choose/)
})

test('same-file mixed and nearby rows can link, split and re-import without duplicating evidence', async () => {
  const rows = [first, audio, other.replace('2024-02-28', '2024-03-02')].join('\n').replaceAll(/earthsea/gi, 'Tehanu')
  const draft = await preview('Journal', rows)
  expect(draft.rows[1].reason).toMatch(/mixed-format/)
  expect(draft.rows[2].reason).toMatch(/within three/)
  const link = draft.rows[1].choices!.findIndex(c => c.label === 'Link to row 2')
  await expect(draft.apply([3], { 3: link })).rejects.toThrow(/Select row/)
  await expect(draft.apply([2, 3])).rejects.toThrow(/Choose/)
  const { library } = await draft.apply([2, 3, 4], { 3: link, 4: link })
  const book = library.books[0]
  const { reads } = historyOf(book)
  expect(reads).toHaveLength(1)
  expect(reads[0].editionIds).toHaveLength(2)
  expect(evidence(reads[0]).map(r => r.recordId)).toEqual(['a', 'c', 'b'])
  const split = await separateImport(book, { readId: reads[0].id, link: 0, as: 'reread' })
  expect(historyOf(split.books[0]).reads.map(r => r.editionIds.length)).toEqual([1, 1])
  const again = await preview('Journal', rows.split('\n').reverse().join('\n'))
  expect(again.rows.map(row => row.status)).toEqual(['skip', 'skip', 'skip'])
})
