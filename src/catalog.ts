import {
  evidence, historyOf, listState, ReadingError, updateAttempts, validateAttempts, validateHistory,
  type Attempt, type Edition, type ImportRecord, type Read, type ReadingAction, type ReadingHistory,
} from './reading'
import { importRead, separate, type Separation } from './reconcile'
import { changeEntry, expireTrash, validateJournal, writeNote, type JournalAction, type JournalEntry, type Note } from './journal'
import { checkOriginal } from './photo'
import { planUndo } from './undoImport'
import { protectedRating, ratingState, resolveRating } from './importRatings'
import { mapCsv, type Csv, type ReviewedRow, parseCsv, proposedRating, reviewCsv, type CsvMapping } from './csv'
import { saveOmnibus, type OmnibusDraft } from './omnibus'
import { recognize, validMilestones, type Milestones, type Threshold } from './milestones'
import { encodeCatalog, verifyCatalog } from './backup'
import { completedEditions, intendedVolumes, validateDisplay, volumes, type Display } from './display'
import {
  allWorks, normalizeCollections, normalizeCriteria, sameCollections, validateCollections,
  type CollectionCriteria, type ManualCollection, type ReaderCollection, type SmartCollection,
} from './collections'
import {
  isValidShelfNumber, normalizePlacementRules, previewArrivals, resolveWorkDestination,
  samePlacementRules, validatePlacementRules,
  type CollectionAssignment, type DestinationDecision, type DestinationLocation,
  type OrganizationMode, type PlacementRules, type ShelfPlacementRule,
} from './destinations'
import {
  allowedBindingKeys, initialDimensionsFor, normalizeBindingCustomization, validateBookBindings,
  volumeBindingKey, volumeBindingKeyFromBookId, type BindingCustomization, type BookBindings,
} from './binding'
import { buildSeriesBindings, type SeriesAppearancePlan } from './series'
import {
  normalizeIsbn, type EditionEnrichment, type EnrichmentFieldKey, type EnrichmentMatch,
} from './enrichment'
import {
  normalizeBookcases, planBookcaseTransfer, planBookcaseUnshelving, previewBookcaseAdd, previewBookcaseCustomization,
  previewBookcaseMove, requireValidRoom, sameBookcases, type CustomizationMode, type RoomContents,
} from './bookcases'
import {
  activeBookcases, bookcaseConfigLimits, DEFAULT_BOOKCASE_ID, resolveBookcaseConfig,
  type Bookcase, type BookcaseConfig, type BookcasePose,
} from './scene/layout'
import {
  casePlacements, caseProtection, caseView, emptyProtection, filterProtection, isShelved, isShelfLocked,
  isValidDimensions, normalizeGroups, normalizeProtection, occupiedHeight, onLockedShelf, placementCaseId, PlacementConflict, planPlacement, planReservedGap, planShelfGroup, replaceCaseProtection,
  previewCompact, previewDesk, previewGroupHeight, previewGroupMove, previewMove, previewResize, sameGroups, sameProtection,
  settleShelfRemoval, shelfNumbers, shelfRow, splitSavedGroups, validateArrangement, withCase,
  type Destination, type Dimensions, type DisplayPlacement, type GroupDestination, type Placement,
  type Position, type ShelfGroup, type ShelfProtection,
} from './nook'
import {
  maxLayoutSnapshots, normalizeLayoutSnapshots, orderLabel, sameLayoutSnapshots,
  type LayoutSnapshot, type OrganizationPreview,
} from './organize'
import type { DensityPresetId, OrganizationOrder } from './organizePresets'

export type { CollectionCriteria, ManualCollection, ReaderCollection, SmartCollection }
export type { CollectionAssignment, DestinationDecision, DestinationLocation, OrganizationMode, PlacementRules, ShelfPlacementRule }
export type { LayoutSnapshot }

type Work = {
  id: string
  title: string
  author: string
  attempts?: Attempt[]
  listSource?: ImportRecord
  journal?: JournalEntry[]
  // Labels for journal targets only. They carry no completion or source evidence.
  journalReads?: { id: string; label: string }[]
  favorite?: boolean
  excludeAnniversaries?: boolean
  completionDate: null
  edition: null
  isbn: null
  cover: null
}

export type CompletedBook = Work & {
  completed: true
  readingHistory?: ReadingHistory
  display?: Display
  bindings?: BookBindings
  series?: string
  genre?: string
}
export type UnfinishedBook = Work & { completed: false; attempts: Attempt[]; readingHistory?: never; journalEditions?: Edition[] }
export type CatalogBook = CompletedBook | UnfinishedBook

// Keep the original stores and insertion keys. Older clients cannot safely
// preserve earned decorations across edits and exports.
const storeName = 'completed-books'
const placementStore = 'nook-placements'
const stageStore = 'csv-stage'
const historyStore = 'import-history'
const preferences = 'journal-preferences'
const awards = 'milestones'
const protectionStore = 'shelf-protection'
const collectionsStore = 'collections'

function openCatalog(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('virtual-library-guest', 18)
    request.onupgradeneeded = event => {
      if (!request.result.objectStoreNames.contains(awards)) request.result.createObjectStore(awards)
      if (!request.result.objectStoreNames.contains(preferences)) request.result.createObjectStore(preferences)
      if (!request.result.objectStoreNames.contains(protectionStore)) request.result.createObjectStore(protectionStore)
      if (!request.result.objectStoreNames.contains(collectionsStore)) request.result.createObjectStore(collectionsStore)
      if (event.oldVersion < 1) {
        // The generated key records insertion order independently of reading dates.
        request.result.createObjectStore(storeName, { autoIncrement: true })
      }
      if (event.oldVersion < 2) request.result.createObjectStore(placementStore, { keyPath: 'bookId' })
      if (event.oldVersion < 6) {
        request.result.createObjectStore(stageStore)
        request.result.createObjectStore(historyStore, { keyPath: 'batchId' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => {
      request.onsuccess = () => request.result.close()
      reject(new Error('Close other library tabs and try again.'))
    }
  })
}

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function transact<T>(
  mode: 'readonly' | 'readwrite',
  run: (books: IDBObjectStore, placements: IDBObjectStore, staging: IDBObjectStore, history: IDBObjectStore) => Promise<T>,
): Promise<T> {
  const database = await openCatalog()
  try {
    const tx = database.transaction([storeName, placementStore, stageStore, historyStore, preferences, awards, protectionStore, collectionsStore], mode)
    const committed = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error ?? new Error('Library transaction aborted.'))
    })
    // A successful request can still be rolled back before the transaction commits.
    const runPromise = run(
      tx.objectStore(storeName),
      tx.objectStore(placementStore),
      tx.objectStore(stageStore),
      tx.objectStore(historyStore),
    ).catch(error => {
      // A later write can throw synchronously after an earlier one succeeded.
      try { tx.abort() } catch { /* already aborted */ }
      throw error
    })
    runPromise.catch(() => {})
    const [value] = await Promise.all([runPromise, committed])
    return value
  } finally {
    database.close()
  }
}

export function listCompletedBooks(): Promise<CompletedBook[]> {
  return openLibrary().then(library => library.books)
}

export type GuestLibrary = {
  milestones?: Milestones
  anniversaries?: boolean
  books: CompletedBook[]
  unfinished?: UnfinishedBook[]
  placements: DisplayPlacement[]
  protection?: ShelfProtection
  groups?: ShelfGroup[]
  collections?: ReaderCollection[]
  placementRules?: PlacementRules
  layoutSnapshots?: LayoutSnapshot[]
  /** Omitted while the original bookcase stands alone in its original place. */
  bookcases?: Bookcase[]
}

/** How a bookcase is built: its size, shelves, dividers and finish. */
export function caseConfig(library: Pick<GuestLibrary, 'bookcases'>, caseId: string): BookcaseConfig {
  return resolveBookcaseConfig(activeBookcases(library.bookcases).find(entry => entry.id === caseId))
}

/** The bookcase to use: the one asked for, else the first one standing. */
function requireBookcase(library: GuestLibrary, caseId?: string) {
  const bookcases = activeBookcases(library.bookcases)
  const found = caseId === undefined ? bookcases[0] : bookcases.find(entry => entry.id === caseId)
  if (!found) {
    throw new PlacementConflict(bookcases.length
      ? 'This bookcase is no longer in the nook. Reload to see the latest layout.'
      : 'There is no bookcase in the nook. Add one from the floor plan first.')
  }
  return found.id
}

async function award(books: IDBObjectStore, library: GuestLibrary) {
  const store = books.transaction.objectStore(awards)
  const saved: Milestones | undefined = await result(store.get('works'))
  const next = recognize(library.books, saved)
  if (next) {
    if (next !== saved) await result(store.put(next, 'works'))
    library.milestones = next
  }
  return library
}

async function partition(books: IDBObjectStore, catalog: CatalogBook[], placements: DisplayPlacement[]): Promise<GuestLibrary> {
  const library: GuestLibrary = { books: [], placements }
  if (await result(books.transaction.objectStore(preferences).get('anniversaries')) === true) library.anniversaries = true
  const rules = books.transaction.objectStore(protectionStore)
  const protection = normalizeProtection(await result(rules.get('rules')))
  if (protection) library.protection = protection
  const groups = normalizeGroups(await result(rules.get('groups')), placements)
  if (groups) library.groups = groups
  const bookcases = normalizeBookcases(await result(rules.get('bookcases')))
  if (bookcases) library.bookcases = bookcases
  const collections = normalizeCollections(
    await result(books.transaction.objectStore(collectionsStore).get('list')),
    new Set(catalog.map(book => book.id)),
  )
  if (collections) library.collections = collections
  for (const book of catalog.reverse()) {
    if (book.completed) library.books.push(book)
    else (library.unfinished ??= []).push(book)
  }
  const snapshots = normalizeLayoutSnapshots(await result(rules.get('snapshots')), library.books)
  if (snapshots) library.layoutSnapshots = snapshots
  const placementRules = normalizePlacementRules(
    await result(rules.get('placement-rules')),
    library.collections,
    new Set(allWorks(library).map(book => book.id)),
  )
  if (placementRules) library.placementRules = placementRules
  return award(books, library)
}

// Expired entries must not appear in exports or block changes to their book.
// Reclaim the stored text and its history on the next writable read.
async function readBooks(books: IDBObjectStore): Promise<CatalogBook[]> {
  const catalog: CatalogBook[] = await result(books.getAll())
  const expired = catalog.filter(expireTrash)
  if (expired.length && books.transaction.mode === 'readwrite') {
    const keys = await result(books.getAllKeys())
    for (const book of expired) await result(books.put(book, keys[catalog.indexOf(book)]))
  }
  return catalog
}

async function snapshot(books: IDBObjectStore, placements: IDBObjectStore): Promise<GuestLibrary> {
  const [catalog, arrangement] = await Promise.all([
    readBooks(books), result(placements.getAll()),
  ])
  return partition(books, catalog, arrangement)
}

export function openLibrary() {
  return transact('readwrite', snapshot)
}

export function placeBook(bookId: string, position: Position, caseId?: string) {
  return transact('readwrite', async (books, placements) => {
    // Recheck both the copy and its destination while holding the write transaction.
    const library = await snapshot(books, placements)
    const volume = intendedVolumes(library.books).find(v => v.book.id === bookId)
    if (!volume) {
      throw new PlacementConflict('This book is unavailable. Reload your library.')
    }
    const target = requireBookcase(library, caseId)
    if (library.placements.some(p => p.bookId === bookId && isShelved(p) && placementCaseId(p) !== target)) {
      throw new PlacementConflict('The arrangement changed. Reload to see the latest positions.')
    }
    const dims = initialDimensionsFor(volume.book, bookId)
    const view = caseView(library, target)
    const copy = withCase(planPlacement(view.placements, bookId, position, volume.copyId, view.protection, dims, caseConfig(library, target)), target)
    if (!library.placements.includes(copy)) {
      await result(placements.add(copy))
      library.placements.push(copy)
    }
    return library
  })
}

export type BookInput = { title: string; author: string; completed: boolean }

function newWork(input: Pick<BookInput, 'title' | 'author'>): Work {
  const title = input.title.trim()
  const author = input.author.trim()
  if (!title || !author) {
    throw new Error('Enter a title and author.')
  }

  return {
    id: crypto.randomUUID(),
    title,
    author,
    completionDate: null,
    edition: null,
    isbn: null,
    cover: null,
  }
}

function completedBook(input: BookInput): CompletedBook {
  if (input.completed !== true) throw new Error('Confirm you finished the book.')
  return { ...newWork(input), completed: true }
}

function plannedBook(input: Pick<BookInput, 'title' | 'author'>): UnfinishedBook {
  return {
    ...newWork(input), completed: false,
    attempts: [{ id: crypto.randomUUID(), state: 'planned', percent: 0 }],
  }
}

async function autoPlaceFromLibrary(
  books: IDBObjectStore,
  placements: IDBObjectStore,
  library: GuestLibrary,
  arrivingVolumeIds: string[],
): Promise<GuestLibrary> {
  if (!library.placementRules || !arrivingVolumeIds.length) return library
  const plan = previewArrivals(library, { onlyBookIds: arrivingVolumeIds, modeFilter: 'automatic' })
  const toPlace = plan.items
    .filter((item): item is typeof item & { suggested: Placement } => item.action === 'automatic' && !!item.suggested)
    .map(item => ({
      ...item.suggested,
      copyId: item.suggested.copyId.startsWith('arr-') ? crypto.randomUUID() : item.suggested.copyId,
    }))
  if (!toPlace.length) return library
  const nextPlacements = [...library.placements, ...toPlace]
  const intendedIds = new Set(intendedVolumes(library.books).map(volume => volume.book.id))
  validateArrangement(nextPlacements, intendedIds, library.protection, library.groups, activeBookcases(library.bookcases))
  for (const copy of toPlace) {
    await result(placements.add(copy))
  }
  return snapshot(books, placements)
}

async function autoPlaceArrivals(
  books: IDBObjectStore,
  placements: IDBObjectStore,
  arrivingVolumeIds: string[],
): Promise<GuestLibrary> {
  const library = await snapshot(books, placements)
  return autoPlaceFromLibrary(books, placements, library, arrivingVolumeIds)
}

function saveNewBook(book: CatalogBook) {
  return transact('readwrite', async (books, placements) => {
    // IndexedDB executes these requests in order. Return the grants and
    // catalog from this write, even when another tab is also adding books.
    const [, library] = await Promise.all([result(books.add(book)), snapshot(books, placements)])
    if (book.completed && library.placementRules) {
      return autoPlaceFromLibrary(books, placements, library, intendedVolumes([book]).map(volume => volume.book.id))
    }
    return library
  })
}

export function addToLibrary(input: BookInput) {
  return saveNewBook(input.completed ? completedBook(input) : plannedBook(input))
}

export async function planBook(input: Pick<BookInput, 'title' | 'author'>) {
  const book = plannedBook(input)
  await saveNewBook(book)
  return book
}

export async function addCompletedBook(input: BookInput) {
  const book = completedBook(input)
  await saveNewBook(book)
  return book
}

export type ImportReceipt = {
  batchId: string
  source: string
  date: string
  added: number
  updated: number
  total: number
  undo?: { revision: number; remaining: number }
}

export async function previewImportUndo(batchId: string) {
  const preview = await transact('readonly', async (books, placements, _, history) => {
    const receipt: ImportReceipt | undefined = await result(history.get(batchId))
    if (!receipt || receipt.undo?.remaining === 0) throw new ReadingError('This import is no longer available to undo.')
    const catalog: CatalogBook[] = await readBooks(books)
    const placed = new Set((await result(placements.getAllKeys())).map(String))
    const { items, revision } = planUndo(catalog, placed, batchId)
    return { receipt, items, revision }
  })
  return {
    receipt: structuredClone(preview.receipt), items: preview.items,
    apply() {
      return transact('readwrite', async (books, placements, _, history) => {
        const receipt: ImportReceipt = await result(history.get(batchId))
        // A retry of this confirmation cannot undo newly resolved conflicts.
        if (receipt.undo?.revision !== preview.receipt.undo?.revision) return snapshot(books, placements)
        const catalog: CatalogBook[] = await readBooks(books)
        const keys = await result(books.getAllKeys())
        const placed = new Set((await result(placements.getAllKeys())).map(String))
        const { changes, revision, items } = planUndo(catalog, placed, batchId)
        if (revision !== preview.revision) {
          throw new ReadingError('Your catalog changed. Cancel and preview the undo again.')
        }
        if (!changes.size) throw new ReadingError('No changes are available to undo.')
        const key = new Map(catalog.map((book, index) => [book.id, keys[index]]))
        for (const [id, book] of changes) {
          const index = key.get(id)!
          if (book) await result(books.put(book, index))
          else await result(books.delete(index))
        }
        if ([...changes.values()].some(book => !book)) {
          const validIds = new Set(
            catalog.filter(book => !changes.has(book.id) || changes.get(book.id)).map(book => book.id),
          )
          const colStore = books.transaction.objectStore(collectionsStore)
          const savedCollections: ReaderCollection[] | undefined = await result(colStore.get('list'))
          const nextCollections = normalizeCollections(savedCollections, validIds)
          if (!sameCollections(savedCollections, nextCollections)) {
            await saveCollections(colStore, nextCollections)
          }
          const remainingCompleted = catalog
            .map(book => changes.has(book.id) ? changes.get(book.id) : book)
            .filter((book): book is CompletedBook => !!book && book.completed)
          const rulesStore = books.transaction.objectStore(protectionStore)
          const savedSnapshots: LayoutSnapshot[] | undefined = await result(rulesStore.get('snapshots'))
          const nextSnapshots = normalizeLayoutSnapshots(savedSnapshots, remainingCompleted)
          if (!sameLayoutSnapshots(savedSnapshots, nextSnapshots)) {
            await saveLayoutSnapshots(rulesStore, nextSnapshots)
          }
          const savedRules: PlacementRules | undefined = await result(rulesStore.get('placement-rules'))
          const nextRules = normalizePlacementRules(savedRules, nextCollections, validIds)
          if (!samePlacementRules(savedRules, nextRules)) {
            await savePlacementRulesStore(rulesStore, nextRules)
          }
        }
        receipt.undo = { revision: (receipt.undo?.revision ?? 0) + 1, remaining: items.length - changes.size }
        await result(history.put(receipt))
        return snapshot(books, placements)
      })
    },
  }
}

type Ticket = { id: string; revision: number }
type Stage = Ticket & {
  name: string
  csv: Csv
  mapping: CsvMapping
  processed: number
  entries: ReturnType<typeof mapCsv>
  saved?: { rows: ReviewedRow[]; decisions: Record<number, number>; confirmed: boolean }
}

export function importStatus() {
  return transact('readonly', async (_, __, staging, history) => {
    const stage: Stage | undefined = await result(staging.get('pending'))
    const receipts: ImportReceipt[] = await result(history.getAll())
    return {
      pending: stage && {
        id: stage.id, revision: stage.revision, name: stage.name, processed: stage.processed,
        total: stage.csv.records.length, confirmed: stage.saved?.confirmed, count: stage.saved?.rows.length,
      },
      receipts: receipts.sort((a, b) => b.date.localeCompare(a.date)),
    }
  })
}

async function pending(store: IDBObjectStore, ticket: Ticket) {
  const stage: Stage | undefined = await result(store.get('pending'))
  if (!stage || stage.id !== ticket.id || stage.revision !== ticket.revision) {
    throw new ReadingError('This import changed in another tab. Close and reopen Import CSV.')
  }
  return stage
}

export async function stageCsv(name: string, csv: Csv, mapping: CsvMapping) {
  // Check the mapping before saving a file the reader could never resume.
  mapCsv({ headers: csv.headers, records: [] }, mapping)
  const ticket = { id: crypto.randomUUID(), revision: 0 }
  const stage: Stage = { ...ticket, name, csv, mapping, processed: 0, entries: [] }
  await transact('readwrite', async (_, __, staging) => {
    if (await result(staging.count())) throw new ReadingError('Reopen Import CSV to finish your pending review first.')
    await result(staging.add(stage, 'pending'))
  })
  return ticket
}

export function discardCsv(ticket: Ticket) {
  return transact('readwrite', async (_, __, staging) => {
    await pending(staging, ticket)
    await result(staging.delete('pending'))
  })
}

// Each checkpoint covers whole CSV records, including every reread from a
// single line. Reconcile across the full file only after the last checkpoint.
export async function resumeCsv(ticket: Ticket, progress: (done: number, total: number) => void) {
  let stage: Stage
  do {
    stage = await transact('readwrite', async (_, __, staging) => {
      const draft = await pending(staging, ticket)
      const { headers, records } = draft.csv
      if (draft.processed < records.length) {
        const chunk = records.slice(draft.processed, draft.processed + 50)
        draft.entries.push(...mapCsv({ headers, records: chunk }, draft.mapping))
        draft.processed += chunk.length
        await result(staging.put(draft, 'pending'))
      }
      return draft
    })
    progress(stage.processed, stage.csv.records.length)
  } while (stage.processed < stage.csv.records.length)
  const { csv, mapping, saved, name } = stage
  const review = reviewCsv(csv, mapping, await openLibrary(), stage.entries)
  // A saved choice is an index into a particular set of match options.
  // Never reinterpret it against a changed catalog.
  const changed = !!saved && !sameSelection(review.rows, saved.rows)
  return { ...review, ticket, csv, mapping, name, changed,
    selected: changed ? [] : saved?.rows.map(r => r.selectionId) ?? [],
    decisions: changed ? {} : saved?.decisions ?? {},
  }
}

function sameSelection(rows: ReviewedRow[], selected: ReviewedRow[]) {
  const ids = new Set(selected.map(r => r.selectionId))
  return JSON.stringify(rows.filter(r => ids.has(r.selectionId))) === JSON.stringify(selected)
}

// Save a retriable confirmation before opening the catalog write transaction.
// A stale tab can neither change it nor apply a later revision by mistake.
export function saveCsvSelection(review: Awaited<ReturnType<typeof resumeCsv>>, selection: number[],
  decisions: Record<number, number>, confirmed: boolean) {
  const selected = new Set(selection)
  const rows = review.rows.filter(row => selected.has(row.selectionId))
  if ((confirmed && !rows.length) || rows.length !== selected.size || rows.some(r => r.status === 'error' || r.status === 'skip')) {
    throw new ReadingError('Select only reviewed additions, matches or updates.')
  }
  return transact('readwrite', async (_, __, staging) => {
    const stage = await pending(staging, review.ticket)
    stage.saved = { rows, decisions: Object.fromEntries(rows.map(r => r.selectionId)
      .filter(id => decisions[id] !== undefined).map(id => [id, decisions[id]])), confirmed }
    stage.revision++
    await result(staging.put(stage, 'pending'))
    return { id: stage.id, revision: stage.revision }
  })
}

export function applyStagedCsv(ticket: Ticket) {
  return transact('readwrite', async (books, placements, staging, history) => {
    if (await result(history.get(ticket.id))) return { library: await snapshot(books, placements), added: 0, updated: 0 }
    const stage = await pending(staging, ticket)
    if (!stage.saved?.confirmed) throw new ReadingError('Confirm your selection before importing.')
    const { rows, decisions } = stage.saved
    const outcome = await commitCsv(books, placements, history, stage.csv, stage.mapping, rows, decisions, stage.id)
    await result(staging.delete('pending'))
    return outcome
  })
}

// The confirmation belongs to a specific file and mapping. Re-evaluate matches
// under the write lock so concurrent imports cannot create a second completion.
export async function previewCsv(text: string, columns: CsvMapping) {
  const csv = parseCsv(text)
  const mapping = typeof columns === 'string' ? columns : { ...columns }
  const { rows, missing } = reviewCsv(csv, mapping, await openLibrary())
  const offered = new Map(rows.filter(row => row.status !== 'error' && row.status !== 'skip')
    .map(row => [row.selectionId, row]))
  return {
    rows: structuredClone(rows), missing,
    async apply(selectionIds: number[], decisions: Record<number, number> = {}) {
      const selected = new Set(selectionIds)
      const choices = { ...decisions }
      if (!selected.size || selectionIds.some(id => !offered.has(id))) {
        throw new ReadingError('Select only reviewed additions, matches or updates.')
      }
      return transact('readwrite', (books, placements, _, history) =>
        commitCsv(books, placements, history, csv, mapping, rows.filter(r => selected.has(r.selectionId)), choices, crypto.randomUUID()))
    },
  }
}

async function commitCsv(books: IDBObjectStore, placements: IDBObjectStore, history: IDBObjectStore,
  csv: Csv, mapping: CsvMapping, reviewed: ReviewedRow[], choices: Record<number, number>, batchId: string) {
  const selected = new Set(reviewed.map(row => row.selectionId))
  const [catalog, keys, arrangement] = await Promise.all([
    readBooks(books), result(books.getAllKeys()), result(placements.getAll()),
  ])
  const key = new Map(catalog.map((book, i) => [book.id, keys[i]]))
  const library = await partition(books, catalog, arrangement)
  const current = reviewCsv(csv, mapping, library).rows.filter(row => selected.has(row.selectionId))
  if (current.every(row => row.imported)) return { library, added: 0 }
  if (!sameSelection(current, reviewed)) {
    throw new ReadingError('Your catalog changed. Review the file again before importing.')
  }
  const existing = new Map(library.books.map(book => [book.id, book]))
  const changed = new Set<CompletedBook>()
  let promoted = false
  const arrivingIds: string[] = []
  const additions = new Map<number, CompletedBook>()
  const selectedReads = new Map<number, { book: CompletedBook; readId: string }>()
  for (const row of current) {
    const { selectionId, status, choices: options, defaultChoice, reason, imported, update, ...record } = row
    if (update) {
      const book = existing.get(update.workId)!
      const read = historyOf(book).reads.find(read => read.id === update.readId)!
      const source = evidence(read)[update.index]
      source.ratingChanges ??= []
      source.ratingChanges.push({ batchId, line: row.line, rating: row.rating, scale: row.scale,
        previousScore: update.state.current })
      read.ratingOverride = update.state.override
      read.rating = proposedRating(row, current, choices).score
      changed.add(book)
      continue
    }
    const index = choices[selectionId] ?? defaultChoice
    const choice = index !== undefined && Number.isInteger(index) ? options?.[index] : undefined
    if (status === 'match' && !choice) throw new ReadingError('Choose how to save row ' + row.line + '.')
    const local = choice?.workId && !existing.has(choice.workId)
      ? library.unfinished?.find(book => book.id === choice.workId && !book.attempts.length) : undefined
    const state = listState(record)
    if (state) {
      const book = local ?? plannedBook(record)
      if (local) book.attempts.push({ id: crypto.randomUUID(), state, percent: 0 })
      else book.attempts[0].state = state
      book.listSource = { ...record, batchId }
      if (local) await result(books.put(book, key.get(book.id)))
      else {
        await result(books.add(book))
        library.unfinished ??= []
        library.unfinished.unshift(book)
      }
      continue
    }
    const linked = choice?.linkSelection ? selectedReads.get(choice.linkSelection) : undefined
    if (choice?.linkSelection && !linked) {
      throw new ReadingError('Select row ' + choice.afterLine + ' with the matching read before linking row ' + row.line + '.')
    }
    let book: CompletedBook
    if (linked) {
      book = linked.book
    } else if (choice?.afterLine) {
      const earlier = additions.get(choice.afterLine)
      if (!earlier) throw new ReadingError('Select row ' + choice.afterLine + ' before adding its reread.')
      book = earlier
    } else if (local) {
      book = firstCompletion(local)
      existing.set(book.id, book)
      promoted = true
      changed.add(book)
      arrivingIds.push(...intendedVolumes([book]).map(volume => volume.book.id))
    } else if (choice?.workId) {
      book = existing.get(choice.workId)!
      changed.add(book)
    } else if (additions.has(row.line)) {
      // Multiple selected dates from one StoryGraph row share a work.
      book = additions.get(row.line)!
    } else {
      book = completedBook({ ...record, completed: true })
      book.readingHistory = { editions: [], reads: [] }
      additions.set(row.line, book)
    }
    book.readingHistory ??= historyOf(book)
    const readId = linked?.readId ?? choice?.readId
    importRead(book.readingHistory, { ...record, batchId }, readId)
    selectedReads.set(selectionId, { book, readId: readId ?? book.readingHistory.reads.at(-1)!.id })
  }
  for (const book of [...changed, ...additions.values()]) {
    validateHistory(book.readingHistory!)
    validateDisplay(book)
    validateJournal(book)
  }
  for (const book of changed) await result(books.put(book, key.get(book.id)))
  for (const book of additions.values()) {
    await result(books.add(book))
    library.books.unshift(book)
    arrivingIds.push(...intendedVolumes([book]).map(volume => volume.book.id))
  }
  const updated = current.filter(row => row.update).length
  const added = current.length - updated
  const receipt: ImportReceipt = {
    batchId, source: current[0].source || 'CSV', date: new Date().toISOString(), added, updated,
    total: csv.records.length,
  }
  await result(history.add(receipt))
  if (arrivingIds.length) {
    return { library: await autoPlaceArrivals(books, placements, arrivingIds), added, updated }
  }
  // A journal-only work may now belong to the completed books.
  return { library: promoted ? await snapshot(books, placements) : await award(books, library), added, updated }
}

export function separateImport(previous: CompletedBook, action: Separation) {
  return transact('readwrite', async (books, placements) => {
    const [catalog, keys] = await Promise.all([readBooks(books), result(books.getAllKeys())])
    const index = catalog.findIndex(book => book.id === previous.id)
    const book = catalog[index]
    if (!book?.readingHistory || JSON.stringify(book) !== JSON.stringify(previous)) {
      throw new ReadingError('This book changed in another tab. Reload to see the latest details.')
    }
    const split = separate(book.readingHistory, action)
    validateHistory(book.readingHistory)
    validateDisplay(book)
    let splitId: string | undefined
    if (split) {
      const other = completedBook({ ...split.record, completed: true })
      // A whole reread can move to a different work. Its notes travel with it.
      const moved = book.journal?.filter(entry => entry.target === `read:${action.readId}`)
      if (action.link === undefined && moved?.length) {
        other.journal = moved
        if (book.excludeAnniversaries) other.excludeAnniversaries = true
        book.journal = book.journal!.filter(entry => !moved.includes(entry))
      }
      validateHistory(split.history)
      validateJournal({ ...other, readingHistory: split.history })
      await result(books.add({ ...other, readingHistory: split.history }))
      splitId = other.id
    }
    validateJournal(book)
    await result(books.put(book, keys[index]))
    if (splitId) {
      return autoPlaceArrivals(books, placements, [splitId])
    }
    return snapshot(books, placements)
  })
}

function editBook(bookId: string, edit: (
  book: CatalogBook, arrangement: DisplayPlacement[], remove: Set<string>, protection: ShelfProtection | undefined,
) => CatalogBook, options?: { autoPlaceNewVolumes?: boolean }) {
  return transact('readwrite', async (books, placements) => {
    // Keep the insertion key and check the edited record under the write lock.
    const [catalog, keys, arrangement, savedProtection] = await Promise.all([
      readBooks(books), result(books.getAllKeys()), result(placements.getAll()),
      result(books.transaction.objectStore(protectionStore).get('rules')),
    ])
    const index = catalog.findIndex(book => book.id === bookId)
    if (index < 0) throw new ReadingError('This book is unavailable. Reload your library.')
    const prevBook = catalog[index]
    const beforeIntended = new Set(prevBook.completed ? intendedVolumes([prevBook]).map(v => v.book.id) : [])
    const remove = new Set<string>()
    const book = edit(prevBook, arrangement, remove, normalizeProtection(savedProtection))
    if (book.readingHistory) validateHistory(book.readingHistory)
    if (book.completed) {
      validateDisplay(book)
      validateBookBindings(book)
    }
    validateAttempts(book.attempts ?? [], book.completed, book.completed ? historyOf(book).reads : [],
      !book.completed && !!book.journalEditions)
    validateJournal(book)
    catalog[index] = book
    // Copies stacked above a removed volume settle onto the one below it.
    const settled = remove.size
      ? [...new Set(arrangement.filter(isShelved).map(placementCaseId))].flatMap(id =>
        settleShelfRemoval(casePlacements(arrangement, id), remove, caseProtection(savedProtection, id)))
      : []
    for (const id of remove) await result(placements.delete(id))
    await result(books.put(book, keys[index]))
    for (const copy of settled) {
      const saved = arrangement.find(p => p.copyId === copy.copyId)!
      if (!samePlacement(saved, copy)) await result(placements.put(copy))
    }
    const next = remove.size
      ? [...settled, ...arrangement.filter(p => !isShelved(p) && !remove.has(p.bookId))]
      : arrangement
    if (remove.size) {
      const store = books.transaction.objectStore(protectionStore)
      const savedGroups: ShelfGroup[] | undefined = await result(store.get('groups'))
      const nextGroups = normalizeGroups(savedGroups, next)
      if (!sameGroups(savedGroups, nextGroups)) await saveShelfGroups(store, nextGroups)
      const completedBooks = catalog.filter((entry): entry is CompletedBook => entry.completed)
      const savedSnapshots: LayoutSnapshot[] | undefined = await result(store.get('snapshots'))
      const nextSnapshots = normalizeLayoutSnapshots(savedSnapshots, completedBooks)
      if (!sameLayoutSnapshots(savedSnapshots, nextSnapshots)) await saveLayoutSnapshots(store, nextSnapshots)
    }
    if (options?.autoPlaceNewVolumes && book.completed) {
      const newVolumeIds = intendedVolumes([book])
        .map(volume => volume.book.id)
        .filter(id => !beforeIntended.has(id))
      if (newVolumeIds.length) {
        return autoPlaceArrivals(books, placements, newVolumeIds)
      }
    }
    return partition(books, catalog, next)
  })
}

export function updateMilestones(action: { seenThrough: Threshold } | { emblem: Threshold | undefined }) {
  return transact('readwrite', async (books, placements) => {
    const library = await snapshot(books, placements)
    const saved = library.milestones
    if (!saved) throw new ReadingError('No decorations earned yet.')
    // A summary opened in an older tab must not dismiss a later award.
    if ('seenThrough' in action) {
      if (action.seenThrough > (saved.seenThrough ?? 0)) saved.seenThrough = action.seenThrough
    } else if (action.emblem === undefined) delete saved.emblem
    else saved.emblem = action.emblem
    if (!validMilestones(saved)) throw new ReadingError('Unknown decoration.')
    await result(books.transaction.objectStore(awards).put(saved, 'works'))
    return library
  })
}

export function setAnniversaries(enabled: boolean) {
  return transact('readwrite', async (books, placements) => {
    await result(books.transaction.objectStore(preferences).put(enabled, 'anniversaries'))
    return snapshot(books, placements)
  })
}

export function setBookPreference(bookId: string, key: 'favorite' | 'excludeAnniversaries', enabled: boolean) {
  return editBook(bookId, book => {
    book[key] = enabled
    return book
  })
}

export function saveNote(bookId: string, previous: JournalEntry | null, note: Note) {
  return editBook(bookId, book => {
    writeNote(book, previous, note)
    return book
  })
}

export async function changeJournalEntry(bookId: string, previous: JournalEntry, action: JournalAction) {
  if (typeof action === 'object' && 'attach' in action) {
    // Detach the original from the file on disk and omit the local filename.
    const original = new Blob([await action.attach.arrayBuffer()], { type: action.attach.type })
    await checkOriginal(original)
    action = { attach: original, caption: action.caption }
  }
  return editBook(bookId, book => {
    changeEntry(book, previous, action)
    return book
  })
}

export type DisplayAction =
  | { type: 'archive' | 'restore' }
  | { type: 'series' | 'genre'; name: string }
  | { type: 'omnibus'; draft: OmnibusDraft | null }
  | { type: 'add'; editionId: string }
  | { type: 'remove' | 'unshelve'; bookId: string }

export function changeDisplay(previous: GuestLibrary, workId: string, action: DisplayAction) {
  const seen = previous.books.find(b => b.id === workId)
  return editBook(workId, (book, arrangement, remove, protection) => {
    if (!book.completed || !seen ||
        JSON.stringify(book.display) !== JSON.stringify(seen.display) ||
        JSON.stringify(completedEditions(book)) !== JSON.stringify(completedEditions(seen))) {
      throw new ReadingError('Display choices changed in another tab. Reload your library.')
    }
    // Classification belongs to the work. Creating a binding here
    // would change the copy identity retained by a pending shelf redo.
    if (action.type === 'series' || action.type === 'genre') {
      const field = action.type
      if (seen[field] !== book[field]) throw new ReadingError('The ' + field + ' changed in another tab. Reload your library.')
      const name = action.name.trim()
      if (name) book[field] = name
      else delete book[field]
      return book
    }
    const copies = volumes(book)
    const display: Display = book.display ?? {
      archived: false, extras: [],
      primaryCopyId: arrangement.find(p => p.bookId === workId)?.copyId ?? crypto.randomUUID(),
    }
    if (action.type !== 'omnibus' && display.archived !== (action.type === 'restore')) {
      throw new ReadingError('Unavailable display choice.')
    }
    switch (action.type) {
      case 'omnibus': {
        if (action.draft === null) delete display.omnibus
        else display.omnibus = saveOmnibus(action.draft, display.primaryCopyId, display.omnibus)
        const retained = new Set(volumes({ ...book, display }).map(v => v.book.id))
        for (const copy of copies) if (!retained.has(copy.book.id)) remove.add(copy.book.id)
        break
      }
      case 'archive':
        display.archived = true
        for (const copy of copies) remove.add(copy.book.id)
        break
      case 'restore':
        display.archived = false
        break
      case 'add':
        if (action.editionId === copies[0].edition?.id) throw new ReadingError('Already the primary edition.')
        display.extras.push({ editionId: action.editionId, copyId: crypto.randomUUID() })
        break
      case 'remove':
      case 'unshelve': {
        const copy = copies.find(v => v.book.id === action.bookId)
        if (!copy || (action.type === 'remove' && !copy.extra)) throw new ReadingError('Unknown copy.')
        if (action.type === 'unshelve') {
          const current = arrangement.find(p => p.bookId === action.bookId)
          if (current && isShelved(current)) {
            if (onLockedShelf(protection, current)) {
              throw new PlacementConflict(`Shelf ${current.shelf} is locked. Unlock it before unshelving books from this shelf.`)
            }
            if (current.locked) {
              throw new PlacementConflict('This book is locked. Unlock it before unshelving.')
            }
          }
        }
        if (action.type === 'remove') display.extras = display.extras.filter(e => e.copyId !== copy.copyId)
        remove.add(action.bookId)
        break
      }
      default: throw new ReadingError('Unknown display choice.')
    }
    for (const id of remove) {
      const before = previous.placements.find(p => p.bookId === id)
      const now = arrangement.find(p => p.bookId === id)
      const unchanged = before && now ? samePlacement(before, now) : !before && !now
      if (!unchanged || (!now && action.type === 'unshelve')) {
        throw new PlacementConflict('The arrangement changed. Reload to see the latest positions.')
      }
    }
    let nextBindings = book.bindings
    if (nextBindings) {
      const allowed = allowedBindingKeys({ ...book, display })
      const kept = Object.fromEntries(Object.entries(nextBindings).filter(([key]) => allowed.has(key)))
      nextBindings = Object.keys(kept).length ? kept : undefined
    }
    const { bindings: _dropped, ...restBook } = book
    return { ...restBook, display, ...(nextBindings ? { bindings: nextBindings } : {}) }
  }, { autoPlaceNewVolumes: action.type === 'restore' || action.type === 'add' || action.type === 'omnibus' })
}

export async function saveVolumeBinding(
  workId: string,
  volumeBookId: string,
  update: { binding?: BindingCustomization | null; recordedDimensions?: Dimensions | null },
) {
  let detachedBinding = update.binding
  if (detachedBinding && (detachedBinding.coverImage || detachedBinding.spineImage)) {
    const coverImage = detachedBinding.coverImage
      ? new Blob([await detachedBinding.coverImage.arrayBuffer()], { type: detachedBinding.coverImage.type })
      : undefined
    if (coverImage) await checkOriginal(coverImage)
    const spineImage = detachedBinding.spineImage
      ? new Blob([await detachedBinding.spineImage.arrayBuffer()], { type: detachedBinding.spineImage.type })
      : undefined
    if (spineImage) await checkOriginal(spineImage)
    detachedBinding = {
      ...detachedBinding,
      ...(coverImage ? { coverImage } : {}),
      ...(spineImage ? { spineImage } : {}),
    }
  }
  return editBook(workId, book => {
    if (!book.completed) throw new ReadingError('Confirm your first completion before customizing this binding.')
    if (!volumes(book).some(v => v.book.id === volumeBookId)) {
      throw new ReadingError('This copy is unavailable. Reload your library.')
    }
    const key = volumeBindingKey(workId, volumeBookId)
    const nextBindings: BookBindings = { ...(book.bindings ?? {}) }
    const entry = { ...(nextBindings[key] ?? {}) }
    if (update.binding === null) {
      delete entry.binding
    } else if (detachedBinding) {
      const normalized = normalizeBindingCustomization(volumeBookId, detachedBinding)
      if (normalized) entry.binding = normalized
      else delete entry.binding
    }
    if (update.recordedDimensions === null) {
      delete entry.recordedDimensions
    } else if (update.recordedDimensions !== undefined) {
      if (!isValidDimensions(update.recordedDimensions)) {
        throw new ReadingError('Enter valid whole-millimetre dimensions.')
      }
      entry.recordedDimensions = { ...update.recordedDimensions }
    }
    if (entry.binding || entry.recordedDimensions || entry.enrichment) nextBindings[key] = entry
    else delete nextBindings[key]
    const { bindings: _prev, ...rest } = book
    return Object.keys(nextBindings).length ? { ...rest, bindings: nextBindings } : rest
  })
}

/** Rewrites the listed volumes' binding records, merging copies that share a work. */
async function updateBindings(
  books: IDBObjectStore,
  updates: { bookId: string; binding: (current: BindingCustomization | undefined) => BindingCustomization | undefined }[],
) {
  const [catalog, keys] = await Promise.all([readBooks(books), result(books.getAllKeys())])
  const changed = new Map<string, CompletedBook>()
  for (const { bookId, binding } of updates) {
    const workId = bookId.split(':')[0]
    const book = changed.get(workId) ??
      catalog.find((entry): entry is CompletedBook => entry.completed && entry.id === workId)
    if (!book || !volumes(book).some(v => v.book.id === bookId)) {
      throw new ReadingError('This copy is unavailable. Reload your library.')
    }
    const key = volumeBindingKey(workId, bookId)
    const nextBindings: BookBindings = { ...(book.bindings ?? {}) }
    const entry = { ...(nextBindings[key] ?? {}) }
    const next = binding(entry.binding)
    if (next) entry.binding = next
    else delete entry.binding
    if (entry.binding || entry.recordedDimensions || entry.enrichment) nextBindings[key] = entry
    else delete nextBindings[key]
    const { bindings: _prev, ...rest } = book
    changed.set(workId, Object.keys(nextBindings).length ? { ...rest, bindings: nextBindings } : rest)
  }
  for (const [workId, book] of changed) {
    validateBookBindings(book)
    await result(books.put(book, keys[catalog.findIndex(entry => entry.id === workId)]))
  }
}

const leaveSeries = (bookId: string, current: BindingCustomization | undefined) => {
  const { series: _series, ...rest } = current ?? {}
  return normalizeBindingCustomization(bookId, rest)
}

/**
 * Coordinate an ordered set's bindings and save it as a shelf group. Appearance only:
 * placements and recorded dimensions stay as they are.
 */
export async function applySeriesCoordination(
  bookIds: string[],
  plan: SeriesAppearancePlan,
  options: { groupId?: string; groupName?: string } = {},
): Promise<GuestLibrary> {
  let detached = plan
  if (plan.panorama === 'custom' && plan.panoramaImage) {
    const panoramaImage = new Blob([await plan.panoramaImage.arrayBuffer()], { type: plan.panoramaImage.type })
    await checkOriginal(panoramaImage)
    detached = { ...plan, panoramaImage }
  }
  return transact('readwrite', async (books, placements) => {
    const library = await snapshot(books, placements)
    const existing = library.groups ?? []
    const draft = planShelfGroup(library.placements, bookIds)
    if (options.groupId && !existing.some(g => g.id === options.groupId)) {
      throw new PlacementConflict('This group changed. Reload your library.')
    }
    const members = new Set(draft.copyIds)
    const previous = existing.find(g => g.id === options.groupId) ??
      existing.find(g => g.copyIds.length === members.size && g.copyIds.every(id => members.has(id)))
    const name = (options.groupName ?? detached.setName ?? previous?.name)?.trim()
    const group: ShelfGroup = { id: previous?.id ?? draft.id, ...(name ? { name } : {}), copyIds: draft.copyIds }
    const updates = buildSeriesBindings(library, bookIds, detached, group.id)
    const selected = new Set(updates.map(u => u.bookId))
    // Volumes dropped from this set give up their place in it.
    const dropped = intendedVolumes(library.books).map(v => v.book).filter(book =>
      !selected.has(book.id) &&
      book.bindings?.[volumeBindingKeyFromBookId(book.id)]?.binding?.series?.setId === group.id)
    await updateBindings(books, [
      ...updates.map(u => ({ bookId: u.bookId, binding: () => u.binding })),
      ...dropped.map(book => ({
        bookId: book.id,
        binding: (current?: BindingCustomization) => leaveSeries(book.id, current),
      })),
    ])
    const remaining = existing.filter(g => g.id !== group.id && !g.copyIds.some(id => members.has(id)))
    await saveShelfGroups(
      books.transaction.objectStore(protectionStore),
      normalizeGroups([...remaining, group], library.placements),
    )
    return snapshot(books, placements)
  })
}

export function clearSeriesCoordination(
  bookIds: string[],
  options: { restoreAutomatic?: boolean } = {},
): Promise<GuestLibrary> {
  return transact('readwrite', async (books, placements) => {
    await updateBindings(books, [...new Set(bookIds)].map(bookId => ({
      bookId,
      binding: (current?: BindingCustomization) =>
        options.restoreAutomatic ? undefined : leaveSeries(bookId, current),
    })))
    return snapshot(books, placements)
  })
}

export async function applyEditionEnrichment(
  workId: string,
  volumeBookId: string,
  input: {
    match: EnrichmentMatch
    selectedFields: EnrichmentFieldKey[]
    editionId?: string
    enrichedAt?: string
  },
): Promise<GuestLibrary> {
  const selected = [...new Set(input.selectedFields)]
  if (!selected.length) {
    throw new ReadingError('Select at least one edition field or cover artwork to apply.')
  }
  const selectedSet = new Set(selected)
  let coverBlob: Blob | undefined
  if (selectedSet.has('coverImage')) {
    if (input.match.cover.permission !== 'permitted' || !input.match.cover.blob) {
      throw new ReadingError('Provider cover artwork is unavailable or restricted for this match.')
    }
    coverBlob = new Blob([await input.match.cover.blob.arrayBuffer()], { type: input.match.cover.blob.type })
    await checkOriginal(coverBlob)
  }

  return editBook(workId, book => {
    if (!book.completed) throw new ReadingError('Confirm your first completion before enriching this edition.')
    const volume = volumes(book).find(v => v.book.id === volumeBookId)
    if (!volume) throw new ReadingError('This copy is unavailable. Reload your library.')

    const isPrimaryEditable = volumeBookId === workId && !book.display?.omnibus?.split
    const next: CompletedBook = { ...book }
    const applied: EnrichmentFieldKey[] = []

    if (selectedSet.has('title')) {
      if (!isPrimaryEditable) throw new ReadingError('Title can only be enriched for the whole work.')
      const title = input.match.title.trim()
      if (!title) throw new ReadingError('Matched title cannot be empty.')
      next.title = title
      applied.push('title')
    }
    if (selectedSet.has('author')) {
      if (!isPrimaryEditable) throw new ReadingError('Author can only be enriched for the whole work.')
      const author = input.match.author.trim()
      if (!author) throw new ReadingError('Matched author cannot be empty.')
      next.author = author
      applied.push('author')
    }
    if (selectedSet.has('genre')) {
      if (!isPrimaryEditable || !input.match.genre?.trim()) {
        throw new ReadingError('Matched genre is unavailable for this copy.')
      }
      next.genre = input.match.genre.trim()
      applied.push('genre')
    }
    if (selectedSet.has('series')) {
      if (!isPrimaryEditable || !input.match.series?.trim()) {
        throw new ReadingError('Matched series is unavailable for this copy.')
      }
      next.series = input.match.series.trim()
      applied.push('series')
    }
    if (selectedSet.has('editionName')) {
      const proposedName = input.match.editionName?.trim()
      if (!proposedName) throw new ReadingError('Matched edition name is unavailable.')
      const history = structuredClone(historyOf(book))
      const targetId = input.editionId ?? volume.edition?.id
      const existingTarget = targetId ? history.editions.find(e => e.id === targetId) : undefined
      if (existingTarget) {
        existingTarget.name = proposedName
      } else {
        const format = input.match.format ?? 'Print'
        const sameEdition = history.editions.find(e => e.format === format && e.name === proposedName)
        let attachId = sameEdition?.id
        if (!attachId) {
          const created: Edition = { id: crypto.randomUUID(), format, name: proposedName }
          history.editions.push(created)
          attachId = created.id
        }
        let attached = false
        for (const read of history.reads) {
          if (!read.editionIds.length) {
            read.editionIds = [attachId]
            attached = true
          }
        }
        if (!attached && history.reads[0] && !history.reads[0].editionIds.includes(attachId)) {
          history.reads[0].editionIds = [...history.reads[0].editionIds, attachId]
        }
      }
      validateHistory(history)
      next.readingHistory = history
      applied.push('editionName')
    }

    const key = volumeBindingKey(workId, volumeBookId)
    const nextBindings: BookBindings = { ...(book.bindings ?? {}) }
    const entry = { ...(nextBindings[key] ?? {}) }

    if (selectedSet.has('recordedDimensions')) {
      if (!input.match.dimensions || !isValidDimensions(input.match.dimensions)) {
        throw new ReadingError('Enter valid whole-millimetre dimensions.')
      }
      entry.recordedDimensions = { ...input.match.dimensions }
      applied.push('recordedDimensions')
    }

    if (coverBlob) {
      const draftBinding: BindingCustomization = {
        ...(entry.binding ?? {}),
        coverImage: coverBlob,
        ...(input.match.cover.squareArt !== undefined ? { frameSquareArt: input.match.cover.squareArt } : {}),
      }
      const normalized = normalizeBindingCustomization(volumeBookId, draftBinding)
      if (normalized) entry.binding = normalized
      applied.push('coverImage')
    }

    const prev = entry.enrichment
    let nextIsbn = prev?.isbn
    if (selectedSet.has('isbn')) {
      const parsedIsbn = normalizeIsbn(input.match.isbn)
      if (!parsedIsbn) throw new ReadingError('Matched ISBN is invalid or unavailable.')
      nextIsbn = parsedIsbn
      applied.push('isbn')
    }
    let nextPublisher = prev?.publisher
    if (selectedSet.has('publisher')) {
      const publisher = input.match.publisher?.trim()
      if (!publisher) throw new ReadingError('Matched publisher is unavailable.')
      nextPublisher = publisher
      applied.push('publisher')
    }
    let nextPublishYear = prev?.publishYear
    if (selectedSet.has('publishYear')) {
      if (input.match.publishYear === undefined) throw new ReadingError('Matched publish year is unavailable.')
      nextPublishYear = input.match.publishYear
      applied.push('publishYear')
    }
    let nextPages = prev?.pages
    if (selectedSet.has('pages')) {
      if (input.match.pages === undefined) throw new ReadingError('Matched page count is unavailable.')
      nextPages = input.match.pages
      applied.push('pages')
    }

    const artworkStatus: EditionEnrichment['artworkStatus'] = coverBlob
      ? 'applied'
      : input.match.cover.permission === 'restricted'
        ? 'restricted'
        : input.match.cover.permission === 'missing'
          ? 'missing'
          : entry.binding?.coverImage
            ? 'kept-reader'
            : 'unchanged'

    entry.enrichment = {
      provider: input.match.source.trim(),
      recordId: input.match.id.trim(),
      ...(input.match.sourceUrl ? { sourceUrl: input.match.sourceUrl } : {}),
      matchedTitle: input.match.title.trim(),
      matchedAuthor: input.match.author.trim(),
      enrichedAt: input.enrichedAt ?? new Date().toISOString(),
      ...(nextIsbn ? { isbn: nextIsbn } : {}),
      ...(nextPublisher ? { publisher: nextPublisher } : {}),
      ...(nextPublishYear !== undefined ? { publishYear: nextPublishYear } : {}),
      ...(nextPages !== undefined ? { pages: nextPages } : {}),
      appliedFields: applied,
      artworkStatus,
    }
    nextBindings[key] = entry
    next.bindings = nextBindings
    validateBookBindings(next)
    return next
  })
}

function firstCompletion({ journalEditions = [], ...book }: UnfinishedBook): CompletedBook {
  return { ...book, completed: true, readingHistory: { editions: journalEditions, reads: [] } }
}

export function trackReading(previous: CatalogBook, action: ReadingAction) {
  return editBook(previous.id, book => {
    const attempts = book.attempts ?? []
    const last = attempts.at(-1)
    const seen = previous.attempts?.at(-1)
    if (book.completed !== previous.completed || last?.id !== seen?.id || last?.state !== seen?.state ||
        last?.percent !== seen?.percent ||
        (book.completed && previous.completed && historyOf(book).reads.length !== historyOf(previous).reads.length)) {
      throw new ReadingError('Reading changed in another tab. Reload to see the latest progress.')
    }
    const finished = updateAttempts(attempts, action)
    if (!finished) return { ...book, attempts }
    const completed = book.completed ? book : firstCompletion(book)
    const readingHistory = historyOf(completed)
    readingHistory.reads.push({ id: finished.id, editionIds: [], started: null, finished: null })
    return { ...completed, readingHistory, attempts }
  }, { autoPlaceNewVolumes: !previous.completed })
}

export function saveOverallRating(previous: CompletedBook, rating: number | null) {
  return editBook(previous.id, book => {
    if (!book.completed) throw new ReadingError('Confirm your first completion before rating this book.')
    const history = historyOf(book)
    if (history.overallOverride !== historyOf(previous).overallOverride) {
      throw new ReadingError('The overall rating changed in another tab. Reload to see the latest score.')
    }
    if (rating === null) delete history.overallOverride
    else history.overallOverride = rating
    return { ...book, readingHistory: history }
  })
}

type ReadDetails = Pick<Read, 'started' | 'finished' | 'editionIds' | 'rating' | 'pages' | 'audioMinutes'>

export function saveRead(bookId: string, previous: Read | null, details: ReadDetails, additions: Edition[],
  policy?: { override: boolean; preferred?: string }): Promise<GuestLibrary> {
  return editBook(bookId, book => {
    if (!book.completed) throw new ReadingError('Confirm your first completion before editing reads.')
    const history = historyOf(book)
    const { started, finished, editionIds, rating } = details
    const changes = { started, finished, editionIds, ...(rating !== undefined && { rating }),
      ...('pages' in details && { pages: details.pages }),
      ...('audioMinutes' in details && { audioMinutes: details.audioMinutes }) }
    if (previous) {
      const saved = history.reads.find(read => read.id === previous.id)
      if (!saved || saved.started !== previous.started || saved.finished !== previous.finished ||
          saved.rating !== previous.rating ||
          JSON.stringify(saved.pages) !== JSON.stringify(previous.pages) ||
          JSON.stringify(saved.audioMinutes) !== JSON.stringify(previous.audioMinutes) ||
          (policy && JSON.stringify(ratingState(saved)) !== JSON.stringify(ratingState(previous))) ||
          saved.editionIds.length !== previous.editionIds.length ||
          saved.editionIds.some((id, i) => id !== previous.editionIds[i])) {
        throw new ReadingError('This read changed in another tab. Reload to see the latest details.')
      }
      if (saved.csv) {
        if (started !== saved.started) saved.startedOverride = true
        if (finished !== saved.finished) saved.finishedOverride = true
        if (editionIds.length !== saved.editionIds.length || editionIds.some(id => !saved.editionIds.includes(id))) {
          const selected = editionIds.filter(id => !saved.editionIds.includes(id) || saved.readerEditionIds?.includes(id))
          const removedBase = saved.editionIds.some(id => !editionIds.includes(id) && !saved.linkedEditionIds?.includes(id))
          if (selected.length || removedBase || saved.readerEditionIds) saved.readerEditionIds = selected
        }
      }
      if (saved.linkedEditionIds) {
        saved.linkedEditionIds = saved.linkedEditionIds.filter(id => editionIds.includes(id))
      }
      const changedRating = rating !== undefined && (saved.rating ?? null) !== rating
      const wasProtected = protectedRating(saved)
      Object.assign(saved, changes)
      if (policy) {
        if (policy.preferred) saved.preferredSource = policy.preferred
        else delete saved.preferredSource
        saved.ratingOverride = policy.override
        if (!policy.override) {
          saved.rating = resolveRating({ ...ratingState(saved), current: previous.rating ?? null }).score
        }
      } else if (changedRating || wasProtected) saved.ratingOverride = true
    } else {
      history.reads.push({ ...changes, id: crypto.randomUUID() })
    }
    history.editions.push(...additions)
    return { ...book, readingHistory: history }
  })
}

export async function exportCatalog(unsaved?: BookInput) {
  const library = await openLibrary()
  if (unsaved?.completed) library.books.unshift(completedBook(unsaved))
  else if (unsaved) (library.unfinished ??= []).unshift(plannedBook(unsaved))
  return encodeCatalog(library)
}

export class CatalogOccupied extends Error {}

export async function restoreCatalog(file: string) {
  const library = await verifyCatalog(file)
  return transact('readwrite', async (books, placements) => {
    // Check under the write lock, even if the preview saw an empty browser.
    const rules = books.transaction.objectStore(protectionStore)
    const colStore = books.transaction.objectStore(collectionsStore)
    if (await result(books.count()) || await result(placements.count()) ||
        await result(rules.count()) || await result(colStore.count())) {
      throw new CatalogOccupied('Restore in an empty guest library to protect your current books.')
    }
    // Undoing every imported book can leave decorations in an otherwise empty catalog.
    const bookcases = normalizeBookcases(library.bookcases)
    if (bookcases) await result(rules.put(bookcases, 'bookcases'))
    const store = books.transaction.objectStore(awards)
    const local: Milestones | undefined = await result(store.get('works'))
    if (library.milestones) {
      const restored = library.milestones
      if (local) {
        if (local.earnedThrough > restored.earnedThrough) restored.earnedThrough = local.earnedThrough
        if (local.seenThrough && local.seenThrough > (restored.seenThrough ?? 0)) restored.seenThrough = local.seenThrough
        if (local.emblem && !restored.emblem) restored.emblem = local.emblem
      }
      await result(store.put(restored, 'works'))
    }
    await result(books.transaction.objectStore(preferences).put(library.anniversaries === true, 'anniversaries'))
    const normalizedProtection = normalizeProtection(library.protection)
    if (normalizedProtection) await result(rules.put(normalizedProtection, 'rules'))
    const normalizedGroups = normalizeGroups(library.groups, library.placements)
    if (normalizedGroups) await result(rules.put(normalizedGroups, 'groups'))
    const normalizedSnapshots = normalizeLayoutSnapshots(library.layoutSnapshots, library.books)
    if (normalizedSnapshots) await result(rules.put(normalizedSnapshots, 'snapshots'))
    const validWorkIds = new Set([...library.books, ...(library.unfinished ?? [])].map(book => book.id))
    const normalizedCollections = normalizeCollections(library.collections, validWorkIds)
    if (normalizedCollections) await result(colStore.put(normalizedCollections, 'list'))
    const normalizedRules = normalizePlacementRules(library.placementRules, normalizedCollections, validWorkIds)
    if (normalizedRules) await result(rules.put(normalizedRules, 'placement-rules'))
    for (const book of library.books.reverse()) await result(books.add(book))
    for (const book of library.unfinished?.reverse() ?? []) await result(books.add(book))
    for (const copy of library.placements) await result(placements.add(copy))
    return snapshot(books, placements)
  })
}

function normalize(text: string) {
  return text.normalize('NFKC').toUpperCase().trim().replace(/\s+/g, ' ')
}

export function matchingVolume(book: CompletedBook, query: string) {
  const term = normalize(query)
  const copies = volumes(book)
  return copies.find(copy => normalize(copy.book.title).includes(term))?.book ?? copies[0].book
}

export function searchCompletedBooks(books: CompletedBook[], query: string) {
  const term = normalize(query)
  if (!term) return books
  return books.filter(book => normalize(book.title).includes(term) || normalize(book.author).includes(term) ||
    book.display?.omnibus?.works.some(work => normalize(work.title).includes(term)))
}

async function saveProtectionRules(store: IDBObjectStore, protection: ShelfProtection | undefined) {
  const normalized = normalizeProtection(protection)
  if (normalized) await result(store.put(normalized, 'rules'))
  else await result(store.delete('rules'))
}

async function saveShelfGroups(store: IDBObjectStore, groups: ShelfGroup[] | undefined) {
  if (groups?.length) await result(store.put(groups, 'groups'))
  else await result(store.delete('groups'))
}

async function saveLayoutSnapshots(store: IDBObjectStore, snapshots: LayoutSnapshot[] | undefined) {
  if (snapshots?.length) await result(store.put(snapshots, 'snapshots'))
  else await result(store.delete('snapshots'))
}

async function saveCollections(store: IDBObjectStore, collections: ReaderCollection[] | undefined) {
  if (collections?.length) await result(store.put(collections, 'list'))
  else await result(store.delete('list'))
}

async function savePlacementRulesStore(store: IDBObjectStore, rules: PlacementRules | undefined) {
  if (rules) await result(store.put(rules, 'placement-rules'))
  else await result(store.delete('placement-rules'))
}

function mutateCollections(
  update: (current: ReaderCollection[], library: GuestLibrary, validWorkIds: Set<string>) => ReaderCollection[] | undefined,
) {
  return transact('readwrite', async (books, placements) => {
    const library = await snapshot(books, placements)
    const validWorkIds = new Set(allWorks(library).map(book => book.id))
    const next = update(structuredClone(library.collections ?? []), library, validWorkIds)
    validateCollections(next, validWorkIds)
    await saveCollections(books.transaction.objectStore(collectionsStore), next)
    const rulesStore = books.transaction.objectStore(protectionStore)
    const savedRules: PlacementRules | undefined = await result(rulesStore.get('placement-rules'))
    const nextRules = normalizePlacementRules(savedRules, next, validWorkIds)
    if (!samePlacementRules(savedRules, nextRules)) {
      await savePlacementRulesStore(rulesStore, nextRules)
    }
    return snapshot(books, placements)
  })
}

function mutatePlacementRules(
  update: (current: PlacementRules, library: GuestLibrary, validWorkIds: Set<string>) => PlacementRules | undefined,
) {
  return transact('readwrite', async (books, placements) => {
    const library = await snapshot(books, placements)
    const validWorkIds = new Set(allWorks(library).map(book => book.id))
    const draft = update(structuredClone(library.placementRules ?? {}), library, validWorkIds)
    const normalized = normalizePlacementRules(draft, library.collections, validWorkIds)
    validatePlacementRules(normalized, library.collections, validWorkIds)
    await savePlacementRulesStore(books.transaction.objectStore(protectionStore), normalized)
    return snapshot(books, placements)
  })
}

export function savePlacementRules(rules: PlacementRules | undefined): Promise<GuestLibrary> {
  return mutatePlacementRules((_, library, validWorkIds) => {
    validatePlacementRules(rules, library.collections, validWorkIds)
    return rules
  })
}

export function setBookcasePlacementRule(rule: {
  mode?: OrganizationMode
  order?: OrganizationOrder
  density?: DensityPresetId
}): Promise<GuestLibrary> {
  return mutatePlacementRules(current => {
    const next = { ...current }
    if (rule.mode !== undefined) next.bookcaseMode = rule.mode
    if (rule.order !== undefined) next.bookcaseOrder = rule.order
    if (rule.density !== undefined) next.bookcaseDensity = rule.density
    return next
  })
}

export function setShelfPlacementRule(
  shelf: number,
  rule: { mode?: OrganizationMode; order?: OrganizationOrder; density?: DensityPresetId } | null,
): Promise<GuestLibrary> {
  if (!isValidShelfNumber(shelf)) {
    return Promise.reject(new PlacementConflict('Choose a shelf on the bookcase.'))
  }
  return mutatePlacementRules(current => {
    const existing = (current.shelfRules ?? []).find(entry => entry.shelf === shelf)
    const others = (current.shelfRules ?? []).filter(entry => entry.shelf !== shelf)
    if (rule === null) {
      return { ...current, shelfRules: others }
    }
    const mode = 'mode' in rule ? rule.mode : existing?.mode
    const order = 'order' in rule ? rule.order : existing?.order
    const density = 'density' in rule ? rule.density : existing?.density
    const merged: ShelfPlacementRule = {
      shelf,
      ...(mode !== undefined ? { mode } : {}),
      ...(order !== undefined ? { order } : {}),
      ...(density !== undefined ? { density } : {}),
    }
    const hasOverride = merged.mode !== undefined || merged.order !== undefined || merged.density !== undefined
    return {
      ...current,
      shelfRules: hasOverride ? [...others, merged] : others,
    }
  })
}

export function assignCollectionDestination(
  collectionId: string,
  target: DestinationLocation | null,
  priority = 1,
): Promise<GuestLibrary> {
  return mutatePlacementRules((current, library) => {
    if (!(library.collections ?? []).some(col => col.id === collectionId)) {
      throw new ReadingError('This collection is unavailable. Reload your library.')
    }
    const others = (current.assignments ?? []).filter(entry => entry.collectionId !== collectionId)
    if (target === null) {
      return { ...current, assignments: others }
    }
    if (!Number.isInteger(priority) || priority < 1 || priority > 99) {
      throw new ReadingError('Collection priority must be a whole number from 1 to 99.')
    }
    if (target.scope === 'shelf' && !isValidShelfNumber(target.shelf)) {
      throw new ReadingError('Choose a valid shelf destination.')
    }
    return {
      ...current,
      assignments: [...others, { collectionId, target, priority }],
    }
  })
}

export function resolveDestinationReview(workId: string, collectionId: string | null): Promise<GuestLibrary> {
  return mutatePlacementRules((current, library) => {
    if (!library.books.some(book => book.id === workId)) {
      throw new ReadingError('Choose a completed book from your library.')
    }
    const decisions = (current.decisions ?? []).filter(entry => entry.workId !== workId)
    if (collectionId === null) {
      return { ...current, decisions }
    }
    const resolution = resolveWorkDestination(library, workId)
    if (resolution.tied.length < 2) {
      throw new ReadingError('This book does not currently have competing collection destinations.')
    }
    if (!resolution.tied.some(entry => entry.collectionId === collectionId)) {
      throw new ReadingError('Choose one of the competing collections for this book.')
    }
    decisions.push({
      workId,
      collectionId,
      competingIds: resolution.tied.map(entry => entry.collectionId).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    })
    return { ...current, decisions }
  })
}

export function applyAutomaticPlacements(bookIds?: string[]): Promise<GuestLibrary> {
  return transact('readwrite', async (books, placements) => {
    const library = await snapshot(books, placements)
    const placed = new Set(library.placements.map(copy => copy.bookId))
    const filterSet = bookIds ? new Set(bookIds) : undefined
    const waitingIds = intendedVolumes(library.books)
      .map(volume => volume.book.id)
      .filter(id => !placed.has(id) && (!filterSet || filterSet.has(id)))
    return autoPlaceArrivals(books, placements, waitingIds)
  })
}

export function createManualCollection(name: string, workIds: string[] = []): Promise<GuestLibrary> {
  const trimmed = name.trim()
  if (!trimmed) return Promise.reject(new ReadingError('Enter a collection name.'))
  return mutateCollections((current, _, validWorkIds) => {
    const uniqueIds = [...new Set(workIds)]
    if (uniqueIds.some(id => !validWorkIds.has(id))) {
      throw new ReadingError('Choose books from your library.')
    }
    current.push({ id: crypto.randomUUID(), kind: 'manual', name: trimmed, workIds: uniqueIds })
    return current
  })
}

export function createSmartCollection(name: string, criteria: CollectionCriteria): Promise<GuestLibrary> {
  const trimmed = name.trim()
  if (!trimmed) return Promise.reject(new ReadingError('Enter a collection name.'))
  let normalized: CollectionCriteria
  try {
    normalized = normalizeCriteria(criteria)
  } catch (error) {
    return Promise.reject(error)
  }
  return mutateCollections(current => {
    current.push({ id: crypto.randomUUID(), kind: 'smart', name: trimmed, criteria: normalized })
    return current
  })
}

export function updateCollection(
  collectionId: string,
  update: { name: string; criteria?: CollectionCriteria },
): Promise<GuestLibrary> {
  const trimmed = update.name.trim()
  if (!trimmed) return Promise.reject(new ReadingError('Enter a collection name.'))
  return mutateCollections(current => {
    const index = current.findIndex(c => c.id === collectionId)
    if (index < 0) throw new ReadingError('This collection is unavailable. Reload your library.')
    const existing = current[index]
    if (existing.kind === 'manual') {
      if (update.criteria !== undefined) {
        throw new ReadingError('Manual collections do not use filter rules.')
      }
      current[index] = { ...existing, name: trimmed }
    } else {
      const criteria = update.criteria !== undefined ? normalizeCriteria(update.criteria) : existing.criteria
      current[index] = { ...existing, name: trimmed, criteria }
    }
    return current
  })
}

export function deleteCollection(collectionId: string): Promise<GuestLibrary> {
  return mutateCollections(current => {
    if (!current.some(c => c.id === collectionId)) {
      throw new ReadingError('This collection is unavailable. Reload your library.')
    }
    const remaining = current.filter(c => c.id !== collectionId)
    return remaining.length ? remaining : undefined
  })
}

export function addWorkToCollection(collectionId: string, workId: string): Promise<GuestLibrary> {
  return mutateCollections((current, _, validWorkIds) => {
    if (!validWorkIds.has(workId)) throw new ReadingError('This book is unavailable. Reload your library.')
    const collection = current.find(c => c.id === collectionId)
    if (!collection) throw new ReadingError('This collection is unavailable. Reload your library.')
    if (collection.kind === 'manual') {
      if (!collection.workIds.includes(workId)) collection.workIds.push(workId)
    } else if (collection.excludedWorkIds?.includes(workId)) {
      const next = collection.excludedWorkIds.filter(id => id !== workId)
      if (next.length) collection.excludedWorkIds = next
      else delete collection.excludedWorkIds
    } else {
      throw new ReadingError('Saved filters add matching titles automatically. Edit the filter rules or the book’s details instead.')
    }
    return current
  })
}

export function removeWorkFromCollection(collectionId: string, workId: string): Promise<GuestLibrary> {
  return mutateCollections((current, _, validWorkIds) => {
    if (!validWorkIds.has(workId)) throw new ReadingError('This book is unavailable. Reload your library.')
    const collection = current.find(c => c.id === collectionId)
    if (!collection) throw new ReadingError('This collection is unavailable. Reload your library.')
    if (collection.kind === 'manual') {
      collection.workIds = collection.workIds.filter(id => id !== workId)
    } else {
      const excluded = collection.excludedWorkIds ?? []
      if (!excluded.includes(workId)) collection.excludedWorkIds = [...excluded, workId]
    }
    return current
  })
}

export function restoreWorkToSmartCollection(collectionId: string, workId: string): Promise<GuestLibrary> {
  return mutateCollections((current, _, validWorkIds) => {
    if (!validWorkIds.has(workId)) throw new ReadingError('This book is unavailable. Reload your library.')
    const collection = current.find(c => c.id === collectionId)
    if (!collection || collection.kind !== 'smart') {
      throw new ReadingError('This saved filter is unavailable. Reload your library.')
    }
    if (collection.excludedWorkIds) {
      const next = collection.excludedWorkIds.filter(id => id !== workId)
      if (next.length) collection.excludedWorkIds = next
      else delete collection.excludedWorkIds
    }
    return current
  })
}

export function saveShelfGroup(bookIds: string[], name?: string) {
  return transact('readwrite', async (books, placements) => {
    const library = await snapshot(books, placements)
    const group = planShelfGroup(library.placements, bookIds, name)
    const selected = new Set(group.copyIds)
    const remaining = (library.groups ?? []).filter(g => !g.copyIds.some(id => selected.has(id)))
    await saveShelfGroups(
      books.transaction.objectStore(protectionStore),
      normalizeGroups([...remaining, group], library.placements),
    )
    return snapshot(books, placements)
  })
}

export function ungroupCopies(groupId: string) {
  return transact('readwrite', async (books, placements) => {
    const library = await snapshot(books, placements)
    const existing = library.groups ?? []
    if (!existing.some(g => g.id === groupId)) {
      throw new PlacementConflict('This group changed. Reload your library.')
    }
    await saveShelfGroups(
      books.transaction.objectStore(protectionStore),
      normalizeGroups(existing.filter(g => g.id !== groupId), library.placements),
    )
    return snapshot(books, placements)
  })
}

export function setShelfLocked(shelf: number, locked: boolean, caseId?: string) {
  return transact('readwrite', async (books, placements) => {
    const library = await snapshot(books, placements)
    const target = requireBookcase(library, caseId)
    if (!shelfNumbers(caseConfig(library, target)).includes(shelf)) {
      throw new PlacementConflict('Choose a shelf on the bookcase.')
    }
    const current = caseProtection(library.protection, target)
    const lockedShelves = locked
      ? [...current.lockedShelves, shelf]
      : current.lockedShelves.filter(s => s !== shelf)
    await saveProtectionRules(books.transaction.objectStore(protectionStore),
      replaceCaseProtection(library.protection, target, { ...current, lockedShelves }))
    return snapshot(books, placements)
  })
}

export function setBookLocked(bookId: string, locked: boolean) {
  return transact('readwrite', async (books, placements) => {
    const library = await snapshot(books, placements)
    const copy = library.placements.find(p => p.bookId === bookId)
    if (!copy || !isShelved(copy)) {
      throw new PlacementConflict('Choose a shelved book to lock.')
    }
    if (onLockedShelf(library.protection, copy)) {
      throw new PlacementConflict(`Shelf ${copy.shelf} is locked. Unlock it before changing book locks on this shelf.`)
    }
    if (Boolean(copy.locked) !== locked) {
      if (locked) await result(placements.put({ ...copy, locked: true }))
      else {
        const { locked: _, ...unlocked } = copy
        await result(placements.put(unlocked))
      }
    }
    return snapshot(books, placements)
  })
}

export function reserveGap(draft: { shelf: number; offset: number; width: number; label?: string }, caseId?: string) {
  return transact('readwrite', async (books, placements) => {
    const library = await snapshot(books, placements)
    const target = requireBookcase(library, caseId)
    const current = caseProtection(library.protection, target)
    const gap = planReservedGap(casePlacements(library.placements, target), current, draft, undefined, caseConfig(library, target))
    await saveProtectionRules(books.transaction.objectStore(protectionStore),
      replaceCaseProtection(library.protection, target, { ...current, reservedGaps: [...current.reservedGaps, gap] }))
    return snapshot(books, placements)
  })
}

export function releaseGap(gapId: string) {
  return transact('readwrite', async (books, placements) => {
    const library = await snapshot(books, placements)
    const current = library.protection ?? emptyProtection
    const gap = current.reservedGaps.find(g => g.id === gapId)
    if (!gap) throw new PlacementConflict('This reserved gap changed. Reload your library.')
    if (isShelfLocked(caseProtection(current, placementCaseId(gap)), gap.shelf)) {
      throw new PlacementConflict(`Shelf ${gap.shelf} is locked. Unlock it before releasing reserved space.`)
    }
    await saveProtectionRules(books.transaction.objectStore(protectionStore), {
      ...current,
      reservedGaps: current.reservedGaps.filter(g => g.id !== gapId),
    })
    return snapshot(books, placements)
  })
}

type ShelfChange = {
  /** Bookcase holding `shelves`, whose own rules `protection` lists; every bookcase when omitted. */
  caseId?: string
  shelves: number[]
  bookId?: string
  bookIds?: string[]
  includeDesk?: boolean
  before: DisplayPlacement[]
  after: DisplayPlacement[]
  protection: ShelfProtection
  protectionAfter?: ShelfProtection
  groupsBefore?: ShelfGroup[]
  groupsAfter?: ShelfGroup[]
  checkSavedGroupSplit?: boolean
  saveSnapshotName?: string
}

/** A bookcase moved, customized, added or removed, with everything it carries. */
type RoomChange = { before: RoomState; after: RoomState }
type RoomState = RoomContents & { bookcases: Bookcase[] }

function samePlacement(a: DisplayPlacement, b: DisplayPlacement) {
  return a.copyId === b.copyId && a.bookId === b.bookId &&
    a.dimensions.thickness === b.dimensions.thickness && a.dimensions.height === b.dimensions.height &&
    a.dimensions.depth === b.dimensions.depth && (isShelved(a)
      ? isShelved(b) && placementCaseId(a) === placementCaseId(b) &&
        a.shelf === b.shelf && a.offset === b.offset && Boolean(a.locked) === Boolean(b.locked) &&
        a.orientation === b.orientation && (a.elevation ?? 0) === (b.elevation ?? 0)
      : !isShelved(b))
}

function sameGroupMembers(a: ShelfGroup[] | undefined, b: ShelfGroup[] | undefined) {
  const left = a ?? []
  const right = b ?? []
  if (left.length !== right.length) return false
  return left.every((group, i) => {
    const other = right[i]
    if (!other || group.id !== other.id || group.name !== other.name ||
        group.copyIds.length !== other.copyIds.length) {
      return false
    }
    const members = new Set(other.copyIds)
    return group.copyIds.every(id => members.has(id))
  })
}

function saveShelf({
  caseId, shelves: targetShelves, bookId, bookIds, includeDesk, before, after, protection, protectionAfter,
  groupsBefore, groupsAfter, checkSavedGroupSplit, saveSnapshotName,
}: ShelfChange) {
  return transact('readwrite', async (books, placements) => {
    const library = await snapshot(books, placements)
    if (caseId !== undefined && targetShelves.length) requireBookcase(library, caseId)
    const rules = caseId === undefined ? library.protection : caseProtection(library.protection, caseId)
    // Compare just the affected surfaces and their protection rules,
    // including an empty destination or a copy moved elsewhere since preview.
    const affected = new Set(targetShelves)
    const desk = includeDesk || [...before, ...after].some(p => !isShelved(p))
    const tracked = new Set([...(bookId ? [bookId] : []), ...(bookIds ?? [])])
    const actual = library.placements.filter(p =>
      tracked.has(p.bookId) || (isShelved(p)
        ? affected.has(p.shelf) && (caseId === undefined || placementCaseId(p) === caseId) : desk))
    const volumesByBook = new Map(intendedVolumes(library.books).map(v => [v.book.id, v]))
    const missingTracked = [...tracked].some(id => !volumesByBook.has(id))
    if (missingTracked ||
        actual.length !== before.length ||
        actual.some(p => !before.some(old => samePlacement(old, p))) ||
        !sameProtection(filterProtection(rules, targetShelves), protection) ||
        (groupsBefore !== undefined && !sameGroups(library.groups ?? [], groupsBefore))) {
      throw new PlacementConflict('The arrangement changed. Reload to see the latest positions.')
    }
    const nextPlacements = library.placements.filter(p => !actual.some(a => a.bookId === p.bookId))
    const writes = after.map(copy => {
      const saved = actual.find(p => p.copyId === copy.copyId)
      if (!saved && copy.bookId) {
        const volume = volumesByBook.get(copy.bookId)
        // Reuse the binding retained while a volume was off display. The
        // accepted change must also use this identity for undo and redo.
        if (volume?.copyId) copy.copyId = volume.copyId
      }
      nextPlacements.push(copy)
      return { copy, saved }
    })
    const prevGroups = library.groups
    if (checkSavedGroupSplit) {
      const broken = splitSavedGroups(library.placements, nextPlacements, tracked, prevGroups)
      if (broken.length) {
        const label = broken[0].name ? ` “${broken[0].name}”` : ''
        throw new PlacementConflict(
          `Moving only part of saved group${label} splits it across shelves. Confirm splitting the group or select all its books.`,
        )
      }
    }
    const nextProtection = protectionAfter !== undefined
      ? normalizeProtection(protectionAfter)
      : library.protection
    const nextGroups = groupsAfter !== undefined
      ? normalizeGroups(groupsAfter, nextPlacements)
      : normalizeGroups(prevGroups, nextPlacements)
    validateArrangement(nextPlacements, new Set(volumesByBook.keys()), nextProtection, nextGroups,
      activeBookcases(library.bookcases))
    const rulesStore = books.transaction.objectStore(protectionStore)
    if (saveSnapshotName) {
      const existingSnapshots: LayoutSnapshot[] | undefined = await result(rulesStore.get('snapshots'))
      const beforeSnapshot: LayoutSnapshot = {
        id: crypto.randomUUID(),
        name: saveSnapshotName,
        createdAt: new Date().toISOString(),
        placements: structuredClone(library.placements),
        ...(library.protection ? { protection: structuredClone(library.protection) } : {}),
        ...(library.groups ? { groups: structuredClone(library.groups) } : {}),
      }
      const nextSnapshots = normalizeLayoutSnapshots(
        [beforeSnapshot, ...(existingSnapshots ?? [])],
        library.books,
      )?.slice(0, maxLayoutSnapshots)
      await saveLayoutSnapshots(rulesStore, nextSnapshots)
    }
    for (const id of tracked) {
      if (!after.some(p => p.bookId === id)) await result(placements.delete(id))
    }
    for (const { copy, saved } of writes) {
      if (!saved) await result(placements.add(copy))
      else if (!samePlacement(saved, copy)) await result(placements.put(copy))
    }
    if (protectionAfter !== undefined && !sameProtection(library.protection ?? emptyProtection, nextProtection ?? emptyProtection)) {
      await saveProtectionRules(rulesStore, nextProtection)
    }
    if (!sameGroups(prevGroups, nextGroups)) {
      await saveShelfGroups(rulesStore, nextGroups)
    }
    return { library: await snapshot(books, placements), prevGroups, nextGroups }
  })
}

function saveRoom({ before, after }: RoomChange) {
  return transact('readwrite', async (books, placements) => {
    const library = await snapshot(books, placements)
    const saved = new Map(library.placements.map(p => [p.bookId, p]))
    // Moving or adding a case leaves its contents alone, so another tab may have edited them.
    const reloads = before.placements !== after.placements
    if (!sameBookcases(library.bookcases, before.bookcases) || (reloads && (
      library.placements.length !== before.placements.length ||
      before.placements.some(p => !saved.has(p.bookId) || !samePlacement(saved.get(p.bookId)!, p)) ||
      !sameProtection(library.protection ?? emptyProtection, before.protection ?? emptyProtection) ||
      !sameGroups(library.groups, before.groups)))) {
      throw new PlacementConflict('The arrangement changed. Reload to see the latest positions.')
    }
    requireValidRoom(after.bookcases)
    const rules = books.transaction.objectStore(protectionStore)
    if (reloads) {
      const volumes = new Map(intendedVolumes(library.books).map(v => [v.book.id, v]))
      // A copy returning to its shelf keeps any binding assigned while it was away.
      for (const copy of after.placements) {
        const copyId = !saved.has(copy.bookId) && volumes.get(copy.bookId)?.copyId
        if (copyId) copy.copyId = copyId
      }
      const groups = normalizeGroups(after.groups, after.placements)
      validateArrangement(after.placements, new Set(volumes.keys()), after.protection, groups, after.bookcases)
      const kept = new Set(after.placements.map(p => p.bookId))
      for (const id of saved.keys()) if (!kept.has(id)) await result(placements.delete(id))
      for (const copy of after.placements) {
        const old = saved.get(copy.bookId)
        if (!old || !samePlacement(old, copy)) await result(placements.put(copy))
      }
      after.groups = groups
      await saveProtectionRules(rules, after.protection)
      await saveShelfGroups(rules, groups)
    }
    const bookcases = normalizeBookcases(after.bookcases)
    if (bookcases) await result(rules.put(bookcases, 'bookcases'))
    else await result(rules.delete('bookcases'))
    return snapshot(books, placements)
  })
}

export type BookcaseResolution = { mode: 'transfer'; targetCaseId: string } | { mode: 'unshelve' }

/** The bookcase holding these copies. A desk copy belongs to none, so any will do. */
function caseOf(placements: DisplayPlacement[], bookIds: string[]) {
  const copy = placements.find((p): p is Placement => isShelved(p) && bookIds.includes(p.bookId))
  return copy ? placementCaseId(copy) : DEFAULT_BOOKCASE_ID
}

// The arrangement is durable. Only this session's accepted edits are reversible.
export class ShelfHistory {
  private past: (ShelfChange | RoomChange)[] = []
  private future: (ShelfChange | RoomChange)[] = []

  get canUndo() { return this.past.length > 0 }
  get canRedo() { return this.future.length > 0 }

  // Shelf edits take one bookcase's view: its copies and the desk, with its own locks and gaps.
  async confirm(
    placements: DisplayPlacement[],
    bookId: string,
    target: Destination,
    protection: ShelfProtection = emptyProtection,
    initialDimensions?: Dimensions,
    toCaseId?: string,
    config?: BookcaseConfig,
  ) {
    const current = placements.find(p => p.bookId === bookId)
    const caseId = toCaseId ?? (current && isShelved(current) ? placementCaseId(current) : DEFAULT_BOOKCASE_ID)
    const targetShelves = current && isShelved(current) && current.shelf !== target.shelf
      ? [current.shelf, target.shelf].sort((a, b) => a - b)
      : [target.shelf]
    const before: DisplayPlacement[] = targetShelves.flatMap(s => shelfRow(placements, s))
    if (current && !isShelved(current)) before.push(current)
    const movedRow = previewMove(placements, bookId, target, crypto.randomUUID(), protection, initialDimensions, config)
    // Leaving a stack settles whatever rested above the volume.
    const after: DisplayPlacement[] = current && isShelved(current) && current.shelf !== target.shelf
      ? [...shelfRow(settleShelfRemoval(placements, [bookId], protection), current.shelf), ...movedRow]
      : movedRow
    return this.accept({
      caseId,
      shelves: targetShelves,
      bookId,
      before,
      after,
      protection: filterProtection(protection, targetShelves),
    })
  }

  async resize(
    placements: DisplayPlacement[],
    bookId: string,
    dimensions: Dimensions,
    protection: ShelfProtection = emptyProtection,
    config?: BookcaseConfig,
  ) {
    const preview = previewResize(placements, bookId, dimensions, protection, config)
    if (preview.problem) throw new PlacementConflict(preview.problem)
    if (preview.unchanged) throw new PlacementConflict('This copy already has those display dimensions.')
    const targetShelves = preview.surface === 'desk' ? [] : [preview.surface]
    const before: DisplayPlacement[] = preview.surface === 'desk'
      ? placements.filter(p => p.bookId === bookId)
      : shelfRow(placements, preview.surface)
    return this.accept({
      caseId: caseOf(placements, [bookId]),
      shelves: targetShelves,
      bookId,
      includeDesk: preview.surface === 'desk',
      before,
      after: preview.after,
      protection: filterProtection(protection, targetShelves),
    })
  }

  async resizeGroupHeight(
    placements: DisplayPlacement[],
    bookIds: string[],
    targetHeight: number,
    protection: ShelfProtection = emptyProtection,
    config?: BookcaseConfig,
  ) {
    const preview = previewGroupHeight(placements, bookIds, targetHeight, protection, config)
    if (preview.conflicts.length) throw new PlacementConflict(preview.conflicts[0].reason)
    if (preview.unchanged) throw new PlacementConflict('These books already stand at that height.')
    return this.accept({
      caseId: caseOf(placements, bookIds),
      shelves: preview.shelves,
      bookIds: preview.changes.map(change => change.bookId),
      before: preview.shelves.flatMap(s => shelfRow(placements, s)),
      after: preview.shelves.flatMap(s => preview.rows[s]),
      protection: filterProtection(protection, preview.shelves),
    })
  }

  async confirmGroup(
    placements: DisplayPlacement[],
    bookIds: string[],
    target: GroupDestination,
    protection: ShelfProtection = emptyProtection,
    options?: { allowSplit?: boolean; groups?: ShelfGroup[] },
    config?: BookcaseConfig,
  ) {
    const uniqueIds = [...new Set(bookIds)]
    const selected = uniqueIds.map(id => placements.find(p => p.bookId === id))
    if (selected.length < 2 || selected.some(p => !p || !isShelved(p))) {
      throw new PlacementConflict('Select at least two shelved books to move together.')
    }
    const preview = previewGroupMove(placements, uniqueIds, target, protection, options?.groups, config)
    const sourceShelves = (selected as Placement[]).map(p => p.shelf)

    if (preview.kind === 'split-required') {
      if (!options?.allowSplit) {
        throw new PlacementConflict(`${preview.reason} Confirm splitting this group across shelves or choose another destination.`)
      }
      if (!preview.split) {
        throw new PlacementConflict(`${preview.reason} No split arrangement can fit every book in this group right now.`)
      }
      const targetShelves = preview.split.shelves
      const before = targetShelves.flatMap(s => shelfRow(placements, s))
      return this.accept({
        caseId: caseOf(placements, uniqueIds),
        shelves: targetShelves,
        bookIds: preview.orderedBookIds,
        before,
        after: preview.split.placements,
        protection: filterProtection(protection, targetShelves),
      })
    }

    if (preview.unchanged) {
      throw new PlacementConflict('This group is already in that position.')
    }
    if (preview.splitsGroups?.length && !options?.allowSplit) {
      const label = preview.splitsGroups[0].name ? ` “${preview.splitsGroups[0].name}”` : ''
      throw new PlacementConflict(
        `Moving only part of saved group${label} splits it across shelves. Confirm splitting the group or select all its books.`,
      )
    }
    const targetShelves = [...new Set([...sourceShelves, ...preview.shelves])].sort((a, b) => a - b)
    const before = targetShelves.flatMap(s => shelfRow(placements, s))
    return this.accept({
      caseId: caseOf(placements, uniqueIds),
      shelves: targetShelves,
      bookIds: preview.orderedBookIds,
      before,
      after: preview.after,
      protection: filterProtection(protection, targetShelves),
      ...(options?.allowSplit ? {} : { checkSavedGroupSplit: true }),
    })
  }

  async compact(
    placements: DisplayPlacement[],
    shelf: number,
    protection: ShelfProtection = emptyProtection,
    config?: BookcaseConfig,
  ) {
    const before = shelfRow(placements, shelf)
    const after = previewCompact(placements, shelf, protection, config)
    if (before.every((copy, index) => samePlacement(copy, after[index]))) {
      throw new PlacementConflict(`Shelf ${shelf} is already compact.`)
    }
    return this.accept({
      caseId: caseOf(placements, before.map(copy => copy.bookId)),
      shelves: [shelf],
      before,
      after,
      protection: filterProtection(protection, [shelf]),
    })
  }

  async toDesk(
    placements: DisplayPlacement[],
    bookId: string,
    protection: ShelfProtection = emptyProtection,
  ) {
    const { source, desk, settled } = previewDesk(placements, bookId, protection)
    const before = shelfRow(placements, source.shelf)
    const after = [...shelfRow(settled, source.shelf), desk]
    return this.accept({
      caseId: placementCaseId(source),
      shelves: [source.shelf],
      bookId,
      before,
      after,
      protection: filterProtection(protection, [source.shelf]),
    })
  }

  async display(library: GuestLibrary, workId: string, action: DisplayAction) {
    const saved = await changeDisplay(library, workId, action)
    if (action.type === 'unshelve') {
      const { bookId } = action
      const source = library.placements.find(p => p.bookId === bookId)!
      const shelf = isShelved(source) ? source.shelf : 0
      // Only the removed position was checked against the caller's snapshot.
      // Keep any neighbors another tab placed before the transaction.
      const caseId = isShelved(source) ? placementCaseId(source) : DEFAULT_BOOKCASE_ID
      const after = shelf ? shelfRow(saved.placements, shelf, caseId) : []
      const targetShelves = shelf ? [shelf] : []
      // Undo must lift the settled stack back above the restored volume, so shift
      // back copies that rested above it. Concurrent neighbors stay as saved.
      const lifted = !shelf || !isShelved(source) || source.orientation !== 'stacked' ? after : after.map(p => (
        p.orientation === 'stacked' && p.shelf === source.shelf && p.offset === source.offset &&
        (p.elevation ?? 0) >= (source.elevation ?? 0)
          ? { ...p, elevation: (p.elevation ?? 0) + occupiedHeight(source) }
          : p
      ))
      const prevGroups = normalizeGroups(library.groups, library.placements)
      this.past.push(structuredClone({
        caseId,
        shelves: targetShelves,
        bookId,
        before: [...lifted, source],
        after,
        protection: filterProtection(caseProtection(saved.protection, caseId), targetShelves),
        ...(!sameGroupMembers(prevGroups, saved.groups)
          ? { groupsBefore: prevGroups ?? [], groupsAfter: saved.groups ?? [] }
          : {}),
      }))
      this.future = []
    } else {
      // A spatial undo must never reintroduce a volume taken out of circulation.
      const intendedIds = (state: GuestLibrary) =>
        intendedVolumes(state.books.filter(book => book.id === workId)).map(copy => copy.book.id)
      const retained = new Set(intendedIds(saved))
      if (intendedIds(library).some(id => !retained.has(id))) {
        this.past = []
        this.future = []
      }
    }
    return saved
  }

  async confirmOrganization(
    library: GuestLibrary,
    preview: OrganizationPreview,
    options?: { allowGroupSplit?: boolean },
  ) {
    if (preview.unchanged) {
      throw new PlacementConflict('The shelves already match this arrangement.')
    }
    if (preview.splitGroups.length > 0 && !options?.allowGroupSplit) {
      const label = preview.splitGroups[0].name ? ` “${preview.splitGroups[0].name}”` : ''
      throw new PlacementConflict(
        `Applying this arrangement splits saved group${label}. Allow splitting groups or adjust density first.`,
      )
    }
    const caseId = preview.caseId ?? requireBookcase(library)
    const allShelves = shelfNumbers(caseConfig(library, caseId))
    const beforeShelved = casePlacements(library.placements, caseId)
    const afterShelved = preview.placements.filter(isShelved).map(copy => (
      copy.copyId.startsWith('org-') ? { ...copy, copyId: crypto.randomUUID() } : { ...copy }
    ))
    const trackedBookIds = [...new Set([
      ...beforeShelved.map(p => p.bookId),
      ...afterShelved.map(p => p.bookId),
      ...preview.moves.map(m => m.bookId),
    ])]
    return this.accept({
      caseId,
      shelves: allShelves,
      bookIds: trackedBookIds,
      before: beforeShelved,
      after: afterShelved,
      protection: filterProtection(caseProtection(library.protection, caseId), allShelves),
      groupsBefore: library.groups ?? [],
      groupsAfter: preview.groups ?? [],
      saveSnapshotName: `Before organizing (${orderLabel(preview.order)} · ${preview.density.label})`,
    })
  }

  async restoreLayoutSnapshot(library: GuestLibrary, snapshotId: string) {
    const saved = library.layoutSnapshots?.find(entry => entry.id === snapshotId)
    if (!saved) {
      throw new PlacementConflict('This saved layout is no longer available. Reload your library.')
    }
    const normalized = normalizeLayoutSnapshots([saved], library.books)?.[0]
    if (!normalized) {
      throw new PlacementConflict('This saved layout can no longer be restored cleanly.')
    }
    const standing = new Set(activeBookcases(library.bookcases).map(entry => entry.id))
    const { lockedShelves = [], lockedByCase = {}, reservedGaps = [] } = normalized.protection ?? {}
    if (normalized.placements.some(p => isShelved(p) && !standing.has(placementCaseId(p))) ||
        (lockedShelves.length > 0 && !standing.has(DEFAULT_BOOKCASE_ID)) ||
        Object.keys(lockedByCase).some(id => !standing.has(id)) ||
        reservedGaps.some(gap => !standing.has(placementCaseId(gap)))) {
      throw new PlacementConflict('This layout uses a bookcase that is no longer in the nook.')
    }
    try {
      validateArrangement(normalized.placements, new Set(normalized.placements.map(p => p.bookId)),
        normalized.protection, normalized.groups, activeBookcases(library.bookcases))
    } catch {
      throw new PlacementConflict('This layout was saved for a bookcase of another size. Change the bookcase back to restore it.')
    }
    const allShelves = Array.from({ length: bookcaseConfigLimits.shelfCount.max }, (_, i) => i + 1)
    const before = library.placements.map(p => ({ ...p }))
    const after = normalized.placements.map(p => ({ ...p }))
    const trackedBookIds = [...new Set([...before.map(p => p.bookId), ...after.map(p => p.bookId)])]
    return this.accept({
      shelves: allShelves,
      bookIds: trackedBookIds,
      includeDesk: true,
      before,
      after,
      protection: filterProtection(library.protection, allShelves),
      protectionAfter: filterProtection(normalized.protection, allShelves),
      groupsBefore: library.groups ?? [],
      groupsAfter: normalized.groups ?? [],
    })
  }

  async confirmArrivals(library: GuestLibrary, selectedBookIds?: string[], toCaseId?: string) {
    const caseId = requireBookcase(library, toCaseId)
    const plan = previewArrivals(library, { onlyBookIds: selectedBookIds, modeFilter: 'all', caseId })
    const ready = plan.items.filter((item): item is typeof item & { suggested: Placement } => !!item.suggested)
    if (!ready.length) {
      throw new PlacementConflict('No arrivals are ready to place right now.')
    }
    const affectedShelves = [...new Set(ready.map(item => item.suggested.shelf))].sort((a, b) => a - b)
    const before = affectedShelves.flatMap(s => shelfRow(library.placements, s, caseId))
    const additions = ready.map(item => ({
      ...item.suggested,
      copyId: item.suggested.copyId.startsWith('arr-') ? crypto.randomUUID() : item.suggested.copyId,
    }))
    const after = [...before, ...additions]
    return this.accept({
      caseId,
      shelves: affectedShelves,
      bookIds: ready.map(item => item.bookId),
      before,
      after,
      protection: filterProtection(caseProtection(library.protection, caseId), affectedShelves),
    })
  }

  async moveBookcase(library: GuestLibrary, caseId: string, nextPose: BookcasePose) {
    const preview = previewBookcaseMove(library.bookcases, caseId, nextPose)
    if (preview.unchanged) throw new PlacementConflict('The bookcase already stands there.')
    if (preview.problem) throw new PlacementConflict(preview.problem)
    return this.acceptRoom(library, preview.bookcases)
  }

  async addBookcase(library: GuestLibrary, draft: BookcasePose) {
    const preview = previewBookcaseAdd(library.bookcases, draft, crypto.randomUUID())
    if (preview.problem) throw new PlacementConflict(preview.problem)
    return this.acceptRoom(library, preview.bookcases)
  }

  /** Rebuild a bookcase around its books, moving or unshelving those that no longer fit. */
  async customizeBookcase(library: GuestLibrary, caseId: string, config: BookcaseConfig, mode: CustomizationMode = 'reflow') {
    const preview = previewBookcaseCustomization(library, caseId, config, mode)
    if (preview.unchanged) throw new PlacementConflict('The bookcase is already built this way.')
    if (preview.problem) throw new PlacementConflict(preview.problem)
    const { placements, protection, groups } = preview
    return this.acceptRoom(library, preview.bookcases, preview.materialOnly ? undefined : { placements, protection, groups })
  }

  /** Take a bookcase away once the reader has chosen what happens to its books. */
  async removeBookcase(library: GuestLibrary, caseId: string, resolution: BookcaseResolution) {
    requireBookcase(library, caseId)
    const { placements, protection, groups } = resolution.mode === 'transfer'
      ? planBookcaseTransfer(library, caseId, resolution.targetCaseId)
      : planBookcaseUnshelving(library, caseId)
    return this.acceptRoom(library,
      activeBookcases(library.bookcases).filter(entry => entry.id !== caseId),
      { placements, protection, groups })
  }

  private async acceptRoom(library: GuestLibrary, bookcases: Bookcase[], contents?: RoomContents) {
    const { placements, protection, groups } = library
    const before: RoomState = { placements, protection, groups, bookcases: activeBookcases(library.bookcases) }
    // One clone keeps shared placements shared, which marks a change that carries none.
    const change = structuredClone({ before, after: { ...before, ...contents, bookcases } })
    const saved = await saveRoom(change)
    this.past.push(change)
    this.future = []
    return saved
  }

  private async accept(preview: ShelfChange) {
    const change = structuredClone(preview)
    const { caseId } = change
    if (caseId !== undefined) change.after = change.after.map(copy => isShelved(copy) ? withCase(copy, caseId) : copy)
    const { library, prevGroups, nextGroups } = await saveShelf(change)
    delete change.saveSnapshotName
    if (change.groupsBefore === undefined && change.groupsAfter === undefined &&
        !sameGroupMembers(prevGroups, nextGroups)) {
      change.groupsBefore = prevGroups ?? []
      change.groupsAfter = nextGroups ?? []
    }
    this.past.push(change)
    this.future = []
    return library
  }

  async undo() {
    const change = this.past.at(-1)
    if (!change) throw new PlacementConflict('Nothing to undo.')
    const library = 'shelves' in change ? (await saveShelf({
      ...change,
      before: change.after,
      after: change.before,
      checkSavedGroupSplit: false,
      ...(change.protectionAfter !== undefined
        ? { protection: change.protectionAfter, protectionAfter: change.protection }
        : {}),
      ...(change.groupsBefore !== undefined ? { groupsBefore: change.groupsAfter ?? [], groupsAfter: change.groupsBefore } : {}),
    })).library : await saveRoom({ before: change.after, after: change.before })
    this.past.pop()
    this.future.push(change)
    return library
  }

  async redo() {
    const change = this.future.at(-1)
    if (!change) throw new PlacementConflict('Nothing to redo.')
    const library = 'shelves' in change
      ? (await saveShelf({ ...change, checkSavedGroupSplit: false })).library
      : await saveRoom(change)
    this.future.pop()
    this.past.push(change)
    return library
  }
}
