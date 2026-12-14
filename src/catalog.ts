import { PlacementConflict, planPlacement, previewMove, shelfRow, type Destination, type Placement, type Position } from './nook'

export type CompletedBook = {
  id: string
  title: string
  author: string
  completed: true
  completionDate: null
  edition: null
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

export type GuestLibrary = { books: CompletedBook[]; placements: Placement[] }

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

export async function addCompletedBook(input: {
  title: string
  author: string
  completed: boolean
}): Promise<CompletedBook> {
  const title = input.title.trim()
  const author = input.author.trim()
  if (!title || !author || input.completed !== true) {
    throw new Error('Enter a title and author and confirm you finished the book.')
  }

  const book: CompletedBook = {
    id: crypto.randomUUID(),
    title,
    author,
    completed: true,
    completionDate: null,
    edition: null,
    isbn: null,
    cover: null,
  }
  await transact('readwrite', store => result(store.add(book)))
  return book
}

export function searchCompletedBooks(books: CompletedBook[], query: string) {
  const normalize = (text: string) => text.normalize('NFKC').toUpperCase().trim().replace(/\s+/g, ' ')
  const term = normalize(query)
  if (!term) return books
  return books.filter(book => normalize(book.title).includes(term) || normalize(book.author).includes(term))
}

type ShelfChange = { shelf: number, bookId: string, before: Placement[], after: Placement[] }

function saveShelf({ shelf, bookId, before, after }: ShelfChange) {
  return transact('readwrite', async (books, placements) => {
    const library = await snapshot(books, placements)
    const actual = shelfRow(library.placements, shelf)
    // A second tab may have moved a neighbor or shelved the new book elsewhere.
    if (!library.books.some(book => book.id === bookId) ||
        library.placements.some(p => p.bookId === bookId && p.shelf !== shelf) ||
        actual.length !== before.length || actual.some((p, i) =>
          p.copyId !== before[i].copyId || p.bookId !== before[i].bookId ||
          p.offset !== before[i].offset || p.dimensions.thickness !== before[i].dimensions.thickness)) {
      throw new PlacementConflict('The arrangement changed. Reload to see the latest positions.')
    }

    if (!after.some(p => p.bookId === bookId)) await result(placements.delete(bookId))
    for (const copy of after) {
      const saved = actual.find(p => p.copyId === copy.copyId)
      if (!saved) await result(placements.add(copy))
      else if (saved.offset !== copy.offset) await result(placements.put({ ...saved, offset: copy.offset }))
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

  async confirm(placements: Placement[], bookId: string, target: Destination) {
    const before = structuredClone(shelfRow(placements, target.shelf))
    const after = previewMove(placements, bookId, target, crypto.randomUUID())
    const change = { shelf: target.shelf, bookId, before, after }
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
