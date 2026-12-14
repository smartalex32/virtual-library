import { finishDate, recordKey, suggest, workKey, type Candidate, type Choice } from './reconcile'
import type { CompletedBook, GuestLibrary } from './catalog'
import { checkDate, evidence, formats, historyOf, ReadingError } from './reading'

export const maxCsvBytes = 256 * 1024
export type Mapping = {
  title: number
  author: number
  finished: number | null
  source?: string
  format?: number
  edition?: number
  rating?: number
  scale?: number
  recordId?: number
}
type RecordRow = { line: number; cells: string[]; error?: string }
type Csv = { headers: string[]; records: RecordRow[] }

// Keep physical line numbers, even across empty lines and quoted line breaks.
// An unclosed quote makes the remaining record boundaries unknowable.
export function parseCsv(text: string): Csv {
  if (new TextEncoder().encode(text).length > maxCsvBytes) throw new ReadingError('Choose a CSV up to 256 KB.')
  if (text.includes('\0')) throw new ReadingError('Choose a UTF‑8 CSV file.')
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

export type ReviewedRow = Candidate & {
  status: 'add' | 'skip' | 'error' | 'match'
  reason?: string
  choices?: Choice[]
  defaultChoice?: number
  imported?: boolean
}

export function reviewCsv({ headers, records }: Csv, mapping: Mapping, library: GuestLibrary): ReviewedRow[] {
  const { title, author, finished, source, ...extra } = mapping
  const columns = [title, author, ...(finished === null ? [] : [finished]), ...Object.values(extra).filter(i => i !== undefined)]
  if (columns.some(i => !Number.isInteger(i) || !headers[i]) || new Set(columns).size !== columns.length) {
    throw new ReadingError('Choose a different column for each field.')
  }
  if (extra.edition !== undefined && extra.format === undefined) throw new ReadingError('Map the format for each edition.')
  if (extra.scale !== undefined && extra.rating === undefined) throw new ReadingError('Map the rating for this scale.')
  const books = new Map<string, CompletedBook[]>()
  const blocked = new Map<string, string>()
  const imported = new Set<string>()
  for (const book of library.books) {
    const id = workKey(book)
    const group = books.get(id) ?? []
    group.push(book)
    books.set(id, group)
    for (const part of book.display?.omnibus?.works ?? []) {
      blocked.set(workKey({ title: part.title, author: book.author }), 'Already listed in a collection volume.')
    }
    for (const read of historyOf(book).reads) {
      for (const record of evidence(read)) imported.add(recordKey(record))
    }
  }
  for (const book of library.unfinished ?? []) blocked.set(workKey(book), 'Already on your reading list. Finish it there.')
  const seen = new Map<string, number>()
  const pending = new Map<string, number>()
  const rows = records.map<ReviewedRow>(({ line, cells, error }) => {
    const field = (column?: number) => column !== undefined && cells[column]?.trim() ? cells[column] : undefined
    const medium = field(extra.format)
    const format = formats.find(f => f.toLowerCase() === medium?.trim().toLowerCase())
    const rating = field(extra.rating)
    const candidate: Candidate = {
      line, title: cells[title] ?? '', author: cells[author] ?? '',
      finished: finished === null ? null : cells[finished] ?? null,
    }
    if (source?.trim()) candidate.source = source.trim()
    if (format) candidate.format = format
    if (field(extra.edition)) candidate.edition = field(extra.edition)
    if (field(extra.recordId)) candidate.recordId = field(extra.recordId)
    if (rating) {
      candidate.rating = rating
      candidate.scale = extra.scale === undefined ? '5' : field(extra.scale)
    }
    if (!error && cells.length !== headers.length) error = `Expected ${headers.length} columns, found ${cells.length}.`
    if (!error && !candidate.title.trim()) error = 'Missing title.'
    if (!error && !candidate.author.trim()) error = 'Missing author.'
    if (!error && (medium || candidate.edition) && !format) error = 'Use Print, Ebook or Audiobook for the format.'
    if (!error && rating && !candidate.scale) error = 'Missing rating scale.'
    if (!error) {
      try { checkDate(finishDate(candidate)) }
      catch { error = 'Invalid finish date. Use YYYY‑MM‑DD, YYYY‑MM, YYYY or ~YYYY.' }
    }
    if (error) return { ...candidate, status: 'error', reason: error }
    const id = workKey(candidate)
    const record = recordKey(candidate)
    if (imported.has(record)) return { ...candidate, status: 'skip', imported: true,
      reason: 'Already imported. Your saved details will stay unchanged.' }
    const duplicate = seen.get(record)
    if (duplicate) return { ...candidate, status: 'skip', reason: 'Same record as row ' + duplicate + '.' }
    seen.set(record, line)
    const reason = blocked.get(id)
    if (reason) return { ...candidate, status: 'skip', reason }
    const first = pending.get(id)
    const group = books.get(id)
    // Keep the original mapper conservative for anonymous, imprecise repeats.
    if ((first || group) && !candidate.source && !format && !candidate.recordId && !rating && finishDate(candidate)?.length !== 10) {
      return { ...candidate, status: 'skip', reason: (first ? 'Same title and author as row ' + first + '.' : 'Already in your catalog.') +
        ' Enter a source name to review matches.' }
    }
    if (group) return { ...candidate, status: 'match', ...suggest(candidate, group) }
    if (first) return { ...candidate, status: 'match', reason: 'Same title and author as row ' + first + '.',
      choices: [{ label: 'Reread of row ' + first, afterLine: first }, { label: 'Different work' }] }
    pending.set(id, line)
    return { ...candidate, status: 'add' }
  })

  // Two distinct records from the same log could be genuine same-day
  // rereads. Don't automatically fold both into a single saved read.
  const automatic = new Map<string, ReviewedRow>()
  for (const row of rows) {
    const choice = row.defaultChoice === undefined ? undefined : row.choices?.[row.defaultChoice]
    if (!choice?.readId) continue
    const id = JSON.stringify([choice.workId, choice.readId])
    const previous = automatic.get(id)
    if (previous) {
      previous.defaultChoice = row.defaultChoice = undefined
      previous.reason = row.reason = 'Multiple rows match this read. Review each one separately.'
    } else automatic.set(id, row)
  }
  return rows
}
