import { ReadingError } from './reading'
import type { Candidate } from './reconcile'

export function isAudible(headers: string[]) {
  const names = headers.map(name => name.toLowerCase())
  // Neither library export has a finish date column. Keep dated logs
  // mappable even if they also carry an ASIN and a progress/status field.
  if (names.some(name => /^(finished|finish date|date finished|date read|completed|completion date)$/.test(name.replaceAll('_', ' ')))) {
    return false
  }
  return names.includes('authors') && names.includes('asin') &&
    ['is_finished', 'progress', 'purchase date', 'purchase_date', 'status'].some(key => names.includes(key))
}

// audible-cli library export -f csv and Audible Library Extractor's default CSV.
// Both describe a library item, not a dated listening event. In particular,
// neither acquisition timestamps nor a percentage identify a finished read.
export function audibleHeaderError(headers: string[]) {
  const names = headers.map(name => name.toLowerCase())
  if (!['asin', 'title', 'authors'].every(name => names.includes(name)) ||
      names.includes('is_finished') === names.includes('progress') || new Set(names).size !== names.length) {
    return 'Unsupported Audible CSV. Include ASIN, Title, Authors and either is_finished (audible-cli) or Progress (Audible Library Extractor) once each.'
  }
}

export function audibleColumns(headers: string[]) {
  const problem = audibleHeaderError(headers)
  if (problem) throw new ReadingError(problem)
  const names = headers.map(name => name.toLowerCase())
  const cli = names.includes('is_finished')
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
