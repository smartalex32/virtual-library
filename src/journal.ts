import type { CatalogBook } from './catalog'
import { checkDate, dateLabel, editionLabel, historyOf, ReadingError } from './reading'

export type Attachment = 'work' | `edition:${string}` | `read:${string}`
export const referenceKinds = ['Page', 'Chapter', 'Ebook location', 'Percentage', 'Timestamp', 'Custom', 'Unknown'] as const
export type Passage = { kind: typeof referenceKinds[number]; value: string }
export type Note = { target: Attachment; text: string; eventDate: string | null; passage?: Passage }
export type JournalEntry = Note & { id: string; createdAt: string; modifiedAt: string }

export function passageLabel({ kind, value }: Passage) {
  switch (kind) {
    case 'Unknown': return 'Location unknown'
    case 'Percentage': return value + '%'
    case 'Custom': return value
    default: return kind + ' ' + value
  }
}

function validatePassage(passage: Passage, target: Attachment) {
  if (!target.startsWith('edition:')) throw new ReadingError('Choose the edition this quotation comes from.')
  if (!passage || !referenceKinds.includes(passage.kind) || typeof passage.value !== 'string') {
    throw new ReadingError('Invalid passage reference.')
  }
  const { kind, value } = passage
  if (kind === 'Unknown' ? value !== '' : !value.trim()) {
    throw new ReadingError('Enter a reference or choose Unknown.')
  }
  if (kind === 'Percentage' && (!/^\d+(?:\.\d+)?$/.test(value) || Number(value) > 100)) {
    throw new ReadingError('Enter a percentage from 0 to 100.')
  }
  if (kind === 'Timestamp' && !/^\d+:(?:[0-5]\d:)?[0-5]\d$/.test(value)) {
    throw new ReadingError('Enter minutes and seconds or hours, minutes and seconds, like 12:30 or 1:12:30.')
  }
}

export function attachments(book: CatalogBook) {
  const options = new Map<Attachment, string>([['work', 'Whole work']])
  if (book.completed) {
    const { editions, reads } = historyOf(book)
    for (const edition of editions) options.set(`edition:${edition.id}`, 'Edition · ' + editionLabel(edition))
    reads.forEach((read, i) => {
      const date = read.finished ? ' · ' + dateLabel(read.finished) : ''
      options.set(`read:${read.id}`, 'Read ' + (i + 1) + date)
    })
  }
  for (const [i, attempt] of (book.attempts ?? []).entries()) {
    if (attempt.state !== 'planned') {
      options.set(`read:${attempt.id}`, attempt.state === 'reading' ? 'Current read' : 'Abandoned read ' + (i + 1))
    }
  }
  return options
}

function timestamp(value: string) {
  return typeof value === 'string' && new Date(value).toJSON() === value
}

export function validateJournal(book: CatalogBook) {
  if (book.journal === undefined) return
  if (!Array.isArray(book.journal)) throw new ReadingError('Invalid journal.')
  const targets = attachments(book)
  const ids = new Set<string>()
  for (const entry of book.journal) {
    if (!entry || typeof entry.id !== 'string' || !entry.id.trim() || ids.has(entry.id) ||
        !timestamp(entry.createdAt) || !timestamp(entry.modifiedAt)) throw new ReadingError('Invalid journal entry.')
    ids.add(entry.id)
    if (!targets.has(entry.target)) throw new ReadingError('A journal entry needs this edition or read.')
    if (entry.passage !== undefined) validatePassage(entry.passage, entry.target)
    if (typeof entry.text !== 'string' || !entry.text.trim()) {
      throw new ReadingError(entry.passage ? 'Enter a quotation before saving.' : 'Write a note before saving.')
    }
    checkDate(entry.eventDate, 'Enter a valid date.')
  }
}

export function writeNote(book: CatalogBook, previous: JournalEntry | null, note: Note) {
  const journal = book.journal ??= []
  const now = new Date().toISOString()
  const { text, eventDate, target, passage } = note
  const fields = { text, eventDate, target, ...(passage !== undefined && { passage }) }
  if (!previous) {
    journal.push({ id: crypto.randomUUID(), createdAt: now, modifiedAt: now, ...fields })
    return
  }
  const saved = journal.find(entry => entry.id === previous.id)
  if (!saved || saved.modifiedAt !== previous.modifiedAt || saved.text !== previous.text ||
      saved.eventDate !== previous.eventDate || saved.target !== previous.target ||
      saved.passage?.kind !== previous.passage?.kind || saved.passage?.value !== previous.passage?.value) {
    throw new ReadingError('This note changed in another tab. Copy your text before reloading.')
  }
  if (saved.passage && passage === undefined) throw new ReadingError('Keep the quotation’s passage reference.')
  Object.assign(saved, fields, { modifiedAt: now })
}
