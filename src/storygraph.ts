import { checkDate, listState, ReadingError } from './reading'
import type { Candidate } from './reconcile'

export function isStoryGraph(headers: string[]) {
  const names = headers.map(name => name.toLowerCase())
  return ['authors', 'read status', 'read count', 'dates read', 'star rating'].every(key => names.includes(key))
}

// Dates Read uses year-first ranges. Older exports also used day/month/year
// in Last Date Read. Preserve partial dates without supplying a missing day.
function date(value: string) {
  const legacy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value)
  const parts = legacy ? [legacy[3], legacy[2], legacy[1]] : value.split(/[/-]/)
  const result = parts.map(p => p.padStart(2, '0')).join('-')
  checkDate(result)
  return result
}

function range(value: string) {
  const match = /^(?:(\d{4}(?:[/-]\d{1,2}){0,2})?\s*-\s*)?(\d{4}(?:[/-]\d{1,2}){0,2})$/.exec(value)
  if (!match) throw new ReadingError('Invalid date range.')
  const started = match[1] ? date(match[1]) : null
  const finished = date(match[2])
  if (started) {
    const length = Math.min(started.length, finished.length)
    if (started.slice(0, length) > finished.slice(0, length)) throw new ReadingError('Reversed dates.')
  }
  return { started, finished, raw: value }
}

export function storyGraphColumns(headers: string[]) {
  const names = headers.map(name => name.toLowerCase())
  const required = ['title', 'authors', 'read status', 'read count', 'dates read', 'star rating']
  if (new Set(names).size !== names.length || !required.every(key => names.includes(key))) {
    throw new ReadingError('Check the StoryGraph headers. Include Title, Authors, Read Status, Read Count, Dates Read and Star Rating once each.')
  }
  return (line: number, cells: string[]) => {
    const get = (key: string) => cells[names.indexOf(key)]?.trim() ?? ''
    const status = get('read status')
    const uid = get('isbn/uid')
    const binding = get('format').toLowerCase()
    const format = /^(paperback|hardcover|physical|print)$/.test(binding) ? 'Print'
      : /^(digital|ebook)$/.test(binding) ? 'Ebook'
      : /^(audio|audiobook)$/.test(binding) ? 'Audiobook' : undefined
    const rating = get('star rating')
    const dates = get('dates read')
    const last = get('last date read')
    const count = get('read count')
    const base: Candidate = {
      line, title: get('title'), author: get('authors'), source: 'StoryGraph', finished: null,
      storygraph: { status, uid, binding, raw: dates, started: null, count, ordinal: 1, last },
      ...(format && { format, edition: uid || undefined }),
      ...(rating && { rating, scale: '5' }),
    }
    const reject = (error: string) => [{ candidate: base, error }]
    if (rating && !/^(?:[0-4](?:\.(?:0+|250*|50*|750*))?|5(?:\.0+)?)$/.test(rating)) {
      return reject('Use a rating from 0 to 5 in quarter stars.')
    }
    if (status !== 'read' && !listState(base)) return reject('Check the StoryGraph reading status.')
    if (count && !/^\d+$/.test(count)) return reject('Check the read count.')
    const ambiguous = 'Unclear rereads. Check the read count and give each read a distinct finish date.'
    if (status !== 'read') return Number(count) ? reject(ambiguous) : [{ candidate: base }]
    try {
      const latest = last ? date(last) : null
      const reads = dates ? dates.split(',').map(item => range(item.trim()))
        .sort((a, b) => a.finished.localeCompare(b.finished))
        : [{ started: null, finished: latest, raw: last }]
      if (Number(count) !== reads.length || (latest && latest !== reads.at(-1)!.finished) ||
          reads.some(({ finished }, i) => i && finished!.startsWith(reads[i - 1].finished!))) {
        return reject(ambiguous)
      }
      // One score per export row. Do not copy it onto each earlier read.
      return reads.map(({ raw, started, finished }, i) => {
        const candidate = { ...base, finished, storygraph: { ...base.storygraph!, raw, started, ordinal: i + 1 } }
        if (i < reads.length - 1) {
          delete candidate.rating
          delete candidate.scale
        }
        return { candidate }
      })
    } catch {
      return reject('Check the StoryGraph dates. Use YYYY/MM/DD or a start–finish range for each read.')
    }
  }
}
