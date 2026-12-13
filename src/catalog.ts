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

function openCatalog(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('virtual-library-guest', 1)
    request.onupgradeneeded = () => {
      // The generated key records insertion order independently of reading dates.
      request.result.createObjectStore(storeName, { autoIncrement: true })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => {
      request.onsuccess = () => request.result.close()
      reject(new Error('Close other library tabs and try again.'))
    }
  })
}

async function transact<T>(
  mode: 'readonly' | 'readwrite',
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await openCatalog()
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(storeName, mode)
      const request = run(transaction.objectStore(storeName))
      // A successful request can still be rolled back before the transaction commits.
      transaction.oncomplete = () => resolve(request.result)
      transaction.onabort = () => reject(transaction.error ?? new Error('Catalog transaction aborted.'))
    })
  } finally {
    database.close()
  }
}

export async function listCompletedBooks(): Promise<CompletedBook[]> {
  const books = await transact<CompletedBook[]>('readonly', (store) => store.getAll())
  return books.reverse()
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
  await transact('readwrite', (store) => store.add(book))
  return book
}
