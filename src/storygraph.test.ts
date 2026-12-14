import { readFileSync } from 'node:fs'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { exportCatalog, openLibrary, previewCsv, restoreCatalog } from './catalog'
import { historyOf } from './reading'

beforeEach(() => vi.stubGlobal('indexedDB', new IDBFactory()))
afterEach(() => { vi.unstubAllGlobals() })

// Dates, formats, counts, statuses and scores from Openreads' public test fixture.
// https://github.com/mateusz-bak/openreads/blob/d3c5632db05746e4b843825ebab014ef94185efb/test/fixtures/storygraph_2026.csv
const sample = readFileSync('e2e/fixtures/storygraph-redacted.csv', 'utf8').trim()
const header = 'Title,Authors,Read Status,Read Count,Dates Read,Last Date Read,Star Rating,ISBN/UID,Format,Review'
const preview = (...rows: string[]) => previewCsv([header, ...rows].join('\n'), 'storygraph')

test('restore a redacted StoryGraph export with two reads, one score and original list statuses', async () => {
  const draft = await previewCsv(sample, 'storygraph')
  expect(await openLibrary()).toEqual({ books: [], placements: [] })
  expect(draft.rows.map(row => row.status)).toEqual(['add', 'add', 'add', 'list', 'list', 'list', 'add', 'add', 'list', 'add'])
  const ids = draft.rows.map(row => row.selectionId)
  const { library } = await draft.apply(ids)
  expect(library.books).toHaveLength(5)
  expect(library.books.flatMap(book => historyOf(book).reads)).toHaveLength(6)
  expect(library.unfinished?.map(b => [b.attempts[0].state, b.listSource?.storygraph?.status])).toEqual([
    ['planned', 'to-read'], ['planned', 'to-read'], ['abandoned', 'did-not-finish'], ['reading', 'currently-reading'],
  ])
  const history = historyOf(library.books.find(b => b.title === 'Example 1')!)
  expect(history.reads).toMatchObject([
    { started: '2019-06-01', finished: '2019-07-15', csv: { line: 2, storygraph: { ordinal: 1 } } },
    { started: '2025-01-10', finished: '2025-02-10', rating: 4.25,
      csv: { line: 2, rating: '4.25', scale: '5', storygraph: { status: 'read', ordinal: 2 } } },
  ])
  expect(history.reads[0].rating).toBeUndefined()
  expect(historyOf(library.books.find(b => b.title === 'Example 6')!)).toMatchObject({
    editions: [], reads: [{ finished: null, rating: 3, csv: { rating: '3.0' } }],
  })
  expect((await draft.apply(ids)).added).toBe(0)
  const file = await exportCatalog()
  vi.stubGlobal('indexedDB', new IDBFactory())
  expect(await restoreCatalog(file)).toEqual(library)
  const [head, ...rows] = sample.split('\n')
  const repeat = await previewCsv([head, ...rows.reverse()].join('\n'), 'storygraph')
  expect(repeat.missing).toEqual([])
  expect(repeat.rows.every(row => row.status === 'skip')).toBe(true)
})

test('withhold unclear rereads and bad data even alongside a usable unknown edition', async () => {
  const draft = await preview(
    'A,B,read,2,2021,,,,,',
    'A,B,read,2,"2021/04, 2021/04/03",,,,,',
    'A,B,read,2,"2022, 2022",,,,,',
    'A,B,read,1,2024/05/11-2024/05/09,,,,,',
    'A,B,read,1,2021/02/29,,,,,',
    'A,B,read,1,2020,2022,,,,',
    'A,B,read,1,,,4.13,,,',
    'A,B,currently-reading,1,2024,,,,,',
    'A,B,owned,0,,,5,,,',
    'A,B,read,1,,,0,00123,,omit this',
  )
  expect(draft.rows.slice(0, -1).every(row => row.status === 'error')).toBe(true)
  expect(draft.rows[0].reason).toMatch(/rereads/)
  await expect(draft.apply([2, 11])).rejects.toThrow(/reviewed/)
  const { library } = await draft.apply([11])
  expect(historyOf(library.books[0])).toMatchObject({
    editions: [], reads: [{ rating: 0, csv: { storygraph: { uid: '00123' } } }],
  })
  expect(await exportCatalog()).not.toContain('omit this')
  await expect(previewCsv(header.replace('Star Rating', 'Title') + '\na,b', 'storygraph')).rejects.toThrow(/headers/)
})

test('select a single reread, then reconcile the other read and a revised rating independently', async () => {
  const entry = 'One,"A, B",read,2,"2020/02/29, 2023/08/27-2023/09/14",14/09/2023,3.75,0123,audio,'
  const first = await preview(entry)
  await first.apply([first.rows[1].selectionId])
  const again = await preview(entry.replace('3.75', '4.50'))
  expect(again.rows.map(row => row.status)).toEqual(['match', 'update'])
  const { library } = await again.apply(again.rows.map(row => row.selectionId))
  expect(library.books).toHaveLength(1)
  expect(historyOf(library.books[0])).toMatchObject({
    editions: [{ format: 'Audiobook', name: '0123' }],
    reads: [
      { finished: '2023-09-14', rating: 4.5, csv: { rating: '3.75', ratingChanges: [{ rating: '4.50', line: 2 }] } },
      { finished: '2020-02-29' },
    ],
  })
  const later = await preview(entry.replace('read,2,"', 'read,3,"2024/02, ').replace('14/09/2023', '2024/02'))
  expect(later.rows.map(row => row.status)).toEqual(['skip', 'skip', 'match'])
})

test.each([true, false])('link audio to the selected print reread by date (include earlier read: %s)', async includeEarlier => {
  const rows = [
    'One,A,read,2,"2025/02/10, 2019/07/15",2025/02/10,4,123,hardcover,',
    'One,A,read,1,2025/02/10,,4.75,456,audio,',
  ]
  const draft = await preview(...rows)
  const [earlier, later, audio] = draft.rows
  const index = audio.choices!.findIndex(choice => choice.label === 'Link to 2025-02-10')
  expect(index).toBeGreaterThanOrEqual(0)
  const decisions = { [audio.selectionId]: index }
  await expect(draft.apply([earlier.selectionId, audio.selectionId], decisions)).rejects.toThrow(/matching read/)
  expect((await openLibrary()).books).toEqual([])
  const ids = [later.selectionId, audio.selectionId]
  if (includeEarlier) ids.push(earlier.selectionId)
  const { library } = await draft.apply(ids, decisions)
  expect(library.books).toHaveLength(1)
  const { reads } = historyOf(library.books[0])
  expect(reads).toHaveLength(includeEarlier ? 2 : 1)
  if (includeEarlier) expect(reads[0].links).toBeUndefined()
  expect(reads.at(-1)).toMatchObject({
    finished: '2025-02-10', links: [{ format: 'Audiobook', rating: '4.75' }],
  })
  expect((await preview(...rows)).rows.slice(1).map(row => row.status)).toEqual(['skip', 'skip'])
})
