import { audibleColumns } from './audible'
import { storyGraphColumns } from './storygraph'
import { goodreadsColumns } from './goodreads'
import { latestScore, ratingState, resolveRating, sourceKey, type RatingState } from './importRatings'
import { finishDate, recordKey, suggest, suggestInFile, workKey, type Candidate, type Choice } from './reconcile'
import type { CompletedBook, GuestLibrary } from './catalog'
import { checkDate, listState, evidence, formats, historyOf, ReadingError, type Read } from './reading'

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
export type Csv = { headers: string[]; records: RecordRow[] }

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
    } else if (char === '"' && value === '=' && /^(isbn(13)?|book id)$/i.test(records[0]?.cells[row.cells.length]?.trim() ?? '')) {
      // Some exports leave the spreadsheet wrapper outside CSV quoting.
      const wrapper = /^"([0-9Xx]*)"(?=,|\n|$)/.exec(source.slice(i))
      if (wrapper) {
        value += wrapper[0]
        i += wrapper[0].length - 1
      } else row.error = 'Unexpected identifier quoting.'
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

export type CsvMapping = Mapping | 'goodreads' | 'storygraph' | 'audible'
// A StoryGraph line can offer several independently selectable reads.
type Entry = Candidate & { selectionId: number }
export type ReviewedRow = Entry & {
  status: 'list' | 'add' | 'skip' | 'error' | 'match' | 'update'
  update?: {
    workId: string
    readId: string
    readNumber: number
    finished: string | null
    index: number
    state: RatingState
  }
  reason?: string
  choices?: Choice[]
  defaultChoice?: number
  imported?: boolean
}

function mappedColumns(headers: string[], mapping: Mapping) {
  const { title, author, finished, source, ...extra } = mapping
  const columns = [title, author, ...(finished === null ? [] : [finished]), ...Object.values(extra).filter(i => i !== undefined)]
  if (columns.some(i => !Number.isInteger(i) || !headers[i]) || new Set(columns).size !== columns.length) {
    throw new ReadingError('Choose a different column for each field.')
  }
  if (extra.edition !== undefined && extra.format === undefined) throw new ReadingError('Map the format for each edition.')
  if (extra.scale !== undefined && extra.rating === undefined) throw new ReadingError('Map the rating for this scale.')
  return function mappedRow(line: number, cells: string[]) {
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
    const error = (medium || candidate.edition) && !format ? 'Use Print, Ebook or Audiobook for the format.'
      : rating && !candidate.scale ? 'Missing rating scale.' : undefined
    return { candidate, error }
  }
}

export function mapCsv({ headers, records }: Csv, mapping: CsvMapping) {
  const mappedRow = mapping === 'audible' ? audibleColumns(headers)
    : mapping === 'storygraph' ? storyGraphColumns(headers)
    : mapping === 'goodreads' ? goodreadsColumns(headers) : mappedColumns(headers, mapping)
  return records.flatMap(({ line, cells, error }) => {
    const result = mappedRow(line, cells)
    const items: { candidate: Candidate; error?: string }[] = Array.isArray(result) ? result : [result]
    if (!error && cells.length !== headers.length) error = `Expected ${headers.length} columns, found ${cells.length}.`
    return error ? [{ candidate: items[0].candidate, error }] : items
  })
}

export function reviewCsv({ headers, records }: Csv, mapping: CsvMapping, library: GuestLibrary,
  entries = mapCsv({ headers, records }, mapping)) {
  const hasRatings = mapping === 'storygraph' || (mapping === 'goodreads'
    ? headers.some(h => h.toLowerCase() === 'my rating') : typeof mapping !== 'string' && mapping.rating !== undefined)
  const source = typeof mapping === 'string'
    ? { storygraph: 'StoryGraph', goodreads: 'Goodreads', audible: 'Audible' }[mapping] : mapping.source
  const books = new Map<string, CompletedBook[]>()
  const blocked = new Map<string, string>()
  const log = sourceKey(source?.trim() || undefined)
  const imported = new Map<string, { book: CompletedBook; read: Read; readNumber: number; index: number }>()
  const missing = new Map<string, Candidate>()
  const listed = new Map<string, Candidate>()
  for (const book of [...library.books, ...(library.unfinished ?? [])]) {
    const record = book.listSource
    if (record && sourceKey(record.source) === log) {
      listed.set(recordKey(record), record)
      missing.set(recordKey(record), record)
    }
  }
  for (const book of library.books) {
    const id = workKey(book)
    const group = books.get(id) ?? []
    group.push(book)
    books.set(id, group)
    for (const part of book.display?.omnibus?.works ?? []) {
      blocked.set(workKey({ title: part.title, author: book.author }), 'Already listed in a collection volume.')
    }
    for (const [i, read] of historyOf(book).reads.entries()) {
      for (const [index, record] of evidence(read).entries()) {
        if (sourceKey(record.source) !== log) continue
        const key = recordKey(record)
        imported.set(key, { book, read, readNumber: i + 1, index })
        missing.set(key, { ...record, ...latestScore(record) })
      }
    }
  }
  const journals = new Map<string, Choice[]>()
  for (const book of library.unfinished ?? []) {
    const id = workKey(book)
    if (book.attempts.length) blocked.set(id, 'Already on your reading list. Finish it there.')
    else {
      const options = journals.get(id) ?? []
      const count = book.journal?.filter(entry => !entry.deletedAt).length ?? 0
      const label = 'Journal ' + (options.length + 1) + ' · ' + count + (count === 1 ? ' entry' : ' entries')
      options.push({ label, workId: book.id })
      journals.set(id, options)
    }
  }
  // Look across the whole file before offering a change. A later row may
  // contradict the first one even when one matches the saved score exactly.
  const seen = new Map<string, Candidate>()
  const conflicts = new Set<string>()
  if (entries.length > 500) throw new ReadingError('Choose up to 500 entries including rereads.')
  let next = records.at(-1)!.line
  const parsed = entries.map(({ candidate: item, error }) => {
    const candidate = { ...item, selectionId: (item.storygraph?.ordinal ?? 1) > 1 ? ++next : item.line }
    if (!error && !candidate.title.trim()) error = 'Missing title.'
    if (!error && !candidate.author.trim()) error = 'Missing author.'
    if (!error) {
      try { checkDate(finishDate(candidate)) }
      catch { error = 'Invalid finish date. Use YYYY‑MM‑DD, YYYY‑MM, YYYY or ~YYYY.' }
    }
    const record = recordKey(candidate)
    missing.delete(record)
    if (!error) {
      const first = seen.get(record)
      if (!first) seen.set(record, candidate)
      else if (first.rating !== candidate.rating || first.scale !== candidate.scale || workKey(first) !== workKey(candidate) ||
          first.audible?.marked !== candidate.audible?.marked || first.audible?.purchased !== candidate.audible?.purchased ||
          (candidate.storygraph && (first.storygraph?.status !== candidate.storygraph.status ||
            first.storygraph.started !== candidate.storygraph.started || first.storygraph.binding !== candidate.storygraph.binding)) ||
          (mapping === 'goodreads' && (first.finished !== candidate.finished || first.goodreads?.shelf !== candidate.goodreads?.shelf ||
            first.goodreads?.isbn !== candidate.goodreads?.isbn || first.goodreads?.isbn13 !== candidate.goodreads?.isbn13))) {
        conflicts.add(record)
      }
    }
    return { candidate, record, error }
  })

  const completions = new Set(parsed.filter(({ candidate, error, record }) =>
    !error && !conflicts.has(record) && (candidate.goodreads?.shelf ?? candidate.storygraph?.status) === 'read').map(({ candidate }) => workKey(candidate)))
  const pending = new Map<string, Entry[]>()
  const rows = parsed.map<ReviewedRow>(({ candidate, record, error }) => {
    if (error) return { ...candidate, status: 'error', reason: error }
    const { line, format, rating } = candidate
    const id = workKey(candidate)
    const saved = imported.get(record)
    if (conflicts.has(record)) {
      const kept = saved ? ' Your rating stays ' + (saved.read.rating == null ? 'unrated.' : saved.read.rating + ' / 5.') : ''
      return { ...candidate, status: 'error',
        reason: 'Conflicting rows for one record.' + kept + ' Keep one version in the file and try again.' }
    }
    const firstLine = seen.get(record)!.line
    if (line !== firstLine) return { ...candidate, status: 'skip', reason: 'Same record as row ' + firstLine + '.' }
    const priorList = listed.get(record)
    const state = listState(candidate)
    if (priorList || (saved && state)) {
      const prior = priorList ?? evidence(saved!.read)[saved!.index]
      if (workKey(prior) !== id) return { ...candidate, status: 'error', reason: 'This record ID belongs to another book.' }
      return { ...candidate, status: 'skip', imported: prior.goodreads?.shelf === candidate.goodreads?.shelf &&
        prior.storygraph?.status === candidate.storygraph?.status,
        reason: 'Already in your catalog. Manage progress in Reading history.' }
    }
    if (saved) {
      const { book, read, readNumber, index } = saved
      const original = evidence(read)[index]
      if (workKey(original) !== id) {
        return { ...candidate, status: 'error', reason: 'This record ID belongs to another book. Check the source and ID.' }
      }
      const prior = latestScore(original)
      // Earlier reads have no score column of their own. A new reread
      // must never propose erasing the previous last read's rating.
      const ratedRow = !candidate.storygraph || candidate.storygraph.ordinal === Number(candidate.storygraph.count)
      if (ratedRow && hasRatings && (prior.rating !== rating || prior.scale !== candidate.scale)) {
        return { ...candidate, status: 'update', update: {
          workId: book.id, readId: read.id, readNumber, finished: read.finished, index, state: ratingState(read),
        } }
      }
      return { ...candidate, status: 'skip', imported: true,
        reason: ratingState(read).override
          ? 'Already imported. Your rating stays ' + (read.rating == null ? 'unrated.' : read.rating + ' / 5.')
          : 'Already imported. Your saved details will stay unchanged.' }
    }
    const reason = blocked.get(id)
    if (reason) return { ...candidate, status: 'skip', reason }
    const targets = pending.get(id) ?? []
    const first = targets[0]
    const group = books.get(id)
    const local = journals.get(id)
    if (state) {
      if (first || group || completions.has(id)) return { ...candidate, status: 'skip',
        reason: 'Already in your catalog or listed elsewhere in this file. Check your reading history.' }
      pending.set(id, [candidate])
      if (!local) return { ...candidate, status: 'list' }
    }
    if (local) {
      // Picking a journal chooses the work. Another row can still describe
      // the very same reading experience, including one in another format.
      const match = group ? suggest(candidate, group).choices.slice(0, -1) : []
      const earlier = first && first.line !== line ? suggestInFile(candidate, targets) : undefined
      if (!state && !earlier) {
        targets.push(candidate)
        pending.set(id, targets)
      }
      const links = earlier?.choices.filter(choice => 'linkSelection' in choice) ?? []
      const reason = group ? 'A completed book and a book journal match.' : 'A book journal has this title and author.'
      return { ...candidate, status: 'match', reason: reason + ' ' + (earlier?.reason ?? 'Choose where to save this record.'),
        choices: [...match, ...local, { label: 'Different work' }, ...links] }
    }
    // Keep the original mapper conservative for anonymous, imprecise repeats.
    if ((first || group) && !candidate.source && !format && !candidate.recordId && !rating && finishDate(candidate)?.length !== 10) {
      return { ...candidate, status: 'skip', reason: (first ? 'Same title and author as row ' + first.line + '.' : 'Already in your catalog.') +
        ' Enter a source name to review matches.' }
    }
    if (group) return { ...candidate, status: 'match', ...suggest(candidate, group) }
    if (first && first.line !== line) return { ...candidate, status: 'match', ...suggestInFile(candidate, targets) }
    targets.push(candidate)
    pending.set(id, targets)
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
  return { rows, missing: [...missing.values()] }
}

// A file can revise several records for one read. Preview the same combined
// result for each selected row, regardless of their order in the file.
export function proposedRating(row: ReviewedRow, selected: ReviewedRow[], decisions: Record<number, number>) {
  const { state, workId, readId } = row.update!
  const scores = state.scores.slice()
  for (const item of new Set([...selected, row])) {
    const index = decisions[item.selectionId] ?? item.defaultChoice
    const target = item.update ?? (index === undefined ? undefined : item.choices?.[index])
    if (target?.workId !== workId || target.readId !== readId) continue
    const { rating, scale } = item
    if (item.update) scores[item.update.index] = { ...scores[item.update.index], rating, scale }
    else scores.push({ source: item.source ?? 'CSV', rating, scale })
  }
  return resolveRating({ ...state, scores })
}
