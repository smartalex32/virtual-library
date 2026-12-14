import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { exportCatalog, openLibrary, previewCsv, restoreCatalog, trackReading } from './catalog'
import { historyOf } from './reading'

beforeEach(() => vi.stubGlobal('indexedDB', new IDBFactory()))
afterEach(() => { vi.unstubAllGlobals() })

// Synthetic rows, including both spreadsheet and CSV-escaped ISBN wrappers.
const header = 'Book Id,Title,Author,ISBN,ISBN13,Exclusive Shelf,Date Read,Date Added,My Rating,Binding,Private Notes'
const rows = [
  '001,"Lights, Out",A,="012345678X","=""9780123456789""",read,2020/03/00,2018/01/01,5,Paperback,"omit, me"',
  '002,North,B,="","",read,,2021/02/01,0,Kindle Edition,',
  '003,South,C,="0000000001",,currently-reading,,2022/04/05,0,,',
  '004,West,D,,,to-read,,,0,,',
  '005,East,E,,,did-not-finish,2002,,,Audio CD,',
]
const preview = (records = rows) => previewCsv([header, ...records].join('\r\n'), 'goodreads')

test('preview a mixed library and keep list evidence, precision and identifiers across restore and reordered imports', async () => {
  const offer = await preview()
  expect(offer.rows.map(r => r.status)).toEqual(['add', 'add', 'list', 'list', 'list'])
  expect(await openLibrary()).toEqual({ books: [], placements: [] })
  const lines = offer.rows.map(r => r.line)
  const { library } = await offer.apply(lines)
  expect(library.placements).toEqual([])
  expect(library.books).toHaveLength(2)
  const [unknown, partial] = library.books.map(b => historyOf(b).reads[0])
  expect(unknown.finished).toBeNull()
  expect(unknown.rating).toBeUndefined()
  expect(partial).toMatchObject({ finished: '2020-03', rating: 5, csv: {
    recordId: '001', source: 'Goodreads', edition: '9780123456789',
    goodreads: { shelf: 'read', isbn: '012345678X', isbn13: '9780123456789', rawDate: '2020/03/00' },
  } })
  expect(library.unfinished?.map(b => [b.title, b.attempts[0].state, b.listSource?.goodreads?.shelf])).toEqual([
    ['East', 'abandoned', 'did-not-finish'], ['West', 'planned', 'to-read'], ['South', 'reading', 'currently-reading'],
  ])
  expect(library.unfinished?.[2].listSource).toMatchObject({ recordId: '003', goodreads: { isbn: '0000000001' } })
  expect((await offer.apply(lines)).added).toBe(0)
  const file = await exportCatalog()
  expect(file).not.toContain('omit, me')
  vi.stubGlobal('indexedDB', new IDBFactory())
  expect(await restoreCatalog(file)).toEqual(library)
  const again = await preview([...rows].reverse())
  expect(again.missing).toEqual([])
  expect(again.rows.every(row => row.status === 'skip')).toBe(true)
  expect(await openLibrary()).toEqual(library)
})

test('unknown shelves and conflicting IDs never imply completion, even with a date or score', async () => {
  const offer = await preview([rows[0], rows[0].replace(',read,', ',to-read,'), rows[1].replace(',read,', ',owned,'),
    rows[2], rows[2], rows[0].replace('2020/03/00', '2021/02/29')])
  expect(offer.rows.map(r => r.status)).toEqual(['error', 'error', 'error', 'list', 'skip', 'error'])
  await expect(offer.apply([5, 2])).rejects.toThrow(/reviewed/)
  expect(await openLibrary()).toEqual({ books: [], placements: [] })
})

test('keep reader progress and a later manual completion on re-import, including concurrent previews', async () => {
  const old = await preview()
  const { library } = await (await preview()).apply([4])
  const book = library.unfinished![0]
  await expect(old.apply([2, 4])).rejects.toThrow(/changed/)
  const changed = await trackReading(book, { type: 'progress', percent: 60 })
  expect((await preview()).rows[2].status).toBe('skip')
  expect(await openLibrary()).toEqual(changed)
  const finished = await trackReading(changed.unfinished![0], { type: 'finish', percent: 100 })
  expect(finished.books[0].listSource?.goodreads?.shelf).toBe('currently-reading')
  expect((await preview([rows[2].replace('currently-reading', 'read')])).rows[0].status).toBe('skip')
  expect(await openLibrary()).toEqual(finished)
})

test('preserve exact, year-only and month-only dates and update a rating without another read', async () => {
  const file = 'Title,Author,Exclusive Shelf,Date Read,My Rating,Book Id\nA,B,read,2024/2/29,3,1\nB,C,read,2022,0,2\nC,D,read,2023/04,0,3'
  const { library } = await (await previewCsv(file, 'goodreads')).apply([2, 3, 4])
  expect(library.books.map(b => historyOf(b).reads[0].finished)).toEqual(['2023-04', '2022', '2024-02-29'])
  const next = await previewCsv(file.replace(',3,1', ',0,1'), 'goodreads')
  expect(next.rows[0].status).toBe('update')
  expect(historyOf((await next.apply([2])).library.books[2]).reads).toMatchObject([{ rating: null }])
})
