import type { CompletedBook } from './catalog'
import { collectionKey } from './collections'
import { shelfDividers, shelfUnits, type Dimensions, type Placement, type ReservedGap } from './nook'
import { historyOf, overallRating } from './reading'
import { defaultBookcaseConfig, DIVIDER_THICKNESS, type BookcaseConfig } from './scene/layout'

export const defaultBookDimensions: Dimensions = { thickness: 30, height: 220, depth: 150 }

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

export type OrganizationOrder = 'genre' | 'author' | 'series' | 'title' | 'rating' | 'completed'

export type DensityPresetId = 'exhibition' | 'spacious' | 'balanced' | 'dense' | 'maximum'

export type DensityPreset = {
  id: DensityPresetId
  label: string
  rangeLabel: string
  minRatio: number
  maxRatio: number
  description: string
}

export const organizationOrders: readonly {
  id: OrganizationOrder
  label: string
  summary: string
}[] = [
  { id: 'genre', label: 'Genre, author & series', summary: 'Genres A–Z, then author and series; skips missing genres.' },
  { id: 'author', label: 'Author', summary: 'Authors A–Z, keeping each author’s series together.' },
  { id: 'series', label: 'Series', summary: 'Series grouped in volume order, followed by standalone books.' },
  { id: 'title', label: 'Title', summary: 'Book titles A–Z across unlocked shelves.' },
  { id: 'rating', label: 'Rating', summary: 'Highest-rated books first, with unrated titles kept after.' },
  { id: 'completed', label: 'Completion date', summary: 'Most recently finished books first, undated titles kept after.' },
]

export const densityPresets: readonly DensityPreset[] = [
  {
    id: 'exhibition',
    label: 'Exhibition',
    rangeLabel: '40–55%',
    minRatio: 0.40,
    maxRatio: 0.55,
    description: 'Airy museum spacing with wide breathing room.',
  },
  {
    id: 'spacious',
    label: 'Spacious',
    rangeLabel: '55–70%',
    minRatio: 0.55,
    maxRatio: 0.70,
    description: 'Relaxed shelves with open space for additions.',
  },
  {
    id: 'balanced',
    label: 'Balanced',
    rangeLabel: '70–85%',
    minRatio: 0.70,
    maxRatio: 0.85,
    description: 'Default everyday fit with comfortable shelf clearance.',
  },
  {
    id: 'dense',
    label: 'Dense',
    rangeLabel: '85–95%',
    minRatio: 0.85,
    maxRatio: 0.95,
    description: 'Tightly packed rows leaving only narrow gaps.',
  },
  {
    id: 'maximum',
    label: 'Maximum',
    rangeLabel: 'Physical fit',
    minRatio: 0.95,
    maxRatio: 1.0,
    description: 'Fills every available millimetre on unlocked shelves.',
  },
]

export type OrganizationOptions = {
  order?: OrganizationOrder
  density?: DensityPresetId
  includeUnshelved?: boolean
  /** Bookcase to arrange; the first one standing when omitted. */
  caseId?: string
}

export const defaultOrganizationOptions: Required<Omit<OrganizationOptions, 'caseId'>> = {
  order: 'genre',
  density: 'balanced',
  includeUnshelved: true,
}

export function densityPreset(id: DensityPresetId = defaultOrganizationOptions.density): DensityPreset {
  return densityPresets.find(preset => preset.id === id) ?? densityPresets[2]
}

export function orderLabel(order: OrganizationOrder): string {
  return organizationOrders.find(entry => entry.id === order)?.label ?? 'Genre, author & series'
}

export function isOrganizationOrder(value: unknown): value is OrganizationOrder {
  return organizationOrders.some(entry => entry.id === value)
}

export function isDensityPresetId(value: unknown): value is DensityPresetId {
  return densityPresets.some(preset => preset.id === value)
}

function explicitVolumeNumber(title: string): number | null {
  const match = title.match(/(?:#|\b(?:book|vol(?:ume)?|part|no)\.?\s*)(\d+(?:\.\d+)?)\b/i)
  return match ? Number(match[1]) : null
}

function latestCompletionKey(book: CompletedBook): string {
  const { reads } = historyOf(book)
  let latest = ''
  for (const read of reads) {
    const clean = read.finished?.replace(/^~/, '') ?? ''
    if (clean > latest) latest = clean
  }
  return latest
}

export type SortCandidate = {
  book: CompletedBook
  copyId: string
  dimensions: Dimensions
  current?: Placement
  orderIndex: number
  genreKey: string
  authorKey: string
  seriesKey: string
  titleKey: string
  volumeNumber: number | null
  rating: number | null
  completedKey: string
}

export function createSortCandidate(
  book: CompletedBook,
  copyId: string,
  dimensions: Dimensions,
  orderIndex: number,
  current?: Placement,
): SortCandidate {
  return {
    book,
    copyId,
    dimensions: { ...dimensions },
    current,
    orderIndex,
    genreKey: book.genre ? collectionKey(book.genre) : '',
    authorKey: collectionKey(book.author),
    seriesKey: book.series ? collectionKey(book.series) : '',
    titleKey: collectionKey(book.title),
    volumeNumber: explicitVolumeNumber(book.title),
    rating: overallRating(historyOf(book)),
    completedKey: latestCompletionKey(book),
  }
}

function compareTextKeys(a: string, b: string) {
  return collator.compare(a, b)
}

function compareWithinSeries(a: SortCandidate, b: SortCandidate) {
  if (a.volumeNumber !== null && b.volumeNumber !== null && a.volumeNumber !== b.volumeNumber) {
    return a.volumeNumber - b.volumeNumber
  }
  if ((a.volumeNumber !== null) !== (b.volumeNumber !== null)) {
    return a.volumeNumber !== null ? -1 : 1
  }
  const byTitle = compareTextKeys(a.titleKey, b.titleKey)
  return byTitle || a.orderIndex - b.orderIndex
}

export function compareSortCandidates(order: OrganizationOrder) {
  return (a: SortCandidate, b: SortCandidate): number => {
    switch (order) {
      case 'genre': {
        if (Boolean(a.genreKey) !== Boolean(b.genreKey)) return a.genreKey ? -1 : 1
        const byGenre = compareTextKeys(a.genreKey, b.genreKey)
        if (byGenre) return byGenre
        const byAuthor = compareTextKeys(a.authorKey, b.authorKey)
        if (byAuthor) return byAuthor
        if (Boolean(a.seriesKey) !== Boolean(b.seriesKey)) return a.seriesKey ? -1 : 1
        const bySeries = compareTextKeys(a.seriesKey, b.seriesKey)
        if (bySeries) return bySeries
        return a.seriesKey ? compareWithinSeries(a, b) : compareTextKeys(a.titleKey, b.titleKey) || a.orderIndex - b.orderIndex
      }
      case 'author': {
        const byAuthor = compareTextKeys(a.authorKey, b.authorKey)
        if (byAuthor) return byAuthor
        if (Boolean(a.seriesKey) !== Boolean(b.seriesKey)) return a.seriesKey ? -1 : 1
        const bySeries = compareTextKeys(a.seriesKey, b.seriesKey)
        if (bySeries) return bySeries
        return a.seriesKey ? compareWithinSeries(a, b) : compareTextKeys(a.titleKey, b.titleKey) || a.orderIndex - b.orderIndex
      }
      case 'series': {
        if (Boolean(a.seriesKey) !== Boolean(b.seriesKey)) return a.seriesKey ? -1 : 1
        if (a.seriesKey) {
          const bySeries = compareTextKeys(a.seriesKey, b.seriesKey)
          if (bySeries) return bySeries
          return compareWithinSeries(a, b)
        }
        const byAuthor = compareTextKeys(a.authorKey, b.authorKey)
        if (byAuthor) return byAuthor
        return compareTextKeys(a.titleKey, b.titleKey) || a.orderIndex - b.orderIndex
      }
      case 'title': {
        const byTitle = compareTextKeys(a.titleKey, b.titleKey)
        if (byTitle) return byTitle
        return compareTextKeys(a.authorKey, b.authorKey) || a.orderIndex - b.orderIndex
      }
      case 'rating': {
        if ((a.rating !== null) !== (b.rating !== null)) return a.rating !== null ? -1 : 1
        if (a.rating !== null && b.rating !== null && a.rating !== b.rating) return b.rating - a.rating
        const byAuthor = compareTextKeys(a.authorKey, b.authorKey)
        if (byAuthor) return byAuthor
        return compareTextKeys(a.titleKey, b.titleKey) || a.orderIndex - b.orderIndex
      }
      case 'completed': {
        if (Boolean(a.completedKey) !== Boolean(b.completedKey)) return a.completedKey ? -1 : 1
        if (a.completedKey && b.completedKey && a.completedKey !== b.completedKey) {
          return b.completedKey.localeCompare(a.completedKey)
        }
        const byAuthor = compareTextKeys(a.authorKey, b.authorKey)
        if (byAuthor) return byAuthor
        return compareTextKeys(a.titleKey, b.titleKey) || a.orderIndex - b.orderIndex
      }
    }
  }
}

export type SegmentCursor = { start: number; end: number; cursor: number }

export function buildOpenSegments(
  fixedRow: Placement[], gaps: ReservedGap[], config: BookcaseConfig = defaultBookcaseConfig, shelf = 1,
): SegmentCursor[] {
  const fixedUnits = shelfUnits(fixedRow)
  const barriers = [
    ...fixedUnits.map(unit => ({ start: unit.offset, end: unit.offset + unit.width })),
    ...gaps.map(gap => ({ start: gap.offset, end: gap.offset + gap.width })),
    ...shelfDividers(config, shelf).map(d => ({ start: d.offset, end: d.offset + DIVIDER_THICKNESS })),
  ].sort((a, b) => a.start - b.start)
  const segments: SegmentCursor[] = []
  let cursor = 0
  for (const barrier of barriers) {
    if (barrier.start > cursor) {
      segments.push({ start: cursor, end: barrier.start, cursor })
    }
    cursor = Math.max(cursor, barrier.end)
  }
  if (cursor < config.width) {
    segments.push({ start: cursor, end: config.width, cursor })
  }
  return segments
}
