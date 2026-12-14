import { ReadingError } from './reading'
import type { Candidate } from './reconcile'

export function isAudible(headers: string[]) {
  const names = headers.map(name => name.toLowerCase())
  const libraryField = ['is_finished', 'progress', 'purchase date', 'purchase_date', 'status'].some(key => names.includes(key))
  return libraryField && (names.includes('asin') ||
    names.includes('authors') && (names.includes('is_finished') || names.includes('purchase date')))
}

// audible-cli library export -f csv and Audible Library Extractor's default CSV.
// Both describe a library item, not a dated listening event. In particular,
// neither acquisition timestamps nor a percentage identify a finished read.
export function audibleColumns(headers: string[]) {
  const names = headers.map(name => name.toLowerCase())
  const cli = names.includes('is_finished')
  if (!['asin', 'title', 'authors'].every(name => names.includes(name)) ||
      cli === names.includes('progress') || new Set(names).size !== names.length) {
    throw new ReadingError('Unsupported Audible CSV. Include ASIN, Title, Authors and either is_finished (audible-cli) or Progress (Audible Library Extractor) once each.')
  }
  return (line: number, cells: string[]) => {
    const get = (key: string) => cells[names.indexOf(key)]?.trim() ?? ''
    const asin = get('asin').toUpperCase()
    const progress = get(cli ? 'is_finished' : 'progress')
    const marked = cli ? /^true$/i.test(progress) : /^finished$/i.test(progress)
    const candidate: Candidate = {
      line, source: 'Audible', title: get('title'), author: get('authors'),
      format: 'Audiobook', edition: asin, finished: null,
      audible: { marked, purchased: get(cli ? 'purchase_date' : 'purchase date') },
    }
    const error = !/^[A-Z0-9]{10}$/.test(asin) ? 'Check the 10-character ASIN.'
      : cli && progress && !/^(true|false)$/i.test(progress) ? 'Expected True, False or a blank is_finished field.'
      : undefined
    return { candidate, error }
  }
}
