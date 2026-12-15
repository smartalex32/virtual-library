import type { CatalogBook, CompletedBook, GuestLibrary } from './catalog'
import { attachments, type JournalEntry } from './journal'
import { emblems, type Threshold } from './milestones'
import { readingCredit } from './omnibus'
import { dateLabel, historyOf, overallRating } from './reading'
import { readingTotals, type Portion } from './readingTotals'

export type DatePrecision = 'day' | 'month' | 'year' | 'approximate' | 'unknown'
export type Completion = ReturnType<typeof readingTotals>['completions'][number]
export type TotalsSummary = ReturnType<typeof readingTotals>

const monthNames = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const

export function datePrecision(value: string | null): DatePrecision {
  if (!value) return 'unknown'
  if (value.startsWith('~')) return 'approximate'
  if (value.length === 4) return 'year'
  if (value.length === 7) return 'month'
  return 'day'
}

export function exactYearOf(value: string | null): string | undefined {
  if (!value || value.startsWith('~')) return undefined
  return value.slice(0, 4)
}

export function approximateYearOf(value: string | null): string | undefined {
  if (!value || !value.startsWith('~')) return undefined
  return value.slice(1, 5)
}

export function retrospectiveYears(library: GuestLibrary): string[] {
  const years = new Set<string>()
  for (const book of library.books) {
    for (const read of historyOf(book).reads) {
      const year = exactYearOf(read.finished)
      if (year) years.add(year)
    }
  }
  for (const book of [...library.books, ...(library.unfinished ?? [])]) {
    for (const entry of book.journal ?? []) {
      if (entry.deletedAt) continue
      const year = exactYearOf(entry.eventDate)
      if (year) years.add(year)
    }
  }
  return [...years].sort().reverse()
}

export type RetrospectiveBook = {
  book: CompletedBook
  reads: Completion[]
  creditedTitles: string[]
  overallRating: number | null
  catalogFavorite: boolean
  archived: boolean
  earliestDate: string
}

export type RetrospectiveMemory = {
  key: string
  book: CatalogBook
  entry: JournalEntry
  targetLabel: string
  bookInYear: boolean
  match: 'eventDate' | 'readLink'
  linkedReadLabel?: string
  hasPhoto: boolean
}

export type PrecisionSummary = { day: number; month: number; year: number }

export type MonthBucket = {
  month: number
  label: string
  completions: number
  titles: string[]
}

export type AnnualCandidates = {
  year: string
  totals: TotalsSummary
  books: RetrospectiveBook[]
  memories: RetrospectiveMemory[]
  precision: PrecisionSummary
  months: MonthBucket[]
  yearOnlyCount: number
  approximateForYear: number
  otherApproximate: number
  undatedReads: number
  approximateMemoriesForYear: number
  undatedMemoriesOnYearBooks: number
  milestonesReached: (typeof emblems)[number][]
  confirmedBefore: number
  undatedMilestoneWorks: number
  coverageNotes: string[]
}

export type RetrospectiveSelection = {
  bookIds: string[]
  favoriteBookIds: string[]
  memoryKeys: string[]
  photoMemoryKeys: string[]
  includeRatings: boolean
  includeMilestones: boolean
}

export type RetrospectivePreviewData = {
  year: string
  published: false
  totals: TotalsSummary
  favorites: RetrospectiveBook[]
  otherBooks: RetrospectiveBook[]
  memories: (RetrospectiveMemory & { includePhoto: boolean })[]
  precision: PrecisionSummary
  months: MonthBucket[]
  yearOnlyCount: number
  approximateForYear: number
  otherApproximate: number
  undatedReads: number
  milestones: (typeof emblems)[number][]
  includeRatings: boolean
  coverageNotes: string[]
}

function bookCredit(book: CompletedBook) {
  return book.display?.omnibus ? readingCredit(book.display.omnibus).works : 1
}

function earliestExactYear(book: CompletedBook): string | undefined {
  let earliest: string | undefined
  for (const read of historyOf(book).reads) {
    const year = exactYearOf(read.finished)
    if (year && (!earliest || year < earliest)) earliest = year
  }
  return earliest
}

function plural(count: number, singular: string, many = singular + 's') {
  return `${count} ${count === 1 ? singular : many}`
}

function summarizePrecision(completions: Completion[]) {
  const precision: PrecisionSummary = { day: 0, month: 0, year: 0 }
  const monthMap = new Map<number, { completions: number; titles: string[] }>()
  for (const row of completions) {
    const kind = datePrecision(row.read.finished)
    if (kind === 'day' || kind === 'month' || kind === 'year') {
      precision[kind]++
    }
    if ((kind === 'day' || kind === 'month') && row.read.finished) {
      const month = Number(row.read.finished.slice(5, 7))
      if (month >= 1 && month <= 12) {
        const bucket = monthMap.get(month) ?? { completions: 0, titles: [] }
        bucket.completions++
        if (!bucket.titles.includes(row.book.title)) bucket.titles.push(row.book.title)
        monthMap.set(month, bucket)
      }
    }
  }
  const months: MonthBucket[] = [...monthMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([month, data]) => ({ month, label: monthNames[month - 1], ...data }))
  return { precision, months, yearOnlyCount: precision.year }
}

function buildCoverageNotes(params: {
  year: string
  totals: TotalsSummary
  precision: PrecisionSummary
  approximateForYear: number
  otherApproximate: number
  undatedReads: number
  approximateMemoriesForYear: number
  undatedMemoriesCount: number
  showingMilestones: boolean
  undatedMilestoneWorks: number
}) {
  const {
    year, totals, precision, approximateForYear, otherApproximate, undatedReads,
    approximateMemoriesForYear, undatedMemoriesCount, showingMilestones, undatedMilestoneWorks,
  } = params
  const notes: string[] = []
  const count = totals.completions.length
  if (count > 0) {
    const parts: string[] = []
    if (precision.day) parts.push(`${plural(precision.day, 'day-dated read')}`)
    if (precision.month) parts.push(`${plural(precision.month, 'month-only read')}`)
    if (precision.year) parts.push(`${plural(precision.year, 'year-only read')}`)
    const partial = precision.month + precision.year
    if (partial > 0) {
      notes.push(
        `Date precision for ${year}: ${parts.join(', ')}. Partial dates are shown as recorded without guessing a month or day.`
      )
    } else {
      notes.push(`Date precision for ${year}: ${parts.join(', ')}.`)
    }
  } else {
    notes.push(`No confirmed completions from ${year} are included.`)
  }
  if (approximateForYear > 0) {
    notes.push(
      `${plural(approximateForYear, 'approximate finish', 'approximate finishes')} marked Around ${year} (~${year}) ${approximateForYear === 1 ? 'stays' : 'stay'} excluded from confirmed ${year} totals.`
    )
  }
  if (otherApproximate > 0 || undatedReads > 0) {
    const pieces: string[] = []
    if (otherApproximate > 0) pieces.push(plural(otherApproximate, 'other approximate finish', 'other approximate finishes'))
    if (undatedReads > 0) pieces.push(plural(undatedReads, 'undated read'))
    notes.push(
      `${pieces.join(' and ')} in your catalog ${otherApproximate + undatedReads === 1 ? 'stays' : 'stay'} outside dated annual totals.`
    )
  }
  if (totals.pages.missing > 0) {
    notes.push(`Page counts are missing for ${plural(totals.pages.missing, 'included print or ebook read')}.`)
  }
  if (totals.pages.estimated > 0) {
    notes.push(`${totals.pages.estimated} included pages are marked as estimates.`)
  }
  if (totals.audioMinutes.missing > 0) {
    notes.push(`Audio durations at 1× are missing for ${plural(totals.audioMinutes.missing, 'included audiobook read')}.`)
  }
  if (totals.audioMinutes.estimated > 0) {
    notes.push(`${totals.audioMinutes.estimated} included audio minutes at 1× are marked as estimates.`)
  }
  if (totals.unresolved > 0) {
    notes.push(`Format and reading amount are unknown for ${plural(totals.unresolved, 'included read')}.`)
  }
  if (approximateMemoriesForYear > 0) {
    notes.push(
      `${plural(approximateMemoriesForYear, 'journal entry', 'journal entries')} dated Around ${year} (~${year}) ${approximateMemoriesForYear === 1 ? 'stays' : 'stay'} out of confirmed ${year} memories.`
    )
  }
  if (undatedMemoriesCount > 0) {
    notes.push(
      `${plural(undatedMemoriesCount, 'undated journal entry', 'undated journal entries')} on ${year} books without a ${year} read link ${undatedMemoriesCount === 1 ? 'stays' : 'stay'} out of automatic ${year} candidates.`
    )
  }
  if (showingMilestones && undatedMilestoneWorks > 0) {
    notes.push(
      `Milestones reflect dated works through ${year}; ${plural(undatedMilestoneWorks, 'work')} with only approximate or undated finishes ${undatedMilestoneWorks === 1 ? 'is' : 'are'} not placed on a year.`
    )
  }
  if (
    count > 0 &&
    precision.month === 0 &&
    precision.year === 0 &&
    approximateForYear === 0 &&
    otherApproximate === 0 &&
    undatedReads === 0 &&
    totals.pages.missing === 0 &&
    totals.audioMinutes.missing === 0 &&
    totals.unresolved === 0 &&
    approximateMemoriesForYear === 0 &&
    undatedMemoriesCount === 0
  ) {
    notes.push(`All included ${year} reads have exact day dates and complete length records.`)
  }
  return notes
}

export function annualCandidates(library: GuestLibrary, year: string): AnnualCandidates {
  const totals = readingTotals(library.books, year)
  let approximateForYear = 0
  for (const book of library.books) {
    for (const read of historyOf(book).reads) {
      if (approximateYearOf(read.finished) === year) approximateForYear++
    }
  }
  const otherApproximate = Math.max(0, totals.approximate - approximateForYear)
  const undatedReads = totals.undated

  const readsByBook = new Map<string, Completion[]>()
  const yearReadLookup = new Map<string, { number: number; finished: string | null }>()
  for (const row of totals.completions) {
    const list = readsByBook.get(row.book.id) ?? []
    list.push(row)
    readsByBook.set(row.book.id, list)
    yearReadLookup.set(`${row.book.id}:${row.read.id}`, { number: row.number, finished: row.read.finished })
  }

  const books: RetrospectiveBook[] = [...readsByBook.values()].map(reads => {
    const book = reads[0].book
    const credited = book.display?.omnibus?.works.filter(work => work.credited).map(work => work.title)
    const creditedTitles = credited?.length ? credited : [book.title]
    const earliestDate = reads.reduce((min, row) => {
      const date = row.read.finished ?? ''
      return !min || date < min ? date : min
    }, '')
    return {
      book,
      reads,
      creditedTitles,
      overallRating: overallRating(historyOf(book)),
      catalogFavorite: Boolean(book.favorite),
      archived: Boolean(book.display?.archived),
      earliestDate,
    }
  }).sort((a, b) => a.earliestDate.localeCompare(b.earliestDate) || a.book.title.localeCompare(b.book.title))

  const memories: RetrospectiveMemory[] = []
  let approximateMemoriesForYear = 0
  let undatedMemoriesOnYearBooks = 0
  for (const book of [...library.books, ...(library.unfinished ?? [])]) {
    if (!book.journal?.length) continue
    const targets = attachments(book)
    const bookInYear = readsByBook.has(book.id)
    for (const entry of book.journal) {
      if (entry.deletedAt) continue
      const key = `${book.id}:${entry.id}`
      const targetLabel = targets.get(entry.target) ?? 'Whole work'
      const hasPhoto = Boolean(entry.photo)
      if (exactYearOf(entry.eventDate) === year) {
        memories.push({
          key, book, entry, targetLabel, bookInYear, match: 'eventDate', hasPhoto,
        })
      } else if (approximateYearOf(entry.eventDate) === year) {
        approximateMemoriesForYear++
      } else if (entry.eventDate === null) {
        if (entry.target.startsWith('read:')) {
          const readId = entry.target.slice(5)
          const linked = yearReadLookup.get(`${book.id}:${readId}`)
          if (linked) {
            memories.push({
              key, book, entry, targetLabel, bookInYear, match: 'readLink',
              linkedReadLabel: `Read ${linked.number} · ${dateLabel(linked.finished)}`,
              hasPhoto,
            })
            continue
          }
        }
        if (bookInYear) undatedMemoriesOnYearBooks++
      }
    }
  }
  memories.sort((a, b) =>
    (a.entry.eventDate ?? '9999').localeCompare(b.entry.eventDate ?? '9999') ||
    a.entry.createdAt.localeCompare(b.entry.createdAt))

  const { precision, months, yearOnlyCount } = summarizePrecision(totals.completions)

  let confirmedBefore = 0
  let confirmedThrough = 0
  let undatedMilestoneWorks = 0
  for (const book of library.books) {
    const credits = bookCredit(book)
    const firstYear = earliestExactYear(book)
    if (!firstYear) undatedMilestoneWorks += credits
    else {
      if (firstYear < year) confirmedBefore += credits
      if (firstYear <= year) confirmedThrough += credits
    }
  }
  const milestonesReached = emblems.filter(tier => tier.works > confirmedBefore && tier.works <= confirmedThrough)

  const coverageNotes = buildCoverageNotes({
    year,
    totals,
    precision,
    approximateForYear,
    otherApproximate,
    undatedReads,
    approximateMemoriesForYear,
    undatedMemoriesCount: undatedMemoriesOnYearBooks,
    showingMilestones: milestonesReached.length > 0,
    undatedMilestoneWorks,
  })

  return {
    year,
    totals,
    books,
    memories,
    precision,
    months,
    yearOnlyCount,
    approximateForYear,
    otherApproximate,
    undatedReads,
    approximateMemoriesForYear,
    undatedMemoriesOnYearBooks,
    milestonesReached: [...milestonesReached],
    confirmedBefore,
    undatedMilestoneWorks,
    coverageNotes,
  }
}

export function defaultSelection(candidates: AnnualCandidates): RetrospectiveSelection {
  return {
    bookIds: candidates.books.map(item => item.book.id),
    favoriteBookIds: candidates.books.filter(item => item.catalogFavorite).map(item => item.book.id),
    memoryKeys: [],
    photoMemoryKeys: [],
    includeRatings: false,
    includeMilestones: candidates.milestonesReached.length > 0,
  }
}

export function buildRetrospective(
  library: GuestLibrary,
  year: string,
  selection: RetrospectiveSelection,
): RetrospectivePreviewData {
  const candidates = annualCandidates(library, year)
  const selectedBookIds = new Set(selection.bookIds)
  const favoriteIds = new Set(selection.favoriteBookIds)
  const memoryKeys = new Set(selection.memoryKeys)
  const photoKeys = new Set(selection.photoMemoryKeys)

  const selectedBooks = candidates.books.filter(item => selectedBookIds.has(item.book.id))
  const favorites = selectedBooks.filter(item => favoriteIds.has(item.book.id))
  const otherBooks = selectedBooks.filter(item => !favoriteIds.has(item.book.id))

  // Excluding a year book keeps its memories out of the preview.
  const memories = candidates.memories
    .filter(item => memoryKeys.has(item.key) && (!item.bookInYear || selectedBookIds.has(item.book.id)))
    .map(item => {
      const includePhoto = item.hasPhoto && photoKeys.has(item.key)
      return {
        ...item,
        entry: includePhoto ? item.entry : { ...item.entry, photo: undefined },
        includePhoto,
      }
    })

  const totals = readingTotals(selectedBooks.map(item => item.book), year)
  const { precision, months, yearOnlyCount } = summarizePrecision(totals.completions)

  let confirmedInYear = 0
  for (const item of selectedBooks) {
    if (earliestExactYear(item.book) === year) confirmedInYear += bookCredit(item.book)
  }
  const confirmedThroughSelected = candidates.confirmedBefore + confirmedInYear
  const milestones = selection.includeMilestones
    ? emblems.filter(tier => tier.works > candidates.confirmedBefore && tier.works <= confirmedThroughSelected)
    : []

  // Count undated memories only on *selected* books so excluded books leak zero details.
  let undatedMemoriesOnSelectedBooks = 0
  for (const item of selectedBooks) {
    const selectedReadIds = new Set(item.reads.map(row => row.read.id))
    for (const entry of item.book.journal ?? []) {
      if (entry.deletedAt || entry.eventDate !== null) continue
      const readId = entry.target.startsWith('read:') ? entry.target.slice(5) : undefined
      if (readId && selectedReadIds.has(readId)) continue
      undatedMemoriesOnSelectedBooks++
    }
  }

  const coverageNotes = buildCoverageNotes({
    year,
    totals,
    precision,
    approximateForYear: candidates.approximateForYear,
    otherApproximate: candidates.otherApproximate,
    undatedReads: candidates.undatedReads,
    approximateMemoriesForYear: candidates.approximateMemoriesForYear,
    undatedMemoriesCount: undatedMemoriesOnSelectedBooks,
    showingMilestones: milestones.length > 0,
    undatedMilestoneWorks: candidates.undatedMilestoneWorks,
  })

  return {
    year,
    published: false,
    totals,
    favorites,
    otherBooks,
    memories,
    precision,
    months,
    yearOnlyCount,
    approximateForYear: candidates.approximateForYear,
    otherApproximate: candidates.otherApproximate,
    undatedReads: candidates.undatedReads,
    milestones: [...milestones],
    includeRatings: selection.includeRatings,
    coverageNotes,
  }
}

export function formatContribution(portion: Portion, unit: 'pages' | 'min at 1×') {
  if (portion === 'missing') return unit === 'pages' ? 'Pages missing' : 'Audio length missing'
  if (!portion) return undefined
  return `${portion.amount} ${unit}${portion.estimated ? ' (estimated)' : ''}`
}

export function milestoneTierName(works: Threshold) {
  return emblems.find(tier => tier.works === works)?.name ?? `${works} works`
}
