import type { MemoryPhoto } from './photo'
import type { CatalogBook } from './catalog'
import { checkDate, dateLabel, editionLabel, historyOf, ReadingError, validateEditions } from './reading'

export type Attachment = 'work' | `edition:${string}` | `read:${string}`
export const referenceKinds = ['Page', 'Chapter', 'Ebook location', 'Percentage', 'Timestamp', 'Custom', 'Unknown'] as const
export type Passage = { kind: typeof referenceKinds[number]; value: string }
export type Writing = 'Review' | 'Reflection'
export type Note = { writing?: Writing; target: Attachment; text: string; eventDate: string | null; passage?: Passage }
export type Revision = Note & { modifiedAt: string }
export type JournalEntry = Revision & {
  id: string
  createdAt: string
  tags?: string[]
  excludeAnniversaries?: boolean
  photo?: MemoryPhoto
  revisions?: Revision[]
  deletedAt?: string
}

export function expiresAt(deletedAt: string) {
  return Date.parse(deletedAt) + 30 * 24 * 60 * 60 * 1000
}

export function expireTrash(book: CatalogBook) {
  if (!book.journal?.some(entry => entry.deletedAt)) return false
  const now = Date.now()
  const kept = book.journal.filter(entry => !entry.deletedAt || expiresAt(entry.deletedAt) > now)
  if (kept.length === book.journal.length) return false
  book.journal = kept
  return true
}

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

export function journalEditions(book: CatalogBook) {
  return book.completed ? historyOf(book).editions : book.journalEditions ?? []
}

export function attachments(book: CatalogBook) {
  const options = new Map<Attachment, string>([['work', 'Whole work']])
  for (const edition of journalEditions(book)) options.set(`edition:${edition.id}`, 'Edition · ' + editionLabel(edition))
  for (const read of book.journalReads ?? []) options.set(`read:${read.id}`, read.label + ' · Journal only')
  if (book.completed) {
    historyOf(book).reads.forEach((read, i) => {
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
  if ([book.favorite, book.excludeAnniversaries].some(flag => flag !== undefined && typeof flag !== 'boolean')) {
    throw new ReadingError('Invalid book preferences.')
  }
  if ('journalEditions' in book) {
    if (book.completed || !Array.isArray(book.journalEditions) || book.journalEditions.some(e => e?.imported) ||
        (!book.attempts.length && (book.listSource || !Array.isArray(book.journal)))) {
      throw new ReadingError('Invalid local editions.')
    }
    validateEditions(book.journalEditions)
  }
  if (book.journalReads !== undefined) {
    const used = new Set((book.attempts ?? []).map(attempt => attempt.id))
    if (book.completed) for (const read of historyOf(book).reads) used.add(read.id)
    if (!Array.isArray(book.journalReads)) throw new ReadingError('Invalid journal reads.')
    for (const read of book.journalReads) {
      if (!read || typeof read.id !== 'string' || !read.id.trim() || used.has(read.id) ||
          typeof read.label !== 'string' || !read.label.trim()) throw new ReadingError('Invalid journal read.')
      used.add(read.id)
    }
  }
  if (book.journal === undefined) return
  if (!Array.isArray(book.journal)) throw new ReadingError('Invalid journal.')
  const targets = attachments(book)
  const ids = new Set<string>()
  for (const entry of book.journal) {
    if (!entry || typeof entry.id !== 'string' || !entry.id.trim() || ids.has(entry.id) ||
        !timestamp(entry.createdAt) || !timestamp(entry.modifiedAt)) throw new ReadingError('Invalid journal entry.')
    ids.add(entry.id)
    if (entry.excludeAnniversaries !== undefined && typeof entry.excludeAnniversaries !== 'boolean' ||
        entry.tags !== undefined && (!Array.isArray(entry.tags) ||
          entry.tags.some(tag => typeof tag !== 'string' || !tag.trim() || tag.includes(',') || tag !== tag.trim()) ||
          new Set(entry.tags.map(tagKey)).size !== entry.tags.length)) {
      throw new ReadingError('Invalid journal preferences.')
    }
    if (entry.photo !== undefined && (!entry.photo || !(entry.photo.original instanceof Blob) ||
        typeof entry.photo.caption !== 'string' || !entry.photo.caption.trim() ||
        typeof entry.photo.inserted !== 'boolean')) throw new ReadingError('Enter a caption for your photo.')
    if (entry.deletedAt !== undefined && (!timestamp(entry.deletedAt) || !new Date(expiresAt(entry.deletedAt)).toJSON()) ||
        entry.revisions !== undefined && !Array.isArray(entry.revisions)) {
      throw new ReadingError('Invalid journal history.')
    }
    for (const version of [entry, ...(entry.revisions ?? [])]) {
      if (!version || !timestamp(version.modifiedAt) || version.writing !== entry.writing ||
          version.writing !== undefined && !['Review', 'Reflection'].includes(version.writing) ||
          !!version.passage !== !!entry.passage || version.writing && version.passage) {
        throw new ReadingError('Invalid journal revision.')
      }
      if (!targets.has(version.target)) throw new ReadingError('A journal entry needs this edition or read.')
      if (version.passage !== undefined) validatePassage(version.passage, version.target)
      if (typeof version.text !== 'string' || !version.text.trim()) {
        throw new ReadingError(version.passage ? 'Enter a quotation before saving.' : 'Write a note before saving.')
      }
      checkDate(version.eventDate, 'Enter a valid date.')
    }
  }
}

function fields({ text, eventDate, target, passage, writing }: Note): Note {
  return { text, eventDate, target, ...(passage !== undefined && { passage }), ...(writing !== undefined && { writing }) }
}

// Compare the complete snapshot under the catalog write lock. Two tabs can
// edit in the same millisecond, including a restore to identical text.
function current(book: CatalogBook, previous: JournalEntry) {
  const saved = book.journal?.find(entry => entry.id === previous.id)
  if (!saved || JSON.stringify(saved) !== JSON.stringify(previous)) {
    throw new ReadingError('This entry changed in another tab. Copy your text before reloading.')
  }
  return saved
}

export function writeNote(book: CatalogBook, previous: JournalEntry | null, note: Note) {
  const journal = book.journal ??= []
  const now = new Date().toISOString()
  const next = fields(note)
  if (!previous) {
    journal.push({ id: crypto.randomUUID(), createdAt: now, modifiedAt: now, ...next })
    return
  }
  const saved = current(book, previous)
  if (saved.deletedAt) throw new ReadingError('Recover this entry before editing it.')
  if (saved.writing !== note.writing || !!saved.passage !== !!note.passage) {
    throw new ReadingError('Keep the original entry type and passage reference.')
  }
  const before = fields(saved)
  if (JSON.stringify(before) === JSON.stringify(next)) return
  const revisions = saved.revisions ??= []
  revisions.push({ ...before, modifiedAt: saved.modifiedAt })
  Object.assign(saved, next, { modifiedAt: now })
}

export function tagKey(value: string) {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toUpperCase()
}

export function personalTags(tags: string[]) {
  const unique = new Map<string, string>()
  for (const tag of tags) {
    const key = tagKey(tag)
    if (key && !unique.has(key)) unique.set(key, tag.trim())
  }
  return [...unique.values()]
}

export type JournalAction = 'trash' | 'recover' | { restore: number }
  | { tags: string[] } | { excludeAnniversaries: boolean }
  | { attach: Blob; caption: string } | { insert: boolean }

export function changeEntry(book: CatalogBook, previous: JournalEntry, action: JournalAction) {
  const saved = current(book, previous)
  if (action === 'recover') {
    if (!saved.deletedAt || Date.now() >= expiresAt(saved.deletedAt)) throw new ReadingError('Recovery unavailable.')
    delete saved.deletedAt
  } else if (action === 'trash') {
    if (saved.deletedAt) throw new ReadingError('This entry is already in Trash.')
    saved.deletedAt = new Date().toISOString()
  } else if (saved.deletedAt) {
    throw new ReadingError('Recover this entry before editing it.')
  } else if ('tags' in action) {
    saved.tags = personalTags(action.tags)
  } else if ('excludeAnniversaries' in action) {
    saved.excludeAnniversaries = action.excludeAnniversaries
  } else if ('attach' in action || 'insert' in action) {
    if ('attach' in action) {
      if (saved.photo) throw new ReadingError('This entry already has a photo.')
      saved.photo = { original: action.attach, caption: action.caption.trim(), inserted: true }
    } else {
      if (!saved.photo) throw new ReadingError('Photo unavailable.')
      saved.photo.inserted = action.insert
    }
  } else {
    const version = saved.revisions?.[action.restore]
    if (!Number.isInteger(action.restore) || !version) throw new ReadingError('Revision unavailable.')
    writeNote(book, previous, version)
  }
}
