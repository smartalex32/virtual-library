import type { CompletedBook, GuestLibrary } from './catalog'
import { collectionMembers, collectionsForWork } from './collections'
import { volumes } from './display'
import { isShelved, placementCaseId, shelfRow, type DisplayPlacement } from './nook'
import { editionLabel, historyOf, type Edition } from './reading'

export type Volume = {
  work: CompletedBook
  book: CompletedBook
  edition?: Edition
  copy?: DisplayPlacement
  unbound?: boolean
}

// Index the actual volumes once per inspection session. A split title or
// additional binding has its own placement but shares the original journal.
export function inspectionVolumes(library: GuestLibrary) {
  const copies = new Map(library.placements.map(copy => [copy.bookId, copy]))
  const index = new Map<string, Volume>()
  for (const work of library.books) {
    for (const { book, edition } of volumes(work)) {
      index.set(book.id, { work, book, edition, copy: copies.get(book.id) })
    }
  }
  return index
}

function seriesKey(name?: string) {
  return name?.normalize('NFKC').trim().replace(/\s+/g, ' ').toUpperCase()
}

export function relatedVolumes(library: GuestLibrary, index: Map<string, Volume>, current: Volume) {
  const { work, book, edition, copy } = current
  const groups: { label: string; options: { label: string; volume: Volume }[] }[] = []
  if (copy && isShelved(copy)) {
    const row = shelfRow(library.placements, copy.shelf, placementCaseId(copy))
    const at = row.indexOf(copy)
    const options = [row[at - 1], row[at + 1]].flatMap((neighbor, i) => {
      if (!neighbor) return []
      const volume = index.get(neighbor.bookId)!
      return [{ label: (i ? 'Next' : 'Previous') + ' · ' + volume.book.title, volume }]
    })
    if (options.length) groups.push({ label: 'On this shelf', options })
  }
  const series = work.series
  if (series) {
    const key = seriesKey(series)
    const options = library.books.filter(other => other !== work && seriesKey(other.series) === key)
      .map(other => ({ label: other.title, volume: index.get(other.id)! }))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))
    if (options.length) groups.push({ label: 'Series · ' + series, options })
  }
  for (const collection of collectionsForWork(library, work.id)) {
    const options = collectionMembers(collection, library)
      .filter((other): other is CompletedBook => other.completed && other.id !== work.id && index.has(other.id))
      .map(other => ({ label: other.title, volume: index.get(other.id)! }))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))
    if (options.length) groups.push({ label: 'Collection · ' + collection.name, options })
  }
  const bindings = volumes(work)
  const parts = bindings.filter(v => !v.extra && (current.unbound || v.book.id !== book.id))
  if (work.display?.omnibus?.split && parts.length) {
    groups.push({ label: work.title, options: parts.map(v => ({ label: v.book.title, volume: index.get(v.book.id)! })) })
  }
  const options = historyOf(work).editions.filter(other => other.id !== edition?.id).map(other => {
    const binding = bindings.find(v => v.edition?.id === other.id)
    // An edition without a binding can be read, but has no position to carry from.
    const volume = binding ? index.get(binding.book.id)! : { work, book: work, edition: other, unbound: true }
    return { label: editionLabel(other), volume }
  })
  if (current.unbound && !bindings[0].edition) {
    options.unshift({ label: 'Default copy', volume: index.get(work.id)! })
  }
  if (options.length) groups.push({ label: 'Other editions', options })
  return groups
}
