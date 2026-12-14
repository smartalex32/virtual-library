export const formats = ['Print', 'Ebook', 'Audiobook'] as const
export type Edition = { id: string; format: typeof formats[number]; name: string }

// Keep the reader's precision in the value. A tilde denotes an approximate year.
export type Read = { id: string; editionIds: string[]; started: string | null; finished: string | null }
export type ReadingHistory = { editions: Edition[]; reads: Read[] }

export function historyOf(book: { id: string; readingHistory?: ReadingHistory }): ReadingHistory {
  // A quick entry (including an older save) already represents one completion.
  return book.readingHistory ?? {
    editions: [],
    reads: [{ id: book.id, editionIds: [], started: null, finished: null }],
  }
}

export class ReadingError extends Error {}

function checkDate(value: string | null) {
  if (value === null) return
  if (typeof value === 'string' && /^(?:~\d{4}|\d{4}(?:-(?:0[1-9]|1[0-2])(?:-\d{2})?)?)$/.test(value) &&
      !value.includes('0000') && (value.length !== 10 ||
        new Date(value).toJSON()?.slice(0, 10) === value)) return
  throw new ReadingError('Enter a valid date like 2024-02-29, 2024-02, 2024 or ~2024. Leave unknown dates blank.')
}

export function validateHistory(history: ReadingHistory) {
  if (!Array.isArray(history.editions) || !Array.isArray(history.reads) || !history.reads.length) {
    throw new ReadingError('Invalid reading history.')
  }
  const ids = new Set<string>()
  const labels = new Set<string>()
  for (const edition of history.editions) {
    const label = edition.format + ':' + edition.name
    if (typeof edition.id !== 'string' || !edition.id.trim() || ids.has(edition.id) ||
        !formats.includes(edition.format) || typeof edition.name !== 'string' ||
        edition.name.trim() !== edition.name || labels.has(label)) {
      throw new ReadingError('Choose a distinct edition name or select an existing edition.')
    }
    ids.add(edition.id)
    labels.add(label)
  }

  const reads = new Set<string>()
  for (const read of history.reads) {
    if (typeof read.id !== 'string' || !read.id.trim() || reads.has(read.id) ||
        !Array.isArray(read.editionIds) || read.editionIds.some(id => !ids.has(id)) ||
        new Set(read.editionIds).size !== read.editionIds.length) {
      throw new ReadingError('Invalid reading experience.')
    }
    reads.add(read.id)
    checkDate(read.started)
    checkDate(read.finished)
    if (read.started && read.finished && !read.started.startsWith('~') && !read.finished.startsWith('~')) {
      const precision = Math.min(read.started.length, read.finished.length)
      if (read.started.slice(0, precision) > read.finished.slice(0, precision)) {
        throw new ReadingError('The finish date can’t be before the start date.')
      }
    }
  }
}
