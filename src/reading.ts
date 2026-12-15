export const formats = ['Print', 'Ebook', 'Audiobook'] as const
export type Edition = { id: string; imported?: boolean; format: typeof formats[number]; name: string }

export function editionLabel(edition: Edition) {
  return edition.name ? edition.format + ' · ' + edition.name : edition.format
}

// A missing source denotes an import from the original three-column mapper.
export type ImportRecord = {
  batchId: string
  line: number
  title: string
  author: string
  finished: string | null
  source?: string
  recordId?: string
  audible?: { marked: boolean; purchased: string }
  storygraph?: {
    status: string; uid: string; binding: string; raw: string; started: string | null
    count: string; ordinal: number; last: string
  }
  goodreads?: { shelf: string; isbn?: string; isbn13?: string; rawDate: string }
  format?: Edition['format']
  edition?: string
  rating?: string
  scale?: string
  ratingChanges?: { batchId: string; line: number; rating?: string; scale?: string; previousScore?: number | null }[]
}

export function listState(record: Pick<ImportRecord, 'goodreads' | 'storygraph'>): Attempt['state'] | undefined {
  switch (record.goodreads?.shelf ?? record.storygraph?.status) {
    case 'currently-reading': return 'reading'
    case 'to-read': return 'planned'
    case 'did-not-finish': return 'abandoned'
  }
}

export function evidence(read: Read) {
  return [...(read.csv ? [read.csv] : []), ...(read.links ?? [])]
}

export type Contribution = { amount: number; estimated: boolean }

// Keep the reader's precision in the value. A tilde denotes an approximate year.
export type Read = {
  id: string
  editionIds: string[]
  started: string | null
  finished: string | null
  pages?: Contribution
  audioMinutes?: Contribution
  rating?: number | null
  ratingOverride?: boolean
  preferredSource?: string
  csv?: ImportRecord
  links?: ImportRecord[]
  // Only editions introduced by linking may be removed on separation.
  linkedEditionIds?: string[]
  // Keep ownership even if a promoted source happens to match a correction.
  startedOverride?: boolean
  finishedOverride?: boolean
  readerEditionIds?: string[]
  // Source text and scale stay verbatim, independent of the editable score.
  originalRatings?: { source: string; value: string; scale: string }[]
}
export type ReadingHistory = { editions: Edition[]; reads: Read[]; overallOverride?: number }

export function latestRatedRead(reads: Read[]) {
  // A partial date can overlap a more precise one. Rule out only reads
  // known to be earlier, then prefer the last recorded read among ties.
  const finish = (read: Read) => read.finished?.replace(/^~/, '') ?? ''
  let latest = ''
  for (const read of reads) {
    if (read.rating != null && finish(read) > latest) latest = finish(read)
  }
  for (let i = reads.length - 1; i >= 0; i--) {
    const read = reads[i]
    if (read.rating != null && latest.startsWith(finish(read))) return read
  }
}

export function overallRating(history: ReadingHistory) {
  return history.overallOverride ?? latestRatedRead(history.reads)?.rating ?? null
}

export function historyOf(book: { id: string; completed: true; readingHistory?: ReadingHistory }): ReadingHistory {
  // A quick entry (including an older save) already represents one completion.
  return book.readingHistory ?? {
    editions: [],
    reads: [{ id: book.id, editionIds: [], started: null, finished: null }],
  }
}

export class ReadingError extends Error {}

function checkRating(score: number) {
  if (typeof score !== 'number' || score < 0 || score > 5 || !Number.isInteger(score * 4)) {
    throw new ReadingError('Choose a rating from 0 to 5 in quarter stars.')
  }
}

export function dateLabel(value: string | null) {
  return value?.replace(/^~/, 'Around ') ?? 'Unknown'
}

export function checkDate(value: string | null,
  message = 'Enter a valid date like 2024-02-29, 2024-02, 2024 or ~2024. Leave unknown dates blank.') {
  if (value === null) return
  if (typeof value === 'string' && /^(?:~\d{4}|\d{4}(?:-(?:0[1-9]|1[0-2])(?:-\d{2})?)?)$/.test(value) &&
      !value.includes('0000') && (value.length !== 10 ||
        new Date(value).toJSON()?.slice(0, 10) === value)) return
  throw new ReadingError(message)
}

export function validateImportRecord(source: ImportRecord) {
  if (!source || !Number.isSafeInteger(source.line) || source.line < 2 ||
      [source.batchId, source.title, source.author].some(field => typeof field !== 'string' || !field.trim()) ||
      (source.finished !== null && typeof source.finished !== 'string') ||
      [source.source, source.recordId, source.edition, source.rating, source.scale].some(
        value => value !== undefined && (typeof value !== 'string' || !value.trim())) ||
      (source.format !== undefined && !formats.includes(source.format)) ||
      (source.edition && !source.format) || !!source.rating !== !!source.scale) {
    throw new ReadingError('Invalid CSV import record.')
  }
  if (source.ratingChanges !== undefined && (!Array.isArray(source.ratingChanges) ||
      source.ratingChanges.some(item => !item || typeof item.batchId !== 'string' || !item.batchId.trim() ||
        !Number.isSafeInteger(item.line) || item.line < 2 || !!item.rating !== !!item.scale ||
        [item.rating, item.scale].some(value => value !== undefined && (typeof value !== 'string' || !value.trim()))))) {
    throw new ReadingError('Invalid rating history.')
  }
  for (const change of source.ratingChanges ?? []) {
    if (change.previousScore != null) checkRating(change.previousScore)
  }
  if (source.audible !== undefined) {
    const data = source.audible
    if (source.source !== 'Audible' || source.format !== 'Audiobook' || !/^[A-Z0-9]{10}$/.test(source.edition ?? '') ||
        !data || typeof data.marked !== 'boolean' || typeof data.purchased !== 'string' || source.finished !== null) {
      throw new ReadingError('Invalid Audible record.')
    }
  }
  if (source.storygraph !== undefined) {
    const data = source.storygraph
    if (source.source !== 'StoryGraph' || !data || (data.status !== 'read' && !listState(source)) ||
        [data.uid, data.binding, data.raw, data.last, data.count].some(value => typeof value !== 'string') ||
        !Number.isSafeInteger(data.ordinal) || data.ordinal < 1 || data.ordinal > Math.max(1, Number(data.count)) ||
        !/^\d*$/.test(data.count) || (data.status === 'read') !== (Number(data.count) > 0)) {
      throw new ReadingError('Invalid StoryGraph record.')
    }
    checkDate(data.started)
    checkDate(source.finished)
  }
  if (source.goodreads !== undefined) {
    const data = source.goodreads
    if (source.source !== 'Goodreads' || !data || typeof data.shelf !== 'string' ||
        typeof data.rawDate !== 'string' || [data.isbn, data.isbn13].some(
          value => value !== undefined && (typeof value !== 'string' || !value.trim()))) {
      throw new ReadingError('Invalid Goodreads record.')
    }
    checkDate(source.finished)
  }
}

export function validateHistory(history: ReadingHistory) {
  if (history.overallOverride !== undefined) checkRating(history.overallOverride)
  if (!Array.isArray(history.reads) || !history.reads.length) {
    throw new ReadingError('Invalid reading history.')
  }
  const ids = validateEditions(history.editions)
  validateReads(history.reads, ids)
}

export function validateEditions(editions: Edition[]) {
  if (!Array.isArray(editions)) throw new ReadingError('Invalid editions.')
  const ids = new Set<string>()
  const labels = new Set<string>()
  for (const edition of editions) {
    const label = edition.format + ':' + edition.name
    if (typeof edition.id !== 'string' || !edition.id.trim() || ids.has(edition.id) ||
        (edition.imported !== undefined && typeof edition.imported !== 'boolean') ||
        !formats.includes(edition.format) || typeof edition.name !== 'string' ||
        edition.name.trim() !== edition.name || labels.has(label)) {
      throw new ReadingError('Choose a distinct edition name or select an existing edition.')
    }
    ids.add(edition.id)
    labels.add(label)
  }

  return ids
}

function validateReads(records: Read[], ids: Set<string>) {
  const reads = new Set<string>()
  for (const read of records) {
    if (typeof read.id !== 'string' || !read.id.trim() || reads.has(read.id) ||
        !Array.isArray(read.editionIds) || read.editionIds.some(id => !ids.has(id)) ||
        new Set(read.editionIds).size !== read.editionIds.length) {
      throw new ReadingError('Invalid reading experience.')
    }
    reads.add(read.id)
    for (const portion of [read.pages, read.audioMinutes]) {
      if (portion !== undefined && (!portion || !Number.isSafeInteger(portion.amount) ||
          portion.amount < 1 || typeof portion.estimated !== 'boolean')) {
        throw new ReadingError('Enter positive whole pages or minutes, or leave the amount blank.')
      }
    }
    if (read.rating != null) checkRating(read.rating)
    if (read.originalRatings !== undefined && (!Array.isArray(read.originalRatings) ||
        read.originalRatings.some(item => !item || [item.source, item.value, item.scale].some(
          field => typeof field !== 'string' || !field.trim())))) {
      throw new ReadingError('Invalid original rating.')
    }
    if ((read.links !== undefined && !Array.isArray(read.links)) ||
        (read.csv !== undefined && !read.csv) ||
        (read.linkedEditionIds !== undefined && (!Array.isArray(read.linkedEditionIds) ||
          read.linkedEditionIds.some(id => !read.editionIds.includes(id))))) {
      throw new ReadingError('Invalid import association.')
    }
    if ((read.readerEditionIds !== undefined && (!Array.isArray(read.readerEditionIds) ||
        read.readerEditionIds.some(id => !read.editionIds.includes(id)))) ||
        (read.startedOverride !== undefined && typeof read.startedOverride !== 'boolean') ||
        (read.finishedOverride !== undefined && typeof read.finishedOverride !== 'boolean')) {
      throw new ReadingError('Invalid reading correction.')
    }
    if ((read.ratingOverride !== undefined && typeof read.ratingOverride !== 'boolean') ||
        (read.preferredSource !== undefined && !evidence(read).some(r => (r.source ?? 'CSV') === read.preferredSource))) {
      throw new ReadingError('Invalid rating preference.')
    }
    for (const source of evidence(read)) {
      validateImportRecord(source)
    }
    checkDate(read.started)
    checkDate(read.finished)
    if (read.started && read.finished && !read.started.startsWith('~') && !read.finished.startsWith('~')) {
      const precision = Math.min(read.started.length, read.finished.length)
      if (read.started.slice(0, precision) > read.finished.slice(0, precision)) {
        throw new ReadingError('The finish date can’t be before the start date.')
      }
    }
  }
}

// Only confirmed reads enter ReadingHistory. An abandoned attempt keeps its
// last known progress when the reader starts again.
export type Attempt = { id: string; state: 'planned' | 'reading' | 'abandoned'; percent: number }
export type ReadingAction =
  | { type: 'start' }
  | { type: 'progress' | 'abandon' | 'finish'; percent: number }

export function validateAttempts(attempts: Attempt[], completed: boolean, reads: Read[], journalOnly = false) {
  const ids = new Set(reads.map(read => read.id))
  if (!Array.isArray(attempts) || (!completed && !journalOnly && !attempts.length)) throw new ReadingError('Invalid reading list.')
  for (const [index, attempt] of attempts.entries()) {
    if (!attempt || typeof attempt.id !== 'string' || !attempt.id.trim() || ids.has(attempt.id) ||
        !['planned', 'reading', 'abandoned'].includes(attempt.state) ||
        (attempt.state === 'planned' && (completed || attempts.length !== 1 || attempt.percent !== 0)) ||
        (attempt.state !== 'abandoned' && index !== attempts.length - 1) ||
        !Number.isInteger(attempt.percent) || attempt.percent < 0 || attempt.percent > 100) {
      throw new ReadingError('Invalid reading attempt or progress.')
    }
    ids.add(attempt.id)
  }
}

export function updateAttempts(attempts: Attempt[], action: ReadingAction) {
  const last = attempts.at(-1)
  if (action.type === 'start') {
    if (last?.state === 'reading') throw new ReadingError('Already reading this book.')
    if (last?.state === 'planned') last.state = 'reading'
    else attempts.push({ id: crypto.randomUUID(), state: 'reading', percent: 0 })
    return
  }
  if (last?.state !== 'reading') throw new ReadingError('Start reading first.')
  if (!Number.isInteger(action.percent) || action.percent < 0 || action.percent > 100) {
    throw new ReadingError('Enter a whole percentage from 0 to 100.')
  }
  switch (action.type) {
    case 'progress': last.percent = action.percent; return
    case 'abandon': last.state = 'abandoned'; last.percent = action.percent; return
    case 'finish': return attempts.pop()
    default: throw new ReadingError('Unknown reading action.')
  }
}
