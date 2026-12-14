export const formats = ['Print', 'Ebook', 'Audiobook'] as const
export type Edition = { id: string; format: typeof formats[number]; name: string }

// Keep the reader's precision in the value. A tilde denotes an approximate year.
export type Read = { id: string; editionIds: string[]; started: string | null; finished: string | null }
export type ReadingHistory = { editions: Edition[]; reads: Read[] }

export function historyOf(book: { id: string; completed: true; readingHistory?: ReadingHistory }): ReadingHistory {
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

// Only confirmed reads enter ReadingHistory. An abandoned attempt keeps its
// last known progress when the reader starts again.
export type Attempt = { id: string; state: 'planned' | 'reading' | 'abandoned'; percent: number }
export type ReadingAction =
  | { type: 'start' }
  | { type: 'progress' | 'abandon' | 'finish'; percent: number }

export function validateAttempts(attempts: Attempt[], completed: boolean, reads: Read[]) {
  const ids = new Set(reads.map(read => read.id))
  if (!Array.isArray(attempts) || (!completed && !attempts.length)) throw new ReadingError('Invalid reading list.')
  for (const [index, attempt] of attempts.entries()) {
    if (!attempt || typeof attempt.id !== 'string' || !attempt.id.trim() || ids.has(attempt.id) ||
        !['planned', 'reading', 'abandoned'].includes(attempt.state) ||
        (attempt.state === 'planned' && (completed || attempts.length !== 1 || attempt.percent !== 0)) ||
        (attempt.state !== 'abandoned' && index !== attempts.length - 1) ||
        !Number.isInteger(attempt.percent) || attempt.percent < 0 || attempt.percent > 100) {
      throw new ReadingError('Invalid reading attempt or progress.')
    }
    ids.add(attempt.id)
  }
}

export function updateAttempts(attempts: Attempt[], action: ReadingAction) {
  const last = attempts.at(-1)
  if (action.type === 'start') {
    if (last?.state === 'reading') throw new ReadingError('Already reading this book.')
    if (last?.state === 'planned') last.state = 'reading'
    else attempts.push({ id: crypto.randomUUID(), state: 'reading', percent: 0 })
    return
  }
  if (last?.state !== 'reading') throw new ReadingError('Start reading first.')
  if (!Number.isInteger(action.percent) || action.percent < 0 || action.percent > 100) {
    throw new ReadingError('Enter a whole percentage from 0 to 100.')
  }
  switch (action.type) {
    case 'progress': last.percent = action.percent; return
    case 'abandon': last.state = 'abandoned'; last.percent = action.percent; return
    case 'finish': return attempts.pop()
    default: throw new ReadingError('Unknown reading action.')
  }
}
