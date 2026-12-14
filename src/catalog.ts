import {
  evidence, historyOf, listState, ReadingError, updateAttempts, validateAttempts, validateHistory,
  type Attempt, type Edition, type ImportRecord, type Read, type ReadingAction, type ReadingHistory,
} from './reading'
import { importRead, separate, type Separation } from './reconcile'
import { protectedRating, ratingState, resolveRating } from './importRatings'
import { parseCsv, proposedRating, reviewCsv, type CsvMapping } from './csv'
import { saveOmnibus, type OmnibusDraft } from './omnibus'
import { encodeCatalog, verifyCatalog } from './backup'
import { completedEditions, intendedVolumes, validateDisplay, volumes, type Display } from './display'
import {
  isShelved, PlacementConflict, planPlacement, previewDesk, previewMove, shelfRow,
  type Destination, type DisplayPlacement, type Position,
} from './nook'

type Work = {
  id: string
  title: string
  author: string
  attempts?: Attempt[]
  listSource?: ImportRecord
  completionDate: null
  edition: null
  isbn: null
  cover: null
}

export type CompletedBook = Work & { completed: true; readingHistory?: ReadingHistory; display?: Display }
export type UnfinishedBook = Work & { completed: false; attempts: Attempt[]; readingHistory?: never }
export type CatalogBook = CompletedBook | UnfinishedBook

// Keep the original stores and insertion keys. Older clients cannot safely
// interpret placements for extra editions or split volumes.
const storeName = 'completed-books'
const placementStore = 'nook-placements'

function openCatalog(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('virtual-library-guest', 5)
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
    const volume = intendedVolumes(library.books).find(v => v.book.id === bookId)
    if (!volume) {
      throw new PlacementConflict('This book is unavailable. Reload your library.')
    }
    const copy = planPlacement(library.placements, bookId, position, volume.copyId)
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
      return transact('readwrite', async (books, placements) => {
        const [catalog, keys, arrangement] = await Promise.all([
          result(books.getAll()), result(books.getAllKeys()), result(placements.getAll()),
        ])
        const key = new Map(catalog.map((book, i) => [book.id, keys[i]]))
        const library = partition(catalog, arrangement)
        const current = reviewCsv(csv, mapping, library).rows.filter(row => selected.has(row.selectionId))
        if (current.every(row => row.imported)) return { library, added: 0 }
        if (current.some(row => JSON.stringify(row) !== JSON.stringify(offered.get(row.selectionId)))) {
          throw new ReadingError('Your catalog changed. Review the file again before importing.')
        }
        const batchId = crypto.randomUUID()
        const existing = new Map(library.books.map(book => [book.id, book]))
        const changed = new Set<CompletedBook>()
        const additions = new Map<number, CompletedBook>()
        const newReadIds = new Map<number, string>()
        for (const row of current) {
          const { selectionId, status, choices: options, defaultChoice, reason, imported, update, ...record } = row
          if (status === 'list') {
            const book = plannedBook(record)
            book.attempts[0].state = listState(record)!
            book.listSource = { ...record, batchId }
            await result(books.add(book))
            library.unfinished ??= []
            library.unfinished.unshift(book)
            continue
          }
          if (update) {
            const book = existing.get(update.workId)!
            const read = historyOf(book).reads.find(read => read.id === update.readId)!
            const source = evidence(read)[update.index]
            source.ratingChanges ??= []
            source.ratingChanges.push({ batchId, line: row.line, rating: row.rating, scale: row.scale })
            read.ratingOverride = update.state.override
            read.rating = proposedRating(row, current, choices).score
            changed.add(book)
            continue
          }
          const index = choices[selectionId] ?? defaultChoice
          const choice = index !== undefined && Number.isInteger(index) ? options?.[index] : undefined
          if (status === 'match' && !choice) throw new ReadingError('Choose how to save row ' + row.line + '.')
          const readId = choice?.linkSelection ? newReadIds.get(choice.linkSelection) : choice?.readId
          if (choice?.linkSelection && !readId) {
            throw new ReadingError('Select row ' + choice.afterLine + ' with the matching read before linking row ' + row.line + '.')
          }
          let book: CompletedBook
          if (choice?.afterLine) {
            const earlier = additions.get(choice.afterLine)
            if (!earlier) throw new ReadingError('Select row ' + choice.afterLine + ' before adding its reread.')
            book = earlier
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
          importRead(book.readingHistory, { ...record, batchId }, readId)
          if (!readId) newReadIds.set(selectionId, book.readingHistory.reads.at(-1)!.id)
        }
        for (const book of [...changed, ...additions.values()]) {
          validateHistory(book.readingHistory!)
          validateDisplay(book)
        }
        for (const book of changed) await result(books.put(book, key.get(book.id)))
        for (const book of additions.values()) {
          await result(books.add(book))
          library.books.unshift(book)
        }
        const updated = current.filter(row => row.update).length
        return { library, added: current.length - updated, updated }
      })
    },
  }
}

export function separateImport(previous: CompletedBook, action: Separation) {
  return transact('readwrite', async (books, placements) => {
    const [catalog, keys] = await Promise.all([result(books.getAll()), result(books.getAllKeys())])
    const index = catalog.findIndex(book => book.id === previous.id)
    const book: CompletedBook = catalog[index]
    if (!book?.readingHistory || JSON.stringify(book) !== JSON.stringify(previous)) {
      throw new ReadingError('This book changed in another tab. Reload to see the latest details.')
    }
    const split = separate(book.readingHistory, action)
    validateHistory(book.readingHistory)
    validateDisplay(book)
    if (split) {
      const other = completedBook({ ...split.record, completed: true })
      validateHistory(split.history)
      await result(books.add({ ...other, readingHistory: split.history }))
    }
    await result(books.put(book, keys[index]))
    return snapshot(books, placements)
  })
}

function editBook(bookId: string, edit: (
  book: CatalogBook, arrangement: DisplayPlacement[], remove: Set<string>,
) => CatalogBook) {
  return transact('readwrite', async (books, placements) => {
    // Keep the insertion key and check the edited record under the write lock.
    const [catalog, keys, arrangement] = await Promise.all([
      result(books.getAll()), result(books.getAllKeys()), result(placements.getAll()),
    ])
    const index = catalog.findIndex(book => book.id === bookId)
    if (index < 0) throw new ReadingError('This book is unavailable. Reload your library.')
    const remove = new Set<string>()
    const book = edit(catalog[index], arrangement, remove)
    if (book.readingHistory) validateHistory(book.readingHistory)
    if (book.completed) validateDisplay(book)
    validateAttempts(book.attempts ?? [], book.completed, book.completed ? historyOf(book).reads : [])
    catalog[index] = book
    for (const id of remove) await result(placements.delete(id))
    await result(books.put(book, keys[index]))
    return partition(catalog, arrangement.filter(p => !remove.has(p.bookId)))
  })
}

export type DisplayAction =
  | { type: 'archive' | 'restore' }
  | { type: 'omnibus'; draft: OmnibusDraft | null }
  | { type: 'add'; editionId: string }
  | { type: 'remove' | 'unshelve'; bookId: string }

export function changeDisplay(previous: GuestLibrary, workId: string, action: DisplayAction) {
  const seen = previous.books.find(b => b.id === workId)
  return editBook(workId, (book, arrangement, remove) => {
    if (!book.completed || !seen ||
        JSON.stringify(book.display) !== JSON.stringify(seen.display) ||
        JSON.stringify(completedEditions(book)) !== JSON.stringify(completedEditions(seen))) {
      throw new ReadingError('Display choices changed in another tab. Reload your library.')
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
    return { ...book, display }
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

export function saveRead(bookId: string, previous: Read | null, details: ReadDetails, additions: Edition[],
  policy?: { override: boolean; preferred?: string }): Promise<GuestLibrary> {
  return editBook(bookId, book => {
    if (!book.completed) throw new ReadingError('Confirm your first completion before editing reads.')
    const history = historyOf(book)
    const { started, finished, editionIds, rating } = details
    const changes = { started, finished, editionIds, ...(rating !== undefined && { rating }) }
    if (previous) {
      const saved = history.reads.find(read => read.id === previous.id)
      if (!saved || saved.started !== previous.started || saved.finished !== previous.finished ||
          saved.rating !== previous.rating ||
          (policy && JSON.stringify(ratingState(saved)) !== JSON.stringify(ratingState(previous))) ||
          saved.editionIds.length !== previous.editionIds.length ||
          saved.editionIds.some((id, i) => id !== previous.editionIds[i])) {
        throw new ReadingError('This read changed in another tab. Reload to see the latest details.')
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
    if (await result(books.count()) || await result(placements.count())) {
      throw new CatalogOccupied('Restore in an empty guest library to protect your current books.')
    }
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
    const volume = intendedVolumes(library.books).find(v => v.book.id === bookId)
    if (!volume ||
        actual.length !== before.length || actual.some(p => !before.some(old => samePlacement(old, p)))) {
      throw new PlacementConflict('The arrangement changed. Reload to see the latest positions.')
    }
    if (!after.some(p => p.bookId === bookId)) await result(placements.delete(bookId))
    for (const copy of after) {
      const saved = actual.find(p => p.copyId === copy.copyId)
      if (!saved) {
        // Reuse the binding retained while a volume was off display. The
        // accepted change must also use this identity for undo and redo.
        copy.copyId = volume.copyId ?? copy.copyId
        await result(placements.add(copy))
      } else if (!samePlacement(saved, copy)) await result(placements.put(copy))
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

  async display(library: GuestLibrary, workId: string, action: DisplayAction) {
    const saved = await changeDisplay(library, workId, action)
    if (action.type === 'unshelve') {
      const { bookId } = action
      const source = library.placements.find(p => p.bookId === bookId)!
      const shelf = isShelved(source) ? source.shelf : 0
      // Only the removed position was checked against the caller's snapshot.
      // Keep any neighbors another tab placed before the transaction.
      const after = shelf ? shelfRow(saved.placements, shelf) : []
      this.past.push(structuredClone({ shelf, bookId, before: [...after, source], after }))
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
