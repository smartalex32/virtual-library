import type { CompletedBook } from './catalog'
import { historyOf, type Contribution, type Read } from './reading'

// When two finishes overlap at their recorded precision, keep the reader's
// order. An undated or approximate first read may predate any dated rereads.
function firstRead(reads: Read[]) {
  let first = 0
  for (const [index, read] of reads.entries()) {
    const a = read.finished
    const b = reads[first].finished
    if (!a || !b || a.startsWith('~') || b.startsWith('~')) continue
    const precision = Math.min(a.length, b.length)
    if (a.slice(0, precision) < b.slice(0, precision)) first = index
  }
  return first
}

export type Portion = Contribution | 'missing' | undefined

function coverage(portions: Portion[]) {
  let known = 0, estimated = 0, missing = 0
  for (const portion of portions) {
    if (portion === 'missing') missing++
    else if (portion?.estimated) estimated += portion.amount
    else if (portion) known += portion.amount
  }
  return { known, estimated, missing }
}

export function readingTotals(books: CompletedBook[], year?: string) {
  const years = new Set<string>()
  let approximate = 0, undated = 0
  const works = []
  const completions = []
  for (const book of books) {
    const { reads, editions } = historyOf(book)
    const first = firstRead(reads)
    const volume = book.display?.omnibus
    const included = []
    for (const [index, read] of reads.entries()) {
      const date = read.finished
      const exactYear = date && !date.startsWith('~') ? date.slice(0, 4) : undefined
      if (exactYear) years.add(exactYear)
      else if (date) approximate++
      else undated++
      if (year && exactYear !== year) continue

      const formats = new Set(editions.filter(e => read.editionIds.includes(e.id)).map(e => e.format))
      const audio = formats.has('Audiobook') || !!read.audioMinutes
      // A volume length belongs to the original completion only. It cannot
      // tell us how far someone read on paper if they also listened.
      const length = index === 0 && !audio && volume?.pages
      const pages: Portion = read.pages ?? (length ? { amount: length, estimated: false } :
        formats.has('Print') || formats.has('Ebook') ? 'missing' : undefined)
      const audioMinutes: Portion = read.audioMinutes ?? (audio ? 'missing' : undefined)
      const row = { book, number: index + 1, read, reread: index !== first,
        formats: [...formats], pages, audioMinutes }
      included.push(row)
      completions.push(row)
    }
    if (!included.length) continue
    const credited = volume?.works.filter(work => work.credited)
    if (credited?.length) {
      for (const part of credited) works.push({ title: part.title, volume: book.title, book, reads: included })
    } else works.push({ title: book.title, book, reads: included })
  }
  return {
    years: [...years].sort().reverse(), approximate, undated,
    works, completions, rereads: completions.filter(row => row.reread),
    pages: coverage(completions.map(row => row.pages)),
    audioMinutes: coverage(completions.map(row => row.audioMinutes)),
    unresolved: completions.filter(row => !row.pages && !row.audioMinutes).length,
  }
}
