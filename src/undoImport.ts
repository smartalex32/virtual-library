import { attachments, validateJournal } from './journal'
import type { CatalogBook } from './catalog'
import { validateDisplay } from './display'
import { latestScore, nativeScore, protectedRating, ratingState, resolveRating, type Score } from './importRatings'
import {
  editionLabel, evidence, listState, ReadingError, validateHistory, type Edition, type ImportRecord, type Read,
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

// Resolve to the same first matching identity as useEdition at import time.
// A reader may have subsequently added a similarly spelled edition.
function editionOf(record: ImportRecord, editions: Edition[]) {
  return editions.find(edition => sameEdition(record, edition))?.id
}

function reverseRatings(retained: ImportRecord[], batchId: string) {
  // Where the undone revision sat in each record it revised.
  const undone = new Map<ImportRecord, number>()
  let latestChanged = false
  let middleChanged = false
  let previousScore: number | null | undefined
  let middleScore: number | null | undefined
  for (const record of retained) {
    if (!record.ratingChanges) continue
    const index = record.ratingChanges.findIndex(change => change.batchId === batchId)
    if (index < 0) continue
    const [revision] = record.ratingChanges.splice(index, 1)
    undone.set(record, index)
    const successor = record.ratingChanges[index]
    // Skipping a middle revision also moves the next undo point back.
    if (successor) {
      successor.previousScore = revision.previousScore
      middleChanged = true
      middleScore = revision.previousScore
    } else {
      latestChanged = true
      previousScore = revision.previousScore
    }
    if (!record.ratingChanges.length) delete record.ratingChanges
  }
  return { undone, latestChanged, previousScore, middleChanged, middleScore }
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

  const reversed = reverseRatings(retained, batchId)
  const { latestChanged } = reversed

  if (removed.length) {
    const linked = new Set(read.linkedEditionIds)
    const reader = new Set(read.readerEditionIds)
    if (primary) {
      // Recover differences on older saves, then persist their ownership.
      if (read.started !== (primary.storygraph?.started ?? null)) read.startedOverride = true
      if (read.finished !== finishDate(primary)) read.finishedOverride = true
      const original = editionOf(primary, editions)
      for (const id of read.editionIds) if (id !== original && !linked.has(id)) reader.add(id)
      if (reader.size || (original && !read.editionIds.includes(original))) read.readerEditionIds = [...reader]
      const next = retained.shift()
      if (!next) {
        if (override || read.pages || read.audioMinutes || read.startedOverride || read.finishedOverride || read.readerEditionIds || read.originalRatings?.length) {
          throw new ReadingError('Your edits depend on this read.')
        }
        return null
      }
      if (!read.startedOverride) read.started = next.storygraph?.started ?? null
      if (!read.finishedOverride) read.finished = finishDate(next)
      read.csv = next
      read.links = retained
    } else if (read.links) {
      read.links = read.links.filter(record => record.batchId !== batchId)
    }
    if (!read.links?.length) delete read.links
    const base = read.csv && editionOf(read.csv, editions)
    const supported = new Set(evidence(read).map(record => editionOf(record, editions)))
    const leaving = new Set(removed.map(record => editionOf(record, editions)))
    read.editionIds = read.editionIds.filter(id => {
      if (reader.has(id) || (!primary && !linked.has(id))) return true
      if (leaving.has(id) && !supported.has(id)) return false
      if (id === base) linked.delete(id)
      else linked.add(id)
      return true
    })
    read.linkedEditionIds = read.editionIds.filter(id => linked.has(id) && !reader.has(id))
    if (!read.linkedEditionIds.length) delete read.linkedEditionIds
  }

  const remaining = evidence(read)
  const current = (score?: number | null) => score != null && remaining.some(record =>
    nativeScore(latestScore(record)) === score)
  // A score is still reported if a surviving source gave it, now or in an
  // earlier revision.
  const reported = (score?: number | null) => current(score) || remaining.some(record =>
    nativeScore(record) === score || record.ratingChanges?.some(revision => nativeScore(revision) === score))
  // Only the primary source and rating updates ever set a displayed score.
  // Attaching a link never does, so a link's own score is never adopted.
  const adopting = remaining.filter(record => record === read.csv || record.ratingChanges?.length)
  const adoptable = (score: number | null) => score === null ||
    adopting.some(record => nativeScore(latestScore(record)) === score)
  // Unrated is supported while every adopting source is blank. A score on
  // another scale is evidence, not an Unrated choice.
  const supported = (score: number | null) => score === null ?
    adopting.every(record => latestScore(record).rating === undefined) : current(score)
  // The values that may have kept the display during a continuing dispute.
  // In a revised record, the values up to the undone revision were already
  // reflected in the score it replaced, so only its later revisions count.
  const surviving = (record: ImportRecord) => {
    const index = reversed.undone.get(record)
    return index === undefined ? [record, ...record.ratingChanges ?? []] : record.ratingChanges?.slice(index) ?? []
  }
  // A genuine blank backs Unrated. A score on another scale backs nothing.
  const backs = (score: number | null, value: Score) =>
    score === null ? value.rating === undefined : nativeScore(value) === score
  const upheld = (score: number | null) => remaining.some(record => surviving(record).some(value => backs(score, value)))
  const before = oldScore ?? null
  // Attaching a link never changed the display, so removing a link without
  // revisions leaves it alone unless that link was its last support. A
  // surviving revision's previous score records what was displayed then.
  const passive = !primary && removed.length > 0 && !reversed.undone.size
  const recorded = (score: number | null) => remaining.some(record =>
    record.ratingChanges?.some(revision => revision.previousScore !== undefined && revision.previousScore === score))
  const unlinked = passive &&
    (!removed.some(record => backs(before, record)) || upheld(before) || recorded(before))
  // If it was, fall back to the score the latest adopting revision replaced.
  const priors = new Set(adopting.flatMap(record => {
    const previous = record.ratingChanges?.at(-1)?.previousScore
    return previous === undefined ? [] : [previous]
  }))
  const [prior] = priors.size === 1 ? priors : []
  // The score displayed before the undone revision, if any.
  const restored = latestChanged ? reversed.previousScore : reversed.middleChanged ? reversed.middleScore
    : passive ? prior : undefined
  if (!override && (primary || removed.length || latestChanged || reversed.middleChanged)) {
    const state = ratingState(read)
    const resolved = resolveRating({ ...state, current: before, override: false })
    // A preferred source or an undisputed adoptable score decides. Otherwise
    // keep a display a surviving source or revision still supports, restore
    // the score displayed before the undone revision if it is still reported,
    // keep a score that was reported earlier, or fall back to the primary source.
    read.rating = resolved.settled && (state.preferred || adoptable(resolved.score)) ? resolved.score
      : supported(before) || upheld(before) || unlinked ? before
      : restored === null || reported(restored) ? restored!
      : before !== null && reported(before) ? before
      : read.csv ? nativeScore(latestScore(read.csv)) : null
    read.ratingOverride = false
  }
  const action = primary ? 'Keep read from ' + (read.csv?.source ?? 'CSV') +
    ' · Finished ' + (read.finished ?? 'date unknown') : removed.length ? 'Remove source link' : 'Undo rating update'
  const rating = (oldScore ?? null) === (read.rating ?? null) ? '' :
    ' · Rating from ' + ratingText(oldScore) + ' to ' + ratingText(read.rating)
  return action + rating
}

function reverseBook(book: CatalogBook, batchId: string, placed: boolean, details: string[]): CatalogBook | null {
  // Old revisions and recoverable trash must still resolve after undo.
  const entries = book.journal ?? []
  const targets = new Set(entries.flatMap(entry => [entry.target, ...(entry.revisions ?? []).map(v => v.target)]))
  const labels = attachments(book)
  function keepRead(id: string) {
    const target = `read:${id}` as const
    if (!targets.has(target)) return
    const label = labels.get(target)!.replace(/^Current read$/, 'In progress at import')
    book.journalReads ??= []
    book.journalReads.push({ id, label })
    details.push('Keep a local reference to ' + label + ' for your journal.')
  }
  function keepBook(editions: Edition[]): CatalogBook | null {
    if (!entries.length) {
      if (book.favorite || book.excludeAnniversaries) {
        throw new ReadingError('Your favorite or anniversary settings need this book.')
      }
      details.push('Remove this book from your catalog.')
      return null
    }
    const { readingHistory, listSource, ...work } = book
    details.push('Keep the title and author locally for your journal.')
    return { ...work, completed: false, attempts: [], journalEditions: editions }
  }
  if (entries.length) {
    const photos = entries.some(entry => entry.photo)
    details.push('Your journal entries' + (photos ? ' and photos' : '') + ' stay on this device.')
  }
  if (book.listSource?.batchId === batchId) {
    const attempts = book.attempts ?? []
    if (book.completed || attempts.length !== 1 || attempts[0].percent ||
        attempts[0].state !== listState(book.listSource)) {
      throw new ReadingError('You’ve updated your reading progress since this import.')
    }
    details.push('Remove from your reading list.')
    keepRead(attempts[0].id)
    return keepBook(book.journalEditions ?? [])
  }
  if (!book.completed || !book.readingHistory) return book
  const history = book.readingHistory
  const unused = new Set<string | undefined>()
  history.reads = history.reads.filter((read, index) => {
    if (!evidence(read).some(record => contributes(record, batchId))) return true
    for (const record of evidence(read)) {
      if (record.batchId === batchId) unused.add(editionOf(record, history.editions))
    }
    const label = 'Read ' + (index + 1) + (read.finished ? ' · ' + read.finished : '')
    const action = reverseRead(read, history.editions, batchId)
    details.push(label + ' · ' + (action ?? 'Remove completion'))
    if (action === null) keepRead(read.id)
    return action !== null
  })
  if (!history.reads.length) {
    if (book.genre) throw new ReadingError('Your genre needs this book. Remove its genre in Display options first.')
    if (book.series) throw new ReadingError('Your series needs this book. Remove its series name in Display options first.')
    if (placed || book.display) throw new ReadingError('Your placement or display settings need this book.')
    if (book.attempts?.length || history.overallOverride !== undefined || book.listSource) {
      throw new ReadingError('Your reading progress or overall rating needs this book.')
    }
  }
  for (const read of history.reads) {
    for (const id of read.editionIds) unused.delete(id)
    for (const record of evidence(read)) unused.delete(editionOf(record, history.editions))
  }
  history.editions = history.editions.filter(edition => {
    if (history.reads.length && (!edition.imported || !unused.has(edition.id))) return true
    if (!targets.has(`edition:${edition.id}`)) return false
    delete edition.imported
    details.push('Keep ' + editionLabel(edition) + ' locally for your journal references.')
    return true
  })
  if (!history.reads.length) return keepBook(history.editions)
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
      const updated = reverseBook(structuredClone(book), batchId, placed.has(id), details)
      if (updated) validateJournal(updated)
      changes.set(id, updated)
      items.push({ title, author, details })
    } catch (error) {
      if (!(error instanceof ReadingError)) throw error
      items.push({ title, author, details: [], conflict: error.message })
    }
  }
  return { items, changes, revision: JSON.stringify(affected) }
}
