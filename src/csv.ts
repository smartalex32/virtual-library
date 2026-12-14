import type { GuestLibrary } from './catalog'
import { checkDate, historyOf, ReadingError } from './reading'

export const maxCsvBytes = 256 * 1024
export type Mapping = { title: number; author: number; finished: number | null }
type RecordRow = { line: number; cells: string[]; error?: string }
type Csv = { headers: string[]; records: RecordRow[] }

// Keep physical line numbers, even across empty lines and quoted line breaks.
// An unclosed quote makes the remaining record boundaries unknowable.
export function parseCsv(text: string): Csv {
  if (new TextEncoder().encode(text).length > maxCsvBytes) throw new ReadingError('Choose a CSV up to 256 KB.')
  if (text.includes('\0')) throw new ReadingError('Choose a UTF-8 CSV file.')
  const source = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const records: RecordRow[] = []
  let line = 1
  let row: RecordRow = { line, cells: [] }
  let value = ''
  let quoted = false
  let closed = false
  for (let i = 0; i <= source.length; i++) {
    const char = source[i] ?? '\n'
    if (quoted && i < source.length) {
      if (char === '"' && source[i + 1] === '"') {
        value += '"'
        i++
      } else if (char === '"') {
        quoted = false
        closed = true
      } else {
        if (char === '\n') line++
        value += char
      }
    } else if (char === ',' || char === '\n') {
      if (quoted) row.error = 'Missing closing quote.'
      if (char === ',' || row.cells.length || closed || value.trim() || row.error) {
        row.cells.push(value)
        if (row.cells.length > 64) throw new ReadingError('Choose a CSV with at most 64 columns.')
        if (char === '\n') records.push(row)
        if (records.length > 501) throw new ReadingError('Choose a CSV with at most 500 books.')
      }
      if (char === '\n') row = { line: ++line, cells: [] }
      value = ''
      closed = false
    } else if (char === '"' && !value && !closed) {
      quoted = true
    } else {
      if (closed || char === '"') row.error = 'Unexpected text or quote. Check the CSV quoting.'
      value += char
    }
  }
  const header = records.shift()
  if (!header || header.error || header.cells.length < 2 || header.cells.some(cell => !cell.trim())) {
    throw new ReadingError('Use a comma-separated file with a header for each column.')
  }
  if (!records.length) throw new ReadingError('Include at least one book below the header.')
  return { headers: header.cells.map(cell => cell.trim()), records }
}

type Candidate = { line: number; title: string; author: string; finished: string | null; originalDate: string | null }
export type ReviewedRow = Candidate & {
  status: 'add' | 'skip' | 'error'
  reason?: string
}

function key(title: string, author: string) {
  const normalize = (s: string) => s.normalize('NFKC').trim().toUpperCase().replace(/\s+/g, ' ')
  return JSON.stringify([normalize(title), normalize(author)])
}

export function reviewCsv({ headers, records }: Csv, mapping: Mapping, library: GuestLibrary): ReviewedRow[] {
  const { title, author, finished } = mapping
  const columns = finished === null ? [title, author] : [title, author, finished]
  if (columns.some(i => !Number.isInteger(i) || !headers[i]) || new Set(columns).size !== columns.length) {
    throw new ReadingError('Choose a different column for each field.')
  }
  const known = new Map<string, string>()
  for (const book of library.books) {
    known.set(key(book.title, book.author), 'Already in your catalog. Add rereads in Reading history.')
    for (const part of book.display?.omnibus?.works ?? []) {
      known.set(key(part.title, book.author), 'Already listed in a collection volume.')
    }
    for (const { csv } of historyOf(book).reads) {
      if (csv) known.set(key(csv.title, csv.author), 'Already imported. Your saved details will stay unchanged.')
    }
  }
  for (const book of library.unfinished ?? []) {
    known.set(key(book.title, book.author), 'Already on your reading list. Finish it there.')
  }
  return records.map(({ line, cells, error }) => {
    const raw = finished === null ? null : cells[finished]
    const candidate = {
      line, originalDate: raw ?? null, title: cells[title] ?? '', author: cells[author] ?? '',
      finished: raw?.trim() && !/^unknown$/i.test(raw.trim()) ? raw.trim() : null,
    }
    if (!error && cells.length !== headers.length) error = `Expected ${headers.length} columns, found ${cells.length}.`
    if (!error && !candidate.title.trim()) error = 'Missing title.'
    if (!error && !candidate.author.trim()) error = 'Missing author.'
    if (!error) {
      try { checkDate(candidate.finished) }
      catch { error = 'Invalid finish date. Use YYYY-MM-DD, YYYY-MM, YYYY or ~YYYY.' }
    }
    if (error) return { ...candidate, status: 'error', reason: error }
    const id = key(candidate.title, candidate.author)
    const reason = known.get(id)
    if (reason) return { ...candidate, status: 'skip', reason }
    known.set(id, `Same title and author as row ${line}. Import one copy and record rereads separately.`)
    return { ...candidate, status: 'add' }
  })
}
