import {
  historyOf, ReadingError, updateAttempts, validateAttempts, validateHistory,
  type Attempt, type Edition, type Read, type ReadingAction, type ReadingHistory,
} from './reading'
import { encodeCatalog, verifyCatalog } from './backup'
import {
  isShelved, PlacementConflict, planPlacement, previewDesk, previewMove, shelfRow,
  type Destination, type DisplayPlacement, type Position,
} from './nook'

type Work = {
  id: string
  title: string
  author: string
  attempts?: Attempt[]
  completionDate: null
  edition: null
  isbn: null
  cover: null
}

export type CompletedBook = Work & { completed: true; readingHistory?: ReadingHistory }
export type UnfinishedBook = Work & { completed: false; attempts: Attempt[]; readingHistory?: never }
export type CatalogBook = CompletedBook | UnfinishedBook

// Keep the original store and insertion keys. Version 3 also prevents old
// clients that assume every record is completed from opening the new catalog.
const storeName = 'completed-books'
const placementStore = 'nook-placements'

function openCatalog(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('virtual-library-guest', 3)
    request.onupgradeneeded = event => {
      if (event.oldVersion < 1) {
        // The generated key records insertion order independently of reading dates.
        request.result.createObjectStore(storeName, { autoIncrement: true })
      }
      if (event.oldVersion < 2) request.result.createObjectStore(placementStore, { keyPath: 'bookId' })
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
  run: (books: IDBObjectStore, placements: IDBObjectStore) => Promise<T>,
): Promise<T> {
  const database = await openCatalog()
  try {
    const tx = database.transaction([storeName, placementStore], mode)
    const committed = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error ?? new Error('Library transaction aborted.'))
    })
    // A successful request can still be rolled back before the transaction commits.
    const [value] = await Promise.all([
      run(tx.objectStore(storeName), tx.objectStore(placementStore)).catch(error => {
        // A later write can throw synchronously after an earlier one succeeded.
        try { tx.abort() } catch { /* already aborted */ }
        throw error
      }),
      committed,
    ])
    return value
  } finally {
    database.close()
  }
}

export function listCompletedBooks(): Promise<CompletedBook[]> {
  return openLibrary().then(library => library.books)
}

export type GuestLibrary = { books: CompletedBook[]; unfinished?: UnfinishedBook[]; placements: DisplayPlacement[] }

function partition(catalog: CatalogBook[], placements: DisplayPlacement[]): GuestLibrary {
  const library: GuestLibrary = { books: [], placements }
  for (const book of catalog.reverse()) {
    if (book.completed) library.books.push(book)
    else (library.unfinished ??= []).push(book)
  }
  return library
}

async function snapshot(books: IDBObjectStore, placements: IDBObjectStore): Promise<GuestLibrary> {
  const [catalog, arrangement] = await Promise.all([
    result(books.getAll()), result(placements.getAll()),
  ])
  return partition(catalog, arrangement)
}

export function openLibrary() {
  return transact('readonly', snapshot)
}

export function placeBook(bookId: string, position: Position) {
  return transact('readwrite', async (books, placements) => {
    // Recheck both the copy and its destination while holding the write transaction.
    const library = await snapshot(books, placements)
    if (!library.books.some(book => book.id === bookId)) {
      throw new PlacementConflict('This book is unavailable. Reload your library.')
    }
    const copy = planPlacement(library.placements, bookId, position)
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

export async function planBook(input: Pick<BookInput, 'title' | 'author'>) {
  const book = plannedBook(input)
  await transact('readwrite', store => result(store.add(book)))
  return book
}

export async function addCompletedBook(input: BookInput) {
  const book = completedBook(input)
  await transact('readwrite', store => result(store.add(book)))
  return book
}

function editBook(bookId: string, edit: (book: CatalogBook) => CatalogBook) {
  return transact('readwrite', async (books, placements) => {
    // Keep the insertion key and check the edited record under the write lock.
    const [catalog, keys, arrangement] = await Promise.all([
      result(books.getAll()), result(books.getAllKeys()), result(placements.getAll()),
    ])
    const index = catalog.findIndex(book => book.id === bookId)
    if (index < 0) throw new ReadingError('This book is unavailable. Reload your library.')
    const book = edit(catalog[index])
    if (book.readingHistory) validateHistory(book.readingHistory)
    validateAttempts(book.attempts ?? [], book.completed, book.completed ? historyOf(book).reads : [])
    catalog[index] = book
    await result(books.put(book, keys[index]))
    return partition(catalog, arrangement)
  })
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
    const readingHistory = book.completed ? historyOf(book) : { editions: [], reads: [] }
    readingHistory.reads.push({ id: finished.id, editionIds: [], started: null, finished: null })
    return { ...book, completed: true, readingHistory, attempts }
  })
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

type ReadDetails = Pick<Read, 'started' | 'finished' | 'editionIds' | 'rating'>

export function saveRead(bookId: string, previous: Read | null, details: ReadDetails, additions: Edition[]): Promise<GuestLibrary> {
  return editBook(bookId, book => {
    if (!book.completed) throw new ReadingError('Confirm your first completion before editing reads.')
    const history = historyOf(book)
    const { started, finished, editionIds, rating } = details
    const changes = { started, finished, editionIds, ...(rating !== undefined && { rating }) }
    if (previous) {
      const saved = history.reads.find(read => read.id === previous.id)
      if (!saved || saved.started !== previous.started || saved.finished !== previous.finished ||
          saved.rating !== previous.rating || saved.editionIds.length !== previous.editionIds.length ||
          saved.editionIds.some((id, i) => id !== previous.editionIds[i])) {
        throw new ReadingError('This read changed in another tab. Reload to see the latest details.')
      }
      Object.assign(saved, changes)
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
    if (await result(books.count()) || await result(placements.count())) {
      throw new CatalogOccupied('Restore in an empty guest library to protect your current books.')
    }
    for (const book of library.books.reverse()) await result(books.add(book))
    for (const book of library.unfinished?.reverse() ?? []) await result(books.add(book))
    for (const copy of library.placements) await result(placements.add(copy))
    return snapshot(books, placements)
  })
}

export function searchCompletedBooks(books: CompletedBook[], query: string) {
  const normalize = (text: string) => text.normalize('NFKC').toUpperCase().trim().replace(/\s+/g, ' ')
  const term = normalize(query)
  if (!term) return books
  return books.filter(book => normalize(book.title).includes(term) || normalize(book.author).includes(term))
}

type ShelfChange = {
  shelf: number
  bookId: string
  before: DisplayPlacement[]
  after: DisplayPlacement[]
}

function samePlacement(a: DisplayPlacement, b: DisplayPlacement) {
  return a.copyId === b.copyId && a.bookId === b.bookId &&
    a.dimensions.thickness === b.dimensions.thickness && a.dimensions.height === b.dimensions.height &&
    a.dimensions.depth === b.dimensions.depth && (isShelved(a)
      ? isShelved(b) && a.shelf === b.shelf && a.offset === b.offset
      : !isShelved(b))
}

function saveShelf({ shelf, bookId, before, after }: ShelfChange) {
  return transact('readwrite', async (books, placements) => {
    const library = await snapshot(books, placements)
    // Compare just the affected surfaces, including an empty destination.
    // Also catch a copy moved elsewhere since the reader saw the preview.
    const desk = [...before, ...after].some(p => !isShelved(p))
    const actual = library.placements.filter(p =>
      p.bookId === bookId || (isShelved(p) ? p.shelf === shelf : desk))
    if (!library.books.some(book => book.id === bookId) ||
        actual.length !== before.length || actual.some(p => !before.some(old => samePlacement(old, p)))) {
      throw new PlacementConflict('The arrangement changed. Reload to see the latest positions.')
    }
    if (!after.some(p => p.bookId === bookId)) await result(placements.delete(bookId))
    for (const copy of after) {
      const saved = actual.find(p => p.copyId === copy.copyId)
      if (!saved) await result(placements.add(copy))
      else if (!samePlacement(saved, copy)) await result(placements.put(copy))
    }
    return snapshot(books, placements)
  })
}

// The arrangement is durable. Only this session's accepted edits are reversible.
export class ShelfHistory {
  private past: ShelfChange[] = []
  private future: ShelfChange[] = []

  get canUndo() { return this.past.length > 0 }
  get canRedo() { return this.future.length > 0 }

  async confirm(placements: DisplayPlacement[], bookId: string, target: Destination) {
    const before: DisplayPlacement[] = shelfRow(placements, target.shelf)
    const current = placements.find(p => p.bookId === bookId)
    if (current && !isShelved(current)) before.push(current)
    const after = previewMove(placements, bookId, target, crypto.randomUUID())
    return this.accept({ shelf: target.shelf, bookId, before, after })
  }

  async toDesk(placements: DisplayPlacement[], bookId: string) {
    const { source, desk } = previewDesk(placements, bookId)
    const before = shelfRow(placements, source.shelf)
    const after = [...before.filter(p => p !== source), desk]
    return this.accept({ shelf: source.shelf, bookId, before, after })
  }

  private async accept(preview: ShelfChange) {
    const change = structuredClone(preview)
    const library = await saveShelf(change)
    this.past.push(change)
    this.future = []
    return library
  }

  async undo() {
    const change = this.past.at(-1)
    if (!change) throw new PlacementConflict('Nothing to undo.')
    const library = await saveShelf({ ...change, before: change.after, after: change.before })
    this.past.pop()
    this.future.push(change)
    return library
  }

  async redo() {
    const change = this.future.at(-1)
    if (!change) throw new PlacementConflict('Nothing to redo.')
    const library = await saveShelf(change)
    this.future.pop()
    this.past.push(change)
    return library
  }
}
