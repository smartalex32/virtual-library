import type { CatalogBook } from './catalog'
import { validateDisplay } from './display'
import { latestScore, nativeScore, protectedRating, ratingState, resolveRating } from './importRatings'
import {
  evidence, listState, ReadingError, validateHistory, type Edition, type ImportRecord, type Read,
} from './reading'
import { finishDate, sameEdition } from './reconcile'

export type UndoItem = {
  title: string
  author: string
  details: string[]
  conflict?: string
}

function contributes(record: ImportRecord, batchId: string) {
  return record.batchId === batchId || record.ratingChanges?.some(change => change.batchId === batchId)
}

function ratingText(score?: number | null) {
  return score == null ? 'unrated' : score + ' / 5'
}

// Plan on a private copy. A conflict keeps the work intact, including the
// evidence needed to inspect it and try again after resolving the dependency.
function reverseRead(read: Read, editions: Edition[], batchId: string) {
  const records = evidence(read)
  const removed = records.filter(record => record.batchId === batchId)
  const retained = records.filter(record => record.batchId !== batchId)
  const primary = read.csv?.batchId === batchId ? read.csv : undefined
  const override = protectedRating(read)
  const oldScore = read.rating
  if (removed.some(record => record.ratingChanges?.length)) {
    throw new ReadingError('A later rating update depends on this source.')
  }
  if (read.preferredSource && !retained.some(record => (record.source ?? 'CSV') === read.preferredSource)) {
    throw new ReadingError('This is your preferred source for a rating.')
  }

  let latestChanged = false
  let previousScore: number | null | undefined
  for (const record of retained) {
    if (!record.ratingChanges) continue
    const index = record.ratingChanges.findIndex(change => change.batchId === batchId)
    if (index < 0) continue
    const [revision] = record.ratingChanges.splice(index, 1)
    const successor = record.ratingChanges[index]
    // Skipping a middle revision also moves the next undo point back.
    if (successor) successor.previousScore = revision.previousScore
    else {
      latestChanged = true
      previousScore = revision.previousScore
    }
    if (!record.ratingChanges.length) delete record.ratingChanges
  }

  const linked = new Set(read.linkedEditionIds)
  const base = read.editionIds.filter(id => !linked.has(id))
  const matches = (record: ImportRecord, id: string) =>
    editions.some(edition => edition.id === id && sameEdition(record, edition))
  if (primary) {
    const originalStart = primary.storygraph?.started ?? null
    const originalFinish = finishDate(primary)
    const originalEditions = primary.format ? editions.filter(e => sameEdition(primary, e)) : []
    const changedEdition = base.length !== originalEditions.length || base.some(id => !matches(primary, id))
    const next = retained.shift()
    if (!next) {
      if (override || read.started !== originalStart || read.finished !== originalFinish ||
          changedEdition || read.originalRatings?.length) {
        throw new ReadingError('Your edits depend on this read.')
      }
      return null
    }
    if (read.started === originalStart) read.started = next.storygraph?.started ?? null
    if (read.finished === originalFinish) read.finished = finishDate(next)
    read.csv = next
    // A retained link becomes the primary source. Never add back an edition
    // the reader has already deselected.
    for (const id of read.editionIds) if (matches(next, id)) linked.delete(id)
    read.links = retained
  } else if (read.links) {
    read.links = read.links.filter(record => record.batchId !== batchId)
  }
  if (!read.links?.length) delete read.links
  const remaining = evidence(read)
  read.editionIds = read.editionIds.filter(id => {
    const imported = linked.has(id) || (primary && matches(primary, id))
    if (!imported || !removed.some(record => matches(record, id))) return true
    if (!remaining.some(record => matches(record, id))) return false
    if (primary && !matches(read.csv!, id)) linked.add(id)
    return true
  })
  if (linked.size || read.linkedEditionIds) {
    read.linkedEditionIds = read.editionIds.filter(id => linked.has(id))
    if (!read.linkedEditionIds.length) delete read.linkedEditionIds
  }

  // Attaching a link alone never sets a score. Preserve the current score
  // unless its source is leaving or the active revision is being undone.
  const losingScore = removed.length && oldScore != null &&
    !remaining.some(record => nativeScore(latestScore(record)) === oldScore)
  if (!override && (primary || latestChanged || losingScore)) {
    const state = ratingState(read)
    const fallback = read.csv ? nativeScore(latestScore(read.csv)) : null
    const current = previousScore != null && state.scores.some(score => nativeScore(score) === previousScore)
      ? previousScore : fallback
    // A linked rating can be present but never adopted, e.g. on a manual read.
    const unrated = previousScore === null && fallback === null && !state.preferred
    read.rating = unrated ? null : resolveRating({ ...state, current, override: false }).score
    read.ratingOverride = false
  }
  const action = primary ? 'Keep read from ' + (read.csv?.source ?? 'CSV') +
    ' · Finished ' + (read.finished ?? 'date unknown') : removed.length ? 'Remove source link' : 'Undo rating update'
  const rating = (oldScore ?? null) === (read.rating ?? null) ? '' :
    ' · Rating from ' + ratingText(oldScore) + ' to ' + ratingText(read.rating)
  return action + rating
}

function reverseBook(book: CatalogBook, batchId: string, placed: boolean, details: string[]) {
  if (book.listSource?.batchId === batchId) {
    const attempts = book.attempts ?? []
    if (book.completed || attempts.length !== 1 || attempts[0].percent ||
        attempts[0].state !== listState(book.listSource)) {
      throw new ReadingError('You’ve updated your reading progress since this import.')
    }
    details.push('Remove from your reading list.')
    return null
  }
  if (!book.completed || !book.readingHistory) return book
  const history = book.readingHistory
  const unused = new Set<string>()
  history.reads = history.reads.filter((read, index) => {
    if (!evidence(read).some(record => contributes(record, batchId))) return true
    for (const id of read.editionIds) unused.add(id)
    const label = 'Read ' + (index + 1) + (read.finished ? ' · ' + read.finished : '')
    const action = reverseRead(read, history.editions, batchId)
    details.push(label + ' · ' + (action ?? 'Remove completion'))
    return action !== null
  })
  if (!history.reads.length) {
    if (placed || book.display) throw new ReadingError('Your placement or display settings need this book.')
    if (book.attempts?.length || history.overallOverride !== undefined || book.listSource) {
      throw new ReadingError('Your reading progress or overall rating needs this book.')
    }
    details.push('Remove this book from your catalog.')
    return null
  }
  for (const read of history.reads) for (const id of read.editionIds) unused.delete(id)
  history.editions = history.editions.filter(edition => !edition.imported || !unused.has(edition.id))
  validateHistory(history)
  validateDisplay(book)
  return book
}

export function planUndo(catalog: CatalogBook[], placed: Set<string>, batchId: string) {
  const items: UndoItem[] = []
  const changes = new Map<string, CatalogBook | null>()
  const affected = []
  for (const book of catalog) {
    if (book.listSource?.batchId !== batchId && !book.readingHistory?.reads.some(read =>
      evidence(read).some(record => contributes(record, batchId)))) continue
    const { id, title, author } = book
    affected.push([book, placed.has(id)])
    const details: string[] = []
    try {
      changes.set(id, reverseBook(structuredClone(book), batchId, placed.has(id), details))
      items.push({ title, author, details })
    } catch (error) {
      if (!(error instanceof ReadingError)) throw error
      items.push({ title, author, details: [], conflict: error.message })
    }
  }
  return { items, changes, revision: JSON.stringify(affected) }
}
