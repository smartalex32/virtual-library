import type { CompletedBook, GuestLibrary } from './catalog'
import { validateOmnibus, type Omnibus } from './omnibus'
import { editionLabel, historyOf, ReadingError } from './reading'

// The default volume keeps the work's original placement key. An additional
// volume has its own key and binding, but shares the work's one reading history.
export type Display = {
  archived: boolean
  series?: string
  omnibus?: Omnibus
  primaryCopyId: string
  extras: { editionId: string; copyId: string }[]
}

export function completedEditions(book: CompletedBook) {
  const { editions, reads } = historyOf(book)
  const used = new Set(reads.flatMap(read => read.editionIds))
  return editions.filter(edition => used.has(edition.id))
}

export function volumes(book: CompletedBook) {
  const extras = book.display?.extras ?? []
  const editions = completedEditions(book)
  const primary = editions.find(e => !extras.some(extra => extra.editionId === e.id))
  // The first title shares the whole volume's position and binding. Added
  // editions remain whole, independently of the primary display choice.
  const omnibus = book.display?.omnibus
  const titles = omnibus?.split ? omnibus.works.map(({ title, copyId }, index) => ({
    book: { ...book, readingHistory: historyOf(book), title, id: index === 0 ? book.id : book.id + ':' + copyId },
    edition: primary, copyId, label: title, extra: false,
  })) : [{
    book, edition: primary, copyId: book.display?.primaryCopyId,
    label: primary ? editionLabel(primary) : 'Default copy', extra: false,
  }]
  return [
    ...titles,
    ...extras.map(({ editionId, copyId }) => {
      const edition = editions.find(e => e.id === editionId)!
      return {
        book: { ...book, id: book.id + ':' + copyId, title: book.title + ' · ' + editionLabel(edition) },
        edition, copyId, label: editionLabel(edition), extra: true,
      }
    }),
  ]
}

export function intendedVolumes(books: CompletedBook[]) {
  return books.flatMap(book => book.display?.archived ? [] : volumes(book))
}

export function displayCounts({ books, placements }: GuestLibrary) {
  const intended = books.reduce((sum, { display }) => {
    if (display?.archived) return sum
    const primary = display?.omnibus?.split ? display.omnibus.works.length : 1
    return sum + primary + (display?.extras.length ?? 0)
  }, 0)
  return {
    intended, placed: placements.length, waiting: intended - placements.length,
    archived: books.filter(book => book.display?.archived).length,
    completions: books.reduce((sum, book) => sum + historyOf(book).reads.length, 0),
  }
}

export function validateDisplay(book: CompletedBook) {
  const display = book.display
  if (display === undefined) return
  if (!display || typeof display.archived !== 'boolean' || !Array.isArray(display.extras) ||
      typeof display.primaryCopyId !== 'string' || !display.primaryCopyId.trim()) {
    throw new ReadingError('Invalid display choices.')
  }
  if (display.series !== undefined && (typeof display.series !== 'string' ||
      !display.series || display.series.trim() !== display.series)) {
    throw new ReadingError('Invalid series name.')
  }
  const available = new Set(completedEditions(book).map(e => e.id))
  const ids = new Set([display.primaryCopyId])
  for (const { editionId, copyId } of display.extras) {
    if (typeof copyId !== 'string' || !copyId.trim() || ids.has(copyId) ||
        !available.delete(editionId) || !available.size) {
      throw new ReadingError('Each copy needs a different completed edition. Remove the extra copy in Display options first.')
    }
    ids.add(copyId)
  }
  if (display.omnibus !== undefined) validateOmnibus(display.omnibus, display.primaryCopyId, ids)
}
