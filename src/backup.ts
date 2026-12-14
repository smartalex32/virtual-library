import { validateHistory } from './reading'
import type { GuestLibrary } from './catalog'
import { validateArrangement } from './nook'

const format = 'virtual-library-guest'

async function checksum(library: GuestLibrary) {
  const bytes = new TextEncoder().encode(JSON.stringify(library))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function encodeCatalog(library: GuestLibrary) {
  return JSON.stringify({ format, version: 1, library, sha256: await checksum(library) }, null, 2)
}

export async function verifyCatalog(file: string): Promise<GuestLibrary> {
  const data = JSON.parse(file)
  const library: GuestLibrary = data.library
  if (data.format !== format || data.version !== 1 ||
      !Array.isArray(library.books) || !Array.isArray(library.placements) ||
      data.sha256 !== await checksum(library)) {
    throw new Error('Damaged or unsupported catalog.')
  }

  // Retain extension fields on the original records. Unknown reading details
  // in this version must still be explicit nulls, never guessed or omitted.
  const ids = new Set<string>()
  for (const book of library.books) {
    if (typeof book.id !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(book.id) ||
        ids.has(book.id) || typeof book.title !== 'string' || !book.title.trim() ||
        typeof book.author !== 'string' || !book.author.trim() || book.completed !== true ||
        book.completionDate !== null || book.edition !== null || book.isbn !== null || book.cover !== null) {
      throw new Error('Invalid completed book.')
    }
    if (book.readingHistory !== undefined) validateHistory(book.readingHistory)
    ids.add(book.id)
  }
  validateArrangement(library.placements, ids)
  return library
}
