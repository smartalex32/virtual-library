import type { CatalogBook } from './catalog'
import { checkDate, dateLabel, editionLabel, historyOf, ReadingError } from './reading'

export type Attachment = 'work' | `edition:${string}` | `read:${string}`
export type Note = { target: Attachment; text: string; eventDate: string | null }
export type JournalEntry = Note & { id: string; createdAt: string; modifiedAt: string }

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
    if (typeof entry.text !== 'string' || !entry.text.trim()) throw new ReadingError('Write a note before saving.')
    checkDate(entry.eventDate, 'Enter a valid date.')
  }
}

export function writeNote(book: CatalogBook, previous: JournalEntry | null, note: Note) {
  const journal = book.journal ??= []
  const now = new Date().toISOString()
  const { text, eventDate, target } = note
  if (!previous) {
    journal.push({ id: crypto.randomUUID(), createdAt: now, modifiedAt: now, text, eventDate, target })
    return
  }
  const saved = journal.find(entry => entry.id === previous.id)
  if (!saved || saved.modifiedAt !== previous.modifiedAt || saved.text !== previous.text ||
      saved.eventDate !== previous.eventDate || saved.target !== previous.target) {
    throw new ReadingError('This note changed in another tab. Copy your text before reloading.')
  }
  Object.assign(saved, { text, eventDate, target, modifiedAt: now })
}
