import { historyOf, ReadingError, validateHistory, type Edition, type Read, type ReadingHistory } from './reading'
import { encodeCatalog, verifyCatalog } from './backup'
import {
  isShelved, PlacementConflict, planPlacement, previewDesk, previewMove, shelfRow,
  type Destination, type DisplayPlacement, type Position,
} from './nook'

export type CompletedBook = {
  id: string
  title: string
  author: string
  completed: true
  completionDate: null
  edition: null
  readingHistory?: ReadingHistory
  isbn: null
  cover: null
}

const storeName = 'completed-books'
const placementStore = 'nook-placements'

function openCatalog(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('virtual-library-guest', 2)
    request.onupgradeneeded = event => {
      if (event.oldVersion < 1) {
        // The generated key records insertion order independently of reading dates.
        request.result.createObjectStore(storeName, { autoIncrement: true })
      }
      request.result.createObjectStore(placementStore, { keyPath: 'bookId' })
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
  return transact('readonly', async books => (await result(books.getAll())).reverse())
}

export type GuestLibrary = { books: CompletedBook[]; placements: DisplayPlacement[] }

async function snapshot(books: IDBObjectStore, placements: IDBObjectStore): Promise<GuestLibrary> {
  const [catalog, arrangement] = await Promise.all([
    result(books.getAll()), result(placements.getAll()),
  ])
  return { books: catalog.reverse(), placements: arrangement }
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

function completedBook(input: BookInput): CompletedBook {
  const title = input.title.trim()
  const author = input.author.trim()
  if (!title || !author || input.completed !== true) {
    throw new Error('Enter a title and author and confirm you finished the book.')
  }

  return {
    id: crypto.randomUUID(),
    title,
    author,
    completed: true,
    completionDate: null,
    edition: null,
    isbn: null,
    cover: null,
  }
}

export async function addCompletedBook(input: BookInput) {
  const book = completedBook(input)
  await transact('readwrite', store => result(store.add(book)))
  return book
}

export function saveRead(bookId: string, previous: Read | null, details: Omit<Read, 'id'>, additions: Edition[]): Promise<GuestLibrary> {
  return transact('readwrite', async (books, placements) => {
    // Keep the insertion key and check the edited read under the write lock.
    const [catalog, keys, arrangement] = await Promise.all([
      result(books.getAll()), result(books.getAllKeys()), result(placements.getAll()),
    ])
    const index = catalog.findIndex(book => book.id === bookId)
    const book: CompletedBook = catalog[index]
    if (!book) throw new ReadingError('This book is unavailable. Reload your library.')
    const history = historyOf(book)
    const { started, finished, editionIds } = details
    if (previous) {
      const saved = history.reads.find(read => read.id === previous.id)
      if (!saved || saved.started !== previous.started || saved.finished !== previous.finished ||
          saved.editionIds.length !== previous.editionIds.length ||
          saved.editionIds.some((id, i) => id !== previous.editionIds[i])) {
        throw new ReadingError('This read changed in another tab. Reload to see the latest dates and editions.')
      }
      Object.assign(saved, { started, finished, editionIds })
    } else {
      history.reads.push({ started, finished, editionIds, id: crypto.randomUUID() })
    }
    history.editions.push(...additions)
    validateHistory(history)
    book.readingHistory = history
    await result(books.put(book, keys[index]))
    return { books: catalog.reverse(), placements: arrangement }
  })
}

export async function exportCatalog(unsaved?: BookInput) {
  const library = await openLibrary()
  if (unsaved) library.books.unshift(completedBook(unsaved))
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
