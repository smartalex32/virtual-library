import type { Candidate } from './reconcile'
import { ReadingError, type Attempt } from './reading'

export function isGoodreads(headers: string[]) {
  const names = headers.map(name => name.toLowerCase())
  return names.includes('exclusive shelf') && (names.includes('book id') || names.includes('date read'))
}

export function listState(shelf?: string): Attempt['state'] | undefined {
  switch (shelf) {
    case 'currently-reading': return 'reading'
    case 'to-read': return 'planned'
    case 'did-not-finish': return 'abandoned'
  }
}

// Goodreads wraps numeric identifiers as spreadsheet strings to retain
// leading zeroes. Never evaluate cell contents or convert IDs to numbers.
function identifier(value: string) {
  return value.trim().replace(/^="([^"]*)"$/, '$1').trim() || undefined
}

function dateRead(value: string) {
  if (!value || /^unknown$/i.test(value)) return null
  const match = /^(\d{4})[/-](\d{1,2})(?:[/-](\d{1,2}))?$/.exec(value)
  if (!match) return value
  const [, year, month, day] = match
  if (!Number(month) && !Number(day)) return year
  return year + '-' + month.padStart(2, '0') + (Number(day) ? '-' + day.padStart(2, '0') : '')
}

export function goodreadsColumns(headers: string[]) {
  const names = headers.map(name => name.toLowerCase())
  if (!['title', 'author', 'exclusive shelf'].every(key => names.includes(key)) || new Set(names).size !== names.length) {
    throw new ReadingError('Check the Goodreads headers. Include Title, Author and Exclusive Shelf once each.')
  }
  return (line: number, cells: string[]) => {
    const get = (key: string) => cells[names.indexOf(key)]?.trim() ?? ''
    const shelf = get('exclusive shelf')
    const isbn = identifier(get('isbn'))
    const isbn13 = identifier(get('isbn13'))
    const rawDate = get('date read')
    const binding = get('binding').toLowerCase()
    const format = /^(paperback|hardcover|mass market paperback|board book)$/.test(binding) ? 'Print'
      : /^(kindle edition|ebook|nook book)$/.test(binding) ? 'Ebook'
      : /^(audiobook|audio cd|audible audio|audio cassette)$/.test(binding) ? 'Audiobook' : undefined
    const rating = get('my rating')
    const candidate: Candidate = {
      line, title: get('title'), author: get('author'), source: 'Goodreads',
      recordId: identifier(get('book id')), finished: dateRead(rawDate),
      goodreads: { shelf, isbn, isbn13, rawDate },
      ...(format && { format, edition: isbn13 ?? isbn }),
      ...(rating && rating !== '0' && { rating, scale: '5' }),
    }
    const error = shelf !== 'read' && !listState(shelf) ? 'Unrecognized Goodreads shelf. Check the exclusive shelf.'
      : rating && !/^[0-5]$/.test(rating) ? 'Use a Goodreads rating from 0 to 5.' : undefined
    return { candidate, error }
  }
}
