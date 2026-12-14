import { readFileSync } from 'node:fs'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { addCompletedBook, exportCatalog, openLibrary, previewCsv, restoreCatalog } from './catalog'
import { historyOf } from './reading'

beforeEach(() => vi.stubGlobal('indexedDB', new IDBFactory()))
afterEach(() => { vi.unstubAllGlobals() })

// Synthetic titles and IDs. Headers from the two CSV writers, with progress
// values from the extractor's public gallery test data (zero exports as blank).
// https://github.com/mkb79/audible-cli/blob/274539eba80a63ddccb79a9ec4f59b2fe911e232/src/audible_cli/cmds/cmd_library.py
// https://github.com/joonaspaakko/audible-library-extractor/blob/88ac67b09c757ba80970811953aa80427f3eddd8/src/gallery/_components/snippets/save-csv.vue
// https://github.com/joonaspaakko/audible-library-extractor/blob/88ac67b09c757ba80970811953aa80427f3eddd8/src/gallery/test-data.json
const sample = (name: string) => readFileSync('e2e/fixtures/audible-' + name + '-redacted.csv', 'utf8')
const cli = sample('cli')
const extractor = sample('extractor')

test('review purchases independently of progress, then recognize the same ASIN across both exports', async () => {
  const draft = await previewCsv(cli, 'audible')
  expect(draft.rows.map(row => row.audible?.marked)).toEqual([true, false, false, false, true])
  expect((await openLibrary()).books).toEqual([])
  const { library } = await draft.apply([2, 3])
  expect(library.books).toHaveLength(2)
  for (const book of library.books) {
    const history = historyOf(book)
    expect(history.reads).toHaveLength(1)
    expect(history.reads[0].rating).toBeUndefined()
    expect(history.reads[0]).toMatchObject({ finished: null, csv: { source: 'Audible', finished: null } })
    expect(history.editions[0].format).toBe('Audiobook')
  }
  expect(historyOf(library.books.find(b => b.title === 'North of the Lake')!).reads[0].csv?.audible)
    .toEqual({ marked: false, purchased: '2020-01-02' })
  const backup = await exportCatalog()
  expect(backup).not.toContain('Omit this description')
  vi.stubGlobal('indexedDB', new IDBFactory())
  expect(await restoreCatalog(backup)).toEqual(library)
  const again = await previewCsv(extractor, 'audible')
  expect(again.rows.map(row => [row.status, row.audible?.marked])).toEqual([
    ['add', false], ['skip', false], ['skip', true],
  ])
  expect((await previewCsv(cli.replace('False,100', 'True,100'), 'audible')).rows[1].status).toBe('skip')
})

test('unknown dates require a match decision, and confirming a link adds no second completion', async () => {
  await addCompletedBook({ title: 'The Quiet Sea', author: 'Mira Bell', completed: true })
  const draft = await previewCsv(extractor, 'audible')
  const match = draft.rows[2]
  expect(match.status).toBe('match')
  await expect(draft.apply([4])).rejects.toThrow(/Choose how/)
  const { library } = await draft.apply([4], { 4: match.choices!.findIndex(choice => choice.readId) })
  expect(library.books).toHaveLength(1)
  expect(historyOf(library.books[0]).reads).toMatchObject([{ links: [{ edition: 'B000000001', finished: null }] }])
})

test('reject unsupported headers, malformed flags, missing IDs and conflicting snapshots', async () => {
  for (const header of ['ASIN,Title,Authors,Status', 'ASIN,Title,Authors,Progress,ASIN', 'ASIN,Title,Authors,Progress,is_finished']) {
    await expect(previewCsv(header + '\na,b,c,d', 'audible')).rejects.toThrow(/Unsupported Audible/)
  }
  const draft = await previewCsv('ASIN,Title,Authors,is_finished\n' +
    'B000000001,A,B,True\nb000000001,A,B,False\n,C,D,True\nB000000002,C,D,untrue', 'audible')
  expect(draft.rows.every(row => row.status === 'error')).toBe(true)
  await expect(draft.apply([2])).rejects.toThrow(/reviewed/)
})

test('conflicting purchase dates for one ASIN never depend on file order', async () => {
  const header = 'asin,title,authors,is_finished,purchase_date'
  const a = 'B000000001,Book,Writer,False,2020-01-01'
  const b = 'B000000001,Book,Writer,False,2023-01-01'
  for (const rows of [[a, b], [b, a]]) {
    const draft = await previewCsv([header, ...rows].join('\n'), 'audible')
    expect(draft.rows.map(row => row.status)).toEqual(['error', 'error'])
    await expect(draft.apply([2])).rejects.toThrow(/reviewed/)
  }
  const repeat = await previewCsv([header, a, a].join('\n'), 'audible')
  expect(repeat.rows.map(row => row.status)).toEqual(['add', 'skip'])
})
