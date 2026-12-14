import { latestScore, nativeScore, protectedRating, ratingState, resolveRating, sourceKey } from './importRatings'
import type { CompletedBook } from './catalog'
import {
  editionLabel, evidence, historyOf, ReadingError,
  type Edition, type ImportRecord, type Read, type ReadingHistory,
} from './reading'

export type Candidate = Omit<ImportRecord, 'batchId'>

function normalize(value = '') {
  return value.normalize('NFKC').trim().toUpperCase().replace(/\s+/g, ' ')
}

export function workKey({ title, author }: { title: string; author: string }) {
  return JSON.stringify([normalize(title), normalize(author)])
}

export function finishDate(record: Candidate) {
  const date = record.finished?.trim()
  return !date || /^unknown$/i.test(date) ? null : date
}

// A source ID survives reordering. Without one, use bibliographic and
// completion evidence, never the line number or a mutable score.
export function recordKey(row: Candidate) {
  const source = sourceKey(row.source)
  // Both Audible exports are snapshots of the same item, even if its
  // listening status changes or the export spells the title differently.
  if (row.audible) return JSON.stringify([source, 'asin', row.edition])
  if (row.storygraph) {
    const { uid, status } = row.storygraph
    return JSON.stringify([source, 'export', uid || [workKey(row), row.format], status === 'read', finishDate(row)])
  }
  return JSON.stringify(row.recordId ? [source, row.recordId.trim()] :
    [source, workKey(row), row.format, normalize(row.edition), finishDate(row)])
}

export function sameEdition(record: Candidate, edition: EditionDetails) {
  return record.format === edition.format && normalize(record.edition) === normalize(edition.name)
}

// A saved source record. The date and edition are its own, which may differ
// from the read's displayed finish date and editions.
export type SourceRecord = { name: string; finished: string | null; edition: string }

export type SavedRead = {
  finished: string | null
  editions: string
  rating: string | null
  sources: SourceRecord[]
  // The retained record that supports the match when its date differs from
  // the displayed finish date.
  matched?: SourceRecord
}

export type Choice = {
  label: string
  read?: SavedRead
  workId?: string
  readId?: string
  afterLine?: number
  linkSelection?: number
}

type EditionDetails = Pick<Edition, 'format' | 'name'>

function sourceEditions(record: Candidate): EditionDetails[] {
  return record.format ? [{ format: record.format, name: record.edition ?? '' }] : []
}

function compare(row: Candidate, date: string | null, editions: EditionDetails[]) {
  const finished = finishDate(row)
  if (finished?.length !== 10 || date?.length !== 10) return 'uncertain'
  const days = Math.abs(Date.parse(finished) - Date.parse(date)) / 86400000
  if (days > 3) return 'reread'
  if (row.edition && editions.some(e => sameEdition(row, e))) return days ? 'near' : 'exact'
  if (!days && row.format && editions.length && !editions.some(e => e.format === row.format)) return 'mixed'
  return 'uncertain'
}

// Keep each source's date paired with its own edition. A linked audio
// edition, for instance, didn't necessarily finish on the print date.
function compareRead(row: Candidate, read: Read, editions: Edition[]) {
  const records = evidence(read)
  const results = records.map(record => compare(row, finishDate(record), sourceEditions(record)))
  const base = editions.filter(e => !read.linkedEditionIds?.includes(e.id))
  const shown = compare(row, read.finished, base)
  // Name the supporting record only if the displayed date didn't match.
  const support = (kind: typeof shown) => shown === kind ? undefined : records[results.indexOf(kind)]
  results.push(shown)
  if (results.includes('exact')) {
    const repeated = records.some(r => normalize(r.source ?? 'CSV') === normalize(row.source ?? 'CSV'))
    return { kind: repeated ? 'same-source' : 'exact', record: support('exact') }
  }
  if (results.includes('near')) return { kind: 'near', record: support('near') }
  if (results.includes('mixed')) return { kind: 'mixed' }
  return { kind: results.every(kind => kind === 'reread') ? 'reread' : 'uncertain' }
}

function sourceRecord(record: Candidate): SourceRecord {
  return { name: record.source ?? 'CSV', finished: finishDate(record),
    edition: [record.format, record.edition].filter(Boolean).join(' · ') }
}

export function suggestInFile(row: Candidate, targets: (Candidate & { selectionId: number })[]) {
  const first = targets[0]
  const kind = compare(row, finishDate(first), sourceEditions(first))
  const earlier = 'row ' + first.line
  const multiple = Number(first.storygraph?.count) > 1
  const reason = multiple ? 'Several reads in ' + earlier + '. Choose the finish date to link or keep this separate.'
    : kind === 'mixed' ? 'Same day, different formats. One mixed-format read with ' + earlier + '?'
    : kind === 'near' ? 'Same edition within three days of ' + earlier + '. Possibly the same read.'
    : 'Same title and author as ' + earlier + '.'
  // Within one source, even identical dates require a choice.
  return { reason, choices: [
    { label: 'Reread of ' + earlier, afterLine: first.line },
    { label: 'Different work' },
    ...targets.map(target => ({
      label: 'Link to ' + (multiple ? target.finished : earlier),
      afterLine: first.line, linkSelection: target.selectionId,
    })),
  ] }
}

export function suggest(row: Candidate, books: CompletedBook[]) {
  const choices: Choice[] = []
  const matches = []
  for (const [index, book] of books.entries()) {
    const history = historyOf(book)
    const prefix = books.length > 1 ? 'Book ' + (index + 1) + ' · ' : ''
    for (const [i, read] of history.reads.entries()) {
      const used = history.editions.filter(e => read.editionIds.includes(e.id))
      const label = prefix + 'Read ' + (i + 1)
      const { kind, record } = compareRead(row, read, used)
      const saved: SavedRead = {
        finished: read.finished, editions: used.map(editionLabel).join(' + '),
        rating: read.rating != null ? read.rating + ' / 5' : null,
        sources: evidence(read).map(sourceRecord),
        ...record && { matched: sourceRecord(record) },
      }
      const choice = choices.push({ label, read: saved, workId: book.id, readId: read.id }) - 1
      matches.push({ choice, kind, record })
    }
    choices.push({ label: prefix + 'Separate reread', workId: book.id })
  }
  choices.push({ label: 'Different work' })
  const exact = matches.filter(m => m.kind === 'exact')
  if (books.length === 1 && exact.length === 1 && !matches.some(m => m.kind === 'same-source')) {
    const { record } = exact[0]
    const reason = record ? 'Same edition and date as the ' + (record.source ?? 'CSV') + ' record (' + finishDate(record) + '). Link without adding a completion.'
      : 'Same edition and date. Link without adding a completion.'
    return { choices, defaultChoice: exact[0].choice, reason }
  }
  if (books.length === 1 && matches.every(m => m.kind === 'reread')) {
    return { choices, defaultChoice: choices.length - 2, reason: 'Dates are more than three days apart. Count a separate reread.' }
  }
  const suggestion = matches.find(m => m.kind === 'near' || m.kind === 'mixed')
  const reason = exact.length || books.length > 1 ? 'Several possible matches. Choose a read or keep this separate.'
    : suggestion?.kind === 'near' ? 'Same edition within three days. Possibly the same as read ' + (suggestion.choice + 1) + '.'
    : suggestion?.kind === 'mixed' ? 'Same day, different formats. Was read ' + (suggestion.choice + 1) + ' a mixed-format read?'
    : 'The details are inconclusive. Choose a read or keep this separate.'
  return { choices, reason, defaultChoice: undefined }
}

function useEdition(history: ReadingHistory, row: Candidate) {
  if (!row.format) return
  const existing = history.editions.find(e => sameEdition(row, e))
  if (existing) return existing.id
  const edition = { id: crypto.randomUUID(), imported: true, format: row.format, name: row.edition?.trim() ?? '' }
  history.editions.push(edition)
  return edition.id
}

export function importRead(history: ReadingHistory, record: ImportRecord, readId?: string) {
  const editionId = useEdition(history, record)
  if (readId !== undefined) {
    const read = history.reads.find(r => r.id === readId)!
    read.links ??= []
    read.links.push(record)
    if (editionId && !read.editionIds.includes(editionId)) {
      read.editionIds.push(editionId)
      read.linkedEditionIds ??= []
      read.linkedEditionIds.push(editionId)
    }
    return
  }
  const read: Read = {
    id: crypto.randomUUID(), started: record.storygraph?.started ?? null, finished: finishDate(record),
    editionIds: editionId ? [editionId] : [], csv: record,
  }
  const score = nativeScore(latestScore(record))
  if (score !== null) read.rating = score
  if (record.ratingChanges) read.ratingOverride = false
  history.reads.push(read)
}

export type Separation = { readId: string; link?: number; as: 'reread' | 'work' }

// Detach a single association, or move a whole imported reread (including
// reader corrections and any later associations) to its own work.
export function separate(history: ReadingHistory, action: Separation) {
  const index = history.reads.findIndex(read => read.id === action.readId)
  const read = history.reads[index]
  const target: ReadingHistory = { reads: [], editions: [] }
  if (action.link === undefined) {
    if (index < 1 || !read.csv || action.as !== 'work') throw new ReadingError('Choose an imported reread.')
    history.reads.splice(index, 1)
    target.reads.push(read)
    target.editions = history.editions.filter(e => read.editionIds.includes(e.id))
    return { record: read.csv, history: target }
  }
  const links = read?.links
  const record = links?.[action.link]
  if (!links || !record || !Number.isInteger(action.link)) throw new ReadingError('Choose a linked source.')
  const override = protectedRating(read)
  links.splice(action.link, 1)
  if (read.preferredSource && !evidence(read).some(r => (r.source ?? 'CSV') === read.preferredSource)) {
    delete read.preferredSource
  }
  if (!override) {
    const state = ratingState(read)
    // A detached source can no longer support the fallback score.
    const supported = state.scores.some(score => nativeScore(score) === state.current)
    read.rating = resolveRating({ ...state, override, current: supported ? state.current : null }).score
    read.ratingOverride = false
  }
  const edition = history.editions.find(e => sameEdition(record, e))
  if (edition && read.linkedEditionIds?.includes(edition.id) && !links.some(r => sameEdition(r, edition))) {
    read.editionIds = read.editionIds.filter(id => id !== edition.id)
    read.linkedEditionIds = read.linkedEditionIds.filter(id => id !== edition.id)
  }
  if (action.as === 'reread') {
    importRead(history, record)
    return
  }
  importRead(target, record)
  return { record, history: target }
}
