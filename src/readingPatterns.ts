import { formats, dateLabel } from './reading'
import type { readingTotals } from './readingTotals'

export type Completion = ReturnType<typeof readingTotals>['completions'][number]
export const dimensions = {
  year: 'Finish year', author: 'Author', genre: 'Genre', series: 'Series', format: 'Format', rating: 'Read rating',
}
export type Dimension = keyof typeof dimensions
type Choice = { key: string; label: string }
export type Filters = Partial<Record<Dimension, Choice>>
export const fields = Object.keys(dimensions) as Dimension[]

function name(value: string | undefined, unknown: string): Choice {
  if (!value) return { key: 'missing', label: unknown }
  const key = value.normalize('NFKC').toUpperCase().trim().replace(/\s+/g, ' ')
  return { key: 'name:' + key, label: value === unknown || value === 'All' ? '“' + value + '”' : value }
}

const collator = new Intl.Collator(undefined, { numeric: true })
function alphabetical(a: Choice, b: Choice) {
  return collator.compare(a.label, b.label)
}

function choice(label: string): Choice {
  return { key: label, label }
}

function describe({ book, read, formats: editions }: Completion) {
  const year = read.finished?.split('-')[0]
  const media = formats.filter(format => editions.includes(format) || (format === 'Audiobook' && read.audioMinutes))
  const values = {
    year: choice(year ? dateLabel(year) : 'Undated'),
    author: name(book.author, 'Unknown author'),
    genre: name(book.genre, 'No genre recorded'),
    series: name(book.series, 'No series recorded'),
    format: choice(media.join(' + ') || 'Unknown format'),
    rating: choice(read.rating == null ? 'Unrated' : read.rating + ' / 5'),
  }
  return { values, media }
}

// Use one group per completion, even when either of two formats can find it.
// Keep filter choices independent of the current intersection so empty results
// can be changed without first discarding the reader's other selections.
export function readingPatterns(reads: Completion[], by: Dimension, filters: Filters) {
  const options = new Map(fields.map(field => [field, new Map<string, Choice>()]))
  const groups = new Map<string, Choice & { reads: Completion[] }>()
  let count = 0
  for (const row of reads) {
    const { values, media } = describe(row)
    for (const field of fields) {
      const choices = options.get(field)!
      const value = values[field]
      if (field === 'format' && media.length) {
        for (const format of media) choices.set(format, choice(format))
      } else if (!choices.has(value.key)) choices.set(value.key, value)
    }
    if (!fields.every(field => {
      const filter = filters[field]
      if (!filter) return true
      if (field === 'format' && media.length) return media.some(format => format === filter.key)
      return values[field].key === filter.key
    })) continue

    const group = values[by]
    if (!groups.has(group.key)) groups.set(group.key, { ...group, reads: [] })
    groups.get(group.key)!.reads.push(row)
    count++
  }
  const choices = new Map(fields.map(field => {
    const values = options.get(field)!
    const current = filters[field]
    if (current && !values.has(current.key)) values.set(current.key, current)
    return [field, [...values.values()].sort(alphabetical)]
  }))
  const rows = [...groups.values()].sort((a, b) =>
    by === 'year' || by === 'rating' ? alphabetical(a, b) : b.reads.length - a.reads.length || alphabetical(a, b))
  return { count, rows, choices }
}
