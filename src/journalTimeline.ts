import type { CatalogBook, GuestLibrary } from './catalog'
import { attachments, expiresAt, personalTags, tagKey, type JournalEntry } from './journal'

export type JournalFilter = { text?: string; tag?: string; date?: string; favorites?: boolean; today?: boolean }

function anniversary(book: CatalogBook, entry: JournalEntry, today: Date) {
  if (book.excludeAnniversaries || entry.excludeAnniversaries || entry.eventDate?.length !== 10) return false
  // An event is a calendar day, independent of the time zone in which it was written.
  const [year, month, day] = entry.eventDate.split('-').map(Number)
  return year < today.getFullYear() && month === today.getMonth() + 1 && day === today.getDate()
}

export function journalTimeline(library: GuestLibrary, filter: JournalFilter = {}, work?: CatalogBook, now = new Date()) {
  const books = work ? [work] : [...library.books, ...(library.unfinished ?? [])]
  const all = books.flatMap(book => {
    if (!book.journal?.length) return []
    const targets = attachments(book)
    return book.journal.map(entry => ({ book, entry, targets }))
  })
  const removed = all.filter(({ entry }) => entry.deletedAt && expiresAt(entry.deletedAt) > now.getTime())
  const live = all.filter(({ entry }) => !entry.deletedAt)
  const tags = personalTags(live.flatMap(({ entry }) => entry.tags ?? [])).sort((a, b) => a.localeCompare(b))
  const anniversaries = library.anniversaries === true
    ? live.filter(({ book, entry }) => anniversary(book, entry, now)) : []
  const tag = tagKey(filter.tag ?? '')
  const term = tagKey(filter.text ?? '')
  const entries = (filter.today ? anniversaries : live).filter(({ book, entry }) =>
    (!filter.favorites || book.favorite) &&
    (!filter.date || entry.eventDate === filter.date) &&
    (!tag || entry.tags?.some(value => tagKey(value) === tag)) &&
    (!term || [entry.text, entry.photo?.caption, book.title, book.author, ...(entry.tags ?? [])]
      .some(value => value && tagKey(value).includes(term))))
  // The book stays in editing order. The unified timeline uses the known
  // portion of each event date, with undated entries last.
  const date = (entry: JournalEntry) => entry.eventDate?.replace(/^~/, '') ?? ''
  entries.sort((a, b) => (!work && date(b.entry).localeCompare(date(a.entry))) ||
    b.entry.modifiedAt.localeCompare(a.entry.modifiedAt))
  return { entries, removed, tags, total: live.length, anniversaries: anniversaries.length }
}
