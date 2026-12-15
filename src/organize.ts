import type { CompletedBook, GuestLibrary } from './catalog'
import { collectionKey } from './collections'
import { intendedVolumes } from './display'
import {
  emptyProtection, isShelved, isShelfLocked, normalizeGroups,
  normalizeProtection, occupiedHeight, occupiedWidth, PlacementConflict,
  shelfGaps, shelfRow, shelves, shelfUnits, shelfWidth,
  validateArrangement,
  type Dimensions, type DisplayPlacement, type Placement, type ReservedGap, type ShelfGroup, type ShelfProtection,
} from './nook'
import { historyOf, overallRating, ReadingError } from './reading'

const defaultDimensions: Dimensions = { thickness: 30, height: 220, depth: 150 }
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
}

export const defaultOrganizationOptions: Required<OrganizationOptions> = {
  order: 'genre',
  density: 'balanced',
  includeUnshelved: true,
}

export type LayoutSnapshot = {
  id: string
  name: string
  createdAt: string
  placements: DisplayPlacement[]
  protection?: ShelfProtection
  groups?: ShelfGroup[]
}

export const maxLayoutSnapshots = 10

export type PlannedMove = {
  bookId: string
  copyId: string
  title: string
  author: string
  from: 'unshelved' | { shelf: number; offset: number; orientation: Placement['orientation']; elevation?: number }
  to: 'overflow' | { shelf: number; offset: number; orientation: 'upright' }
}

export type SeriesPlanSummary = {
  name: string
  bookIds: string[]
  shelves: number[]
  overflowIds: string[]
  keptIntactOnNextShelf: boolean
  status: 'intact' | 'kept-together' | 'split' | 'partial-overflow'
}

export type MovedGroupSummary = {
  id: string
  name?: string
  bookIds: string[]
  shelves: number[]
  overflowIds: string[]
  status: 'intact' | 'split' | 'partial-overflow'
}

export type OverflowItem = {
  bookId: string
  title: string
  author: string
  series?: string
  genre?: string
  fromShelf?: number
  reason: string
}

export type ProtectedItemSummary = {
  kind: 'locked-shelf' | 'locked-book' | 'locked-stack-base' | 'reserved-gap' | 'desk'
  shelf?: number
  label: string
  widthMm: number
}

export type ShelfCapacitySummary = {
  shelf: number
  locked: boolean
  totalMm: number
  reservedMm: number
  usableMm: number
  targetBudgetMm: number
  usedMm: number
  lockedBookMm: number
  remainingPhysicalMm: number
  remainingTargetMm: number
  occupancyRatio: number
  bookCount: number
}

export type OrganizationPreview = {
  order: OrganizationOrder
  density: DensityPreset
  includeUnshelved: boolean
  placements: DisplayPlacement[]
  groups?: ShelfGroup[]
  unchanged: boolean
  moves: PlannedMove[]
  counts: {
    intended: number
    organizable: number
    placed: number
    moved: number
    newlyShelved: number
    overflow: number
    protectedBooks: number
    lockedShelves: number
    reservedGaps: number
    skippedUnknownGenre: number
    skippedUnknownSeries: number
  }
  movedGroups: MovedGroupSummary[]
  splitGroups: ShelfGroup[]
  groupedSeries: SeriesPlanSummary[]
  overflow: OverflowItem[]
  protectedSpace: ProtectedItemSummary[]
  shelves: ShelfCapacitySummary[]
  capacity: {
    usableMm: number
    targetBudgetMm: number
    usedMm: number
    remainingPhysicalMm: number
    remainingTargetMm: number
    occupancyRatio: number
  }
}

export type OrganizationComparison = {
  orders: {
    order: OrganizationOrder
    label: string
    placed: number
    moved: number
    overflow: number
    intactSeries: number
    splitSeries: number
    occupancyRatio: number
  }[]
  densities: {
    density: DensityPreset
    placed: number
    moved: number
    overflow: number
    remainingTargetMm: number
    remainingPhysicalMm: number
    occupancyRatio: number
  }[]
}

export function densityPreset(id: DensityPresetId = defaultOrganizationOptions.density): DensityPreset {
  return densityPresets.find(preset => preset.id === id) ?? densityPresets[2]
}

export function orderLabel(order: OrganizationOrder): string {
  return organizationOrders.find(entry => entry.id === order)?.label ?? 'Genre, author & series'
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

type Candidate = {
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

function compareTextKeys(a: string, b: string) {
  return collator.compare(a, b)
}

function compareWithinSeries(a: Candidate, b: Candidate) {
  if (a.volumeNumber !== null && b.volumeNumber !== null && a.volumeNumber !== b.volumeNumber) {
    return a.volumeNumber - b.volumeNumber
  }
  if ((a.volumeNumber !== null) !== (b.volumeNumber !== null)) {
    return a.volumeNumber !== null ? -1 : 1
  }
  const byTitle = compareTextKeys(a.titleKey, b.titleKey)
  return byTitle || a.orderIndex - b.orderIndex
}

function compareCandidates(order: OrganizationOrder) {
  return (a: Candidate, b: Candidate): number => {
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

type SegmentCursor = { start: number; end: number; cursor: number }

type ShelfSlotState = {
  shelf: number
  locked: boolean
  reservedMm: number
  usableMm: number
  targetBudgetMm: number
  lockedBookMm: number
  remainingBudgetMm: number
  segments: SegmentCursor[]
  placed: Placement[]
}

function buildOpenSegments(fixedRow: Placement[], gaps: ReservedGap[]): SegmentCursor[] {
  const fixedUnits = shelfUnits(fixedRow)
  const barriers = [
    ...fixedUnits.map(unit => ({ start: unit.offset, end: unit.offset + unit.width })),
    ...gaps.map(gap => ({ start: gap.offset, end: gap.offset + gap.width })),
  ].sort((a, b) => a.start - b.start)
  const segments: SegmentCursor[] = []
  let cursor = 0
  for (const barrier of barriers) {
    if (barrier.start > cursor) {
      segments.push({ start: cursor, end: barrier.start, cursor })
    }
    cursor = Math.max(cursor, barrier.end)
  }
  if (cursor < shelfWidth) {
    segments.push({ start: cursor, end: shelfWidth, cursor })
  }
  return segments
}

type OrganizationBlock =
  | { kind: 'single'; items: Candidate[] }
  | { kind: 'series'; name: string; items: Candidate[] }
  | { kind: 'saved-group'; group: ShelfGroup; items: Candidate[] }

function buildBlocks(
  sorted: Candidate[],
  groups: ShelfGroup[] | undefined,
  order: OrganizationOrder,
): OrganizationBlock[] {
  const rankByBookId = new Map(sorted.map((candidate, index) => [candidate.book.id, index]))
  const candidateByCopyId = new Map(sorted.map(candidate => [candidate.copyId, candidate]))
  const claimedBookIds = new Set<string>()
  const groupLeads = new Map<string, { group: ShelfGroup; items: Candidate[]; leadRank: number }>()

  for (const group of groups ?? []) {
    const members = group.copyIds.map(copyId => candidateByCopyId.get(copyId))
    if (members.length < 2 || members.some(member => !member)) continue
    const items = members as Candidate[]
    const leadRank = Math.min(...items.map(item => rankByBookId.get(item.book.id)!))
    const leadId = items.find(item => rankByBookId.get(item.book.id) === leadRank)!.book.id
    groupLeads.set(leadId, { group, items, leadRank })
    for (const item of items) claimedBookIds.add(item.book.id)
  }

  const blocks: OrganizationBlock[] = []
  const shouldClusterSeries = order === 'genre' || order === 'author' || order === 'series'
  let index = 0
  while (index < sorted.length) {
    const current = sorted[index]
    const saved = groupLeads.get(current.book.id)
    if (saved) {
      blocks.push({ kind: 'saved-group', group: saved.group, items: saved.items })
      index++
      continue
    }
    if (claimedBookIds.has(current.book.id)) {
      index++
      continue
    }
    if (shouldClusterSeries && current.seriesKey) {
      const seriesItems: Candidate[] = [current]
      let cursor = index + 1
      while (cursor < sorted.length) {
        const next = sorted[cursor]
        if (claimedBookIds.has(next.book.id)) break
        if (next.seriesKey !== current.seriesKey) break
        if (order === 'genre' && next.genreKey !== current.genreKey) break
        if (order === 'author' && next.authorKey !== current.authorKey) break
        seriesItems.push(next)
        cursor++
      }
      if (seriesItems.length >= 2) {
        blocks.push({
          kind: 'series',
          name: current.book.series!.trim(),
          items: seriesItems,
        })
        index = cursor
        continue
      }
    }
    blocks.push({ kind: 'single', items: [current] })
    index++
  }
  return blocks
}

function canFitBlockContiguous(state: ShelfSlotState, items: Candidate[]) {
  if (state.locked) return undefined
  const width = items.reduce((sum, item) => sum + item.dimensions.thickness, 0)
  if (width > state.remainingBudgetMm) return undefined
  return state.segments.find(segment => segment.end - segment.cursor >= width)
}

function placeInSegment(state: ShelfSlotState, segment: SegmentCursor, item: Candidate): Placement {
  const width = item.dimensions.thickness
  const placement: Placement = {
    bookId: item.book.id,
    copyId: item.copyId,
    dimensions: { ...item.dimensions },
    orientation: 'upright',
    shelf: state.shelf,
    offset: segment.cursor,
  }
  segment.cursor += width
  state.remainingBudgetMm = Math.max(0, state.remainingBudgetMm - width)
  state.placed.push(placement)
  return placement
}

function samePlacementExact(a: DisplayPlacement, b: DisplayPlacement): boolean {
  return a.copyId === b.copyId && a.bookId === b.bookId &&
    a.dimensions.thickness === b.dimensions.thickness &&
    a.dimensions.height === b.dimensions.height &&
    a.dimensions.depth === b.dimensions.depth &&
    (isShelved(a)
      ? isShelved(b) && a.shelf === b.shelf && a.offset === b.offset &&
        Boolean(a.locked) === Boolean(b.locked) &&
        a.orientation === b.orientation && (a.elevation ?? 0) === (b.elevation ?? 0)
      : !isShelved(b))
}

export function previewOrganization(
  library: GuestLibrary,
  options: OrganizationOptions = {},
): OrganizationPreview {
  const order = options.order ?? defaultOrganizationOptions.order
  const density = densityPreset(options.density ?? defaultOrganizationOptions.density)
  const includeUnshelved = options.includeUnshelved ?? defaultOrganizationOptions.includeUnshelved
  const protection = normalizeProtection(library.protection) ?? emptyProtection
  const volumes = intendedVolumes(library.books)
  const volumeByBookId = new Map(volumes.map((volume, index) => [volume.book.id, { volume, index }]))
  const placementByBookId = new Map(library.placements.map(copy => [copy.bookId, copy]))
  const normalizedGroups = normalizeGroups(library.groups, library.placements)

  // Identify locked shelved placements, placements on locked shelves, and stacked
  // volumes resting underneath a locked book so protected stacks remain valid.
  const fixedBookIds = new Set<string>()
  const protectedSpace: ProtectedItemSummary[] = []
  const deskPlacements = library.placements.filter(copy => !isShelved(copy))

  for (const deskCopy of deskPlacements) {
    fixedBookIds.add(deskCopy.bookId)
    const vol = volumeByBookId.get(deskCopy.bookId)?.volume
    protectedSpace.push({
      kind: 'desk',
      label: `Reading desk · ${vol?.book.title ?? 'Book'}`,
      widthMm: deskCopy.dimensions.thickness,
    })
  }

  for (const [shelfRowTemplate] of shelves) {
    const shelfNum = shelfRowTemplate.shelf
    const row = shelfRow(library.placements, shelfNum)
    const lockedShelf = isShelfLocked(protection, shelfNum)
    if (lockedShelf) {
      protectedSpace.push({
        kind: 'locked-shelf',
        shelf: shelfNum,
        label: `Shelf ${shelfNum} locked (${row.length} ${row.length === 1 ? 'book' : 'books'})`,
        widthMm: shelfWidth,
      })
      for (const copy of row) fixedBookIds.add(copy.bookId)
    } else {
      const maxLockedElevationByStack = new Map<string, number>()
      for (const copy of row) {
        if (copy.locked) {
          fixedBookIds.add(copy.bookId)
          const vol = volumeByBookId.get(copy.bookId)?.volume
          protectedSpace.push({
            kind: 'locked-book',
            shelf: shelfNum,
            label: `Shelf ${shelfNum} · ${vol?.book.title ?? 'Book'} locked`,
            widthMm: occupiedWidth(copy),
          })
          if (copy.orientation === 'stacked') {
            const key = `${copy.shelf}:${copy.offset}`
            const currentMax = maxLockedElevationByStack.get(key) ?? -1
            maxLockedElevationByStack.set(key, Math.max(currentMax, copy.elevation ?? 0))
          }
        }
      }
      for (const copy of row) {
        if (!copy.locked && copy.orientation === 'stacked') {
          const maxLockedElevation = maxLockedElevationByStack.get(`${copy.shelf}:${copy.offset}`)
          if (maxLockedElevation !== undefined && (copy.elevation ?? 0) < maxLockedElevation) {
            fixedBookIds.add(copy.bookId)
            const vol = volumeByBookId.get(copy.bookId)?.volume
            protectedSpace.push({
              kind: 'locked-stack-base',
              shelf: shelfNum,
              label: `Shelf ${shelfNum} · ${vol?.book.title ?? 'Book'} supports locked stack`,
              widthMm: occupiedWidth(copy),
            })
          }
        }
      }
    }

    for (const gap of shelfGaps(protection, shelfNum)) {
      protectedSpace.push({
        kind: 'reserved-gap',
        shelf: shelfNum,
        label: gap.label
          ? `Shelf ${shelfNum} · Reserved gap (${gap.width} mm, “${gap.label}”)`
          : `Shelf ${shelfNum} · Reserved gap (${gap.width} mm)`,
        widthMm: gap.width,
      })
    }
  }

  const candidates: Candidate[] = []
  for (const [index, volume] of volumes.entries()) {
    const existing = placementByBookId.get(volume.book.id)
    if (existing && fixedBookIds.has(existing.bookId)) continue
    if (!existing && !includeUnshelved) continue
    const shelvedExisting = existing && isShelved(existing) ? existing : undefined
    candidates.push({
      book: volume.book,
      copyId: existing?.copyId ?? volume.copyId ?? `org-${volume.book.id}`,
      dimensions: existing ? { ...existing.dimensions } : { ...defaultDimensions },
      current: shelvedExisting,
      orderIndex: index,
      genreKey: volume.book.genre ? collectionKey(volume.book.genre) : '',
      authorKey: collectionKey(volume.book.author),
      seriesKey: volume.book.series ? collectionKey(volume.book.series) : '',
      titleKey: collectionKey(volume.book.title),
      volumeNumber: explicitVolumeNumber(volume.book.title),
      rating: overallRating(historyOf(volume.book)),
      completedKey: latestCompletionKey(volume.book),
    })
  }

  const sorted = [...candidates].sort(compareCandidates(order))
  const blocks = buildBlocks(sorted, normalizedGroups, order)

  const shelfStates: ShelfSlotState[] = shelves.map(([first]) => {
    const shelfNum = first.shelf
    const locked = isShelfLocked(protection, shelfNum)
    const fixedRow = shelfRow(library.placements, shelfNum).filter(copy => fixedBookIds.has(copy.bookId))
    const gaps = shelfGaps(protection, shelfNum)
    const reservedMm = gaps.reduce((sum, gap) => sum + gap.width, 0)
    const usableMm = Math.max(0, shelfWidth - reservedMm)
    const lockedBookMm = shelfUnits(fixedRow).reduce((sum, unit) => sum + unit.width, 0)
    const targetBudgetMm = locked ? lockedBookMm : Math.floor(usableMm * density.maxRatio)
    const remainingBudgetMm = locked ? 0 : Math.max(0, targetBudgetMm - lockedBookMm)
    return {
      shelf: shelfNum,
      locked,
      reservedMm,
      usableMm,
      targetBudgetMm,
      lockedBookMm,
      remainingBudgetMm,
      segments: locked ? [] : buildOpenSegments(fixedRow, gaps),
      placed: fixedRow.map(copy => ({ ...copy })),
    }
  })

  let currentShelfIndex = 0
  const placedByBookId = new Map<string, Placement>()
  const overflowItems: OverflowItem[] = []
  const groupedSeries: SeriesPlanSummary[] = []
  const movedGroups: MovedGroupSummary[] = []

  function placeSequentially(items: Candidate[], reasonWhenFull: string) {
    const placedShelves = new Set<number>()
    const overflowIds: string[] = []
    for (const item of items) {
      let placed = false
      for (let idx = currentShelfIndex; idx < shelfStates.length; idx++) {
        const state = shelfStates[idx]
        if (state.locked || state.remainingBudgetMm < item.dimensions.thickness) continue
        const seg = state.segments.find(segment => segment.end - segment.cursor >= item.dimensions.thickness)
        if (seg) {
          currentShelfIndex = idx
          const nextCopy = placeInSegment(state, seg, item)
          placedByBookId.set(item.book.id, nextCopy)
          placedShelves.add(state.shelf)
          placed = true
          break
        }
      }
      if (!placed) {
        overflowIds.push(item.book.id)
        overflowItems.push({
          bookId: item.book.id,
          title: item.book.title,
          author: item.book.author,
          series: item.book.series,
          genre: item.book.genre,
          fromShelf: item.current?.shelf,
          reason: reasonWhenFull,
        })
      }
    }
    return {
      shelves: [...placedShelves].sort((a, b) => a - b),
      overflowIds,
    }
  }

  for (const block of blocks) {
    if (block.kind === 'single') {
      placeSequentially(
        block.items,
        `Exceeds ${density.label} (${density.rangeLabel}) shelf budget on unlocked shelves.`,
      )
      continue
    }

    // Prefer keeping an entire series or saved group intact on the next unlocked
    // shelf over splitting it partially across the remaining space here.
    let intactShelfIndex = -1
    let intactSegment: SegmentCursor | undefined
    for (let idx = currentShelfIndex; idx < shelfStates.length; idx++) {
      const segment = canFitBlockContiguous(shelfStates[idx], block.items)
      if (segment) {
        intactShelfIndex = idx
        intactSegment = segment
        break
      }
    }

    if (intactShelfIndex >= 0 && intactSegment) {
      const keptIntactOnNextShelf = intactShelfIndex > currentShelfIndex
      currentShelfIndex = intactShelfIndex
      const targetState = shelfStates[intactShelfIndex]
      for (const item of block.items) {
        const nextCopy = placeInSegment(targetState, intactSegment, item)
        placedByBookId.set(item.book.id, nextCopy)
      }
      const bookIds = block.items.map(item => item.book.id)
      if (block.kind === 'series') {
        groupedSeries.push({
          name: block.name,
          bookIds,
          shelves: [targetState.shelf],
          overflowIds: [],
          keptIntactOnNextShelf,
          status: keptIntactOnNextShelf ? 'kept-together' : 'intact',
        })
      } else {
        movedGroups.push({
          id: block.group.id,
          name: block.group.name,
          bookIds,
          shelves: [targetState.shelf],
          overflowIds: [],
          status: 'intact',
        })
      }
    } else {
      const result = placeSequentially(
        block.items,
        `Exceeds ${density.label} (${density.rangeLabel}) shelf budget on unlocked shelves.`,
      )
      const bookIds = block.items.map(item => item.book.id)
      if (block.kind === 'series') {
        groupedSeries.push({
          name: block.name,
          bookIds,
          shelves: result.shelves,
          overflowIds: result.overflowIds,
          keptIntactOnNextShelf: false,
          status: result.overflowIds.length ? 'partial-overflow' : result.shelves.length > 1 ? 'split' : 'intact',
        })
      } else {
        movedGroups.push({
          id: block.group.id,
          name: block.group.name,
          bookIds,
          shelves: result.shelves,
          overflowIds: result.overflowIds,
          status: result.overflowIds.length ? 'partial-overflow' : result.shelves.length > 1 ? 'split' : 'intact',
        })
      }
    }
  }

  const nextShelved = shelfStates.flatMap(state => shelfRow(state.placed, state.shelf))
  const nextPlacements: DisplayPlacement[] = [...nextShelved, ...deskPlacements]
  const nextGroups = normalizeGroups(normalizedGroups, nextPlacements)

  const moves: PlannedMove[] = []
  for (const candidate of candidates) {
    const placed = placedByBookId.get(candidate.book.id)
    if (!placed) {
      if (candidate.current) {
        moves.push({
          bookId: candidate.book.id,
          copyId: candidate.copyId,
          title: candidate.book.title,
          author: candidate.book.author,
          from: {
            shelf: candidate.current.shelf,
            offset: candidate.current.offset,
            orientation: candidate.current.orientation,
            ...(candidate.current.elevation !== undefined ? { elevation: candidate.current.elevation } : {}),
          },
          to: 'overflow',
        })
      }
      continue
    }
    if (!candidate.current || !samePlacementExact(candidate.current, placed)) {
      moves.push({
        bookId: candidate.book.id,
        copyId: placed.copyId,
        title: candidate.book.title,
        author: candidate.book.author,
        from: candidate.current
          ? {
            shelf: candidate.current.shelf,
            offset: candidate.current.offset,
            orientation: candidate.current.orientation,
            ...(candidate.current.elevation !== undefined ? { elevation: candidate.current.elevation } : {}),
          }
          : 'unshelved',
        to: {
          shelf: placed.shelf,
          offset: placed.offset,
          orientation: 'upright',
        },
      })
    }
  }

  const shelfSummaries: ShelfCapacitySummary[] = shelfStates.map(state => {
    const row = shelfRow(nextShelved, state.shelf)
    const usedMm = shelfUnits(row).reduce((sum, unit) => sum + unit.width, 0)
    const remainingPhysicalMm = state.locked ? 0 : Math.max(0, state.usableMm - usedMm)
    const remainingTargetMm = state.locked ? 0 : Math.max(0, state.targetBudgetMm - usedMm)
    return {
      shelf: state.shelf,
      locked: state.locked,
      totalMm: shelfWidth,
      reservedMm: state.reservedMm,
      usableMm: state.usableMm,
      targetBudgetMm: state.targetBudgetMm,
      usedMm,
      lockedBookMm: state.lockedBookMm,
      remainingPhysicalMm,
      remainingTargetMm,
      occupancyRatio: state.usableMm > 0 ? usedMm / state.usableMm : 0,
      bookCount: row.length,
    }
  })

  const totalUsable = shelfSummaries.reduce((sum, s) => sum + s.usableMm, 0)
  const totalTargetBudget = shelfSummaries.reduce((sum, s) => sum + s.targetBudgetMm, 0)
  const totalUsed = shelfSummaries.reduce((sum, s) => sum + s.usedMm, 0)
  const totalRemainingPhysical = shelfSummaries.reduce((sum, s) => sum + s.remainingPhysicalMm, 0)
  const totalRemainingTarget = shelfSummaries.reduce((sum, s) => sum + s.remainingTargetMm, 0)

  const beforeShelved = library.placements.filter(isShelved)
  const beforeByCopy = new Map(library.placements.map(p => [p.copyId, p]))
  const afterByCopy = new Map(nextPlacements.map(p => [p.copyId, p]))
  const splitGroups = (normalizedGroups ?? []).filter(group => {
    const afterMembers = group.copyIds
      .map(id => afterByCopy.get(id))
      .filter((p): p is DisplayPlacement => !!p)
    if (afterMembers.length < group.copyIds.length) return true
    const afterSurfaces = new Set(afterMembers.map(p => (isShelved(p) ? p.shelf : 'desk')))
    if (afterSurfaces.size <= 1) return false
    return group.copyIds.some(id => {
      const prev = beforeByCopy.get(id)
      const next = afterByCopy.get(id)
      const prevSurface = prev && isShelved(prev) ? prev.shelf : 'desk'
      const nextSurface = next && isShelved(next) ? next.shelf : 'desk'
      return prevSurface !== nextSurface
    })
  })

  const unchanged =
    nextShelved.length === beforeShelved.length &&
    nextShelved.every(nextCopy => beforeShelved.some(prevCopy => samePlacementExact(prevCopy, nextCopy))) &&
    moves.length === 0

  return {
    order,
    density,
    includeUnshelved,
    placements: nextPlacements,
    ...(nextGroups ? { groups: nextGroups } : {}),
    unchanged,
    moves,
    counts: {
      intended: volumes.length,
      organizable: candidates.length,
      placed: nextPlacements.length,
      moved: moves.filter(m => m.from !== 'unshelved' && m.to !== 'overflow').length,
      newlyShelved: moves.filter(m => m.from === 'unshelved').length,
      overflow: overflowItems.length,
      protectedBooks: fixedBookIds.size,
      lockedShelves: protection.lockedShelves.length,
      reservedGaps: protection.reservedGaps.length,
      skippedUnknownGenre: candidates.filter(c => !c.genreKey).length,
      skippedUnknownSeries: candidates.filter(c => !c.seriesKey).length,
    },
    movedGroups,
    splitGroups,
    groupedSeries,
    overflow: overflowItems,
    protectedSpace,
    shelves: shelfSummaries,
    capacity: {
      usableMm: totalUsable,
      targetBudgetMm: totalTargetBudget,
      usedMm: totalUsed,
      remainingPhysicalMm: totalRemainingPhysical,
      remainingTargetMm: totalRemainingTarget,
      occupancyRatio: totalUsable > 0 ? totalUsed / totalUsable : 0,
    },
  }
}

export function compareOrganizationPresets(
  library: GuestLibrary,
  options: OrganizationOptions = {},
): OrganizationComparison {
  const activeOrder = options.order ?? defaultOrganizationOptions.order
  const activeDensity = options.density ?? defaultOrganizationOptions.density
  const includeUnshelved = options.includeUnshelved ?? defaultOrganizationOptions.includeUnshelved

  const orders = organizationOrders.map(entry => {
    const preview = previewOrganization(library, {
      order: entry.id,
      density: activeDensity,
      includeUnshelved,
    })
    return {
      order: entry.id,
      label: entry.label,
      placed: preview.counts.placed,
      moved: preview.moves.length,
      overflow: preview.counts.overflow,
      intactSeries: preview.groupedSeries.filter(s => s.status === 'intact' || s.status === 'kept-together').length,
      splitSeries: preview.groupedSeries.filter(s => s.status === 'split' || s.status === 'partial-overflow').length,
      occupancyRatio: preview.capacity.occupancyRatio,
    }
  })

  const densities = densityPresets.map(preset => {
    const preview = previewOrganization(library, {
      order: activeOrder,
      density: preset.id,
      includeUnshelved,
    })
    return {
      density: preset,
      placed: preview.counts.placed,
      moved: preview.moves.length,
      overflow: preview.counts.overflow,
      remainingTargetMm: preview.capacity.remainingTargetMm,
      remainingPhysicalMm: preview.capacity.remainingPhysicalMm,
      occupancyRatio: preview.capacity.occupancyRatio,
    }
  })

  return { orders, densities }
}

const stackOrder = (a: Placement, b: Placement) =>
  a.shelf - b.shelf || a.offset - b.offset || (a.elevation ?? 0) - (b.elevation ?? 0)

function normalizeSnapshotPlacements(
  placements: DisplayPlacement[],
  books: CompletedBook[],
): DisplayPlacement[] {
  const volumes = intendedVolumes(books)
  const intendedSet = new Set(volumes.map(v => v.book.id))
  const copyIdByBook = new Map(volumes.filter(v => v.copyId).map(v => [v.book.id, v.copyId!]))
  const kept = placements
    .filter(p => intendedSet.has(p.bookId))
    .map(p => {
      const managedCopyId = copyIdByBook.get(p.bookId)
      return managedCopyId && managedCopyId !== p.copyId ? { ...p, copyId: managedCopyId } : { ...p }
    })

  const shelved = kept.filter(isShelved).sort(stackOrder)
  const desk = kept.filter(p => !isShelved(p)).slice(0, 1)

  // Rebuild contiguous stack elevations in case an intended volume left a stack.
  const elevations = new Map<string, number>()
  const normalizedShelved: Placement[] = []
  for (const copy of shelved) {
    if (copy.orientation !== 'stacked') {
      const { elevation: _, ...rest } = copy
      normalizedShelved.push(rest)
      continue
    }
    const key = `${copy.shelf}:${copy.offset}`
    const elevation = elevations.get(key) ?? 0
    elevations.set(key, elevation + occupiedHeight(copy))
    const { elevation: _, ...rest } = copy
    normalizedShelved.push(elevation ? { ...rest, elevation } : rest)
  }

  return [...normalizedShelved, ...desk]
}

export function normalizeLayoutSnapshots(
  snapshots: LayoutSnapshot[] | undefined,
  books: CompletedBook[],
): LayoutSnapshot[] | undefined {
  if (!snapshots?.length) return undefined
  const intendedIds = new Set(intendedVolumes(books).map(v => v.book.id))
  const seenIds = new Set<string>()
  const normalized: LayoutSnapshot[] = []

  for (const snapshot of snapshots) {
    if (!snapshot || typeof snapshot.id !== 'string' || !snapshot.id.trim() || seenIds.has(snapshot.id)) continue
    if (typeof snapshot.name !== 'string' || !snapshot.name.trim()) continue
    if (typeof snapshot.createdAt !== 'string' || Number.isNaN(Date.parse(snapshot.createdAt))) continue
    seenIds.add(snapshot.id)

    const placements = normalizeSnapshotPlacements(snapshot.placements ?? [], books)
    const rawProtection = snapshot.protection
    const filteredGaps = (rawProtection?.reservedGaps ?? []).filter(gap =>
      !placements.some(p => isShelved(p) && p.shelf === gap.shelf &&
        p.offset < gap.offset + gap.width && p.offset + occupiedWidth(p) > gap.offset),
    )
    const protection = normalizeProtection(
      rawProtection
        ? { lockedShelves: rawProtection.lockedShelves, reservedGaps: filteredGaps }
        : undefined,
    )
    const groups = normalizeGroups(snapshot.groups, placements)
    try {
      validateArrangement(placements, intendedIds, protection, groups)
    } catch {
      continue
    }
    normalized.push({
      id: snapshot.id.trim(),
      name: snapshot.name.trim(),
      createdAt: snapshot.createdAt,
      placements,
      ...(protection ? { protection } : {}),
      ...(groups ? { groups } : {}),
    })
    if (normalized.length >= maxLayoutSnapshots) break
  }

  return normalized.length ? normalized : undefined
}

export function sameLayoutSnapshots(
  a: LayoutSnapshot[] | undefined,
  b: LayoutSnapshot[] | undefined,
): boolean {
  return JSON.stringify(a ?? []) === JSON.stringify(b ?? [])
}

export function validateLayoutSnapshots(
  snapshots: LayoutSnapshot[] | undefined,
  intended: Set<string>,
  bindings: Map<string, string>,
) {
  if (snapshots === undefined) return
  if (!Array.isArray(snapshots) || !snapshots.length || snapshots.length > maxLayoutSnapshots) {
    throw new ReadingError('Invalid layout snapshots.')
  }
  const seenIds = new Set<string>()
  const managed = new Set(bindings.values())
  for (const snapshot of snapshots) {
    if (!snapshot || typeof snapshot !== 'object' ||
        typeof snapshot.id !== 'string' || !snapshot.id.trim() || snapshot.id.trim() !== snapshot.id ||
        seenIds.has(snapshot.id) ||
        typeof snapshot.name !== 'string' || !snapshot.name.trim() || snapshot.name.trim() !== snapshot.name ||
        typeof snapshot.createdAt !== 'string' || Number.isNaN(Date.parse(snapshot.createdAt)) ||
        !Array.isArray(snapshot.placements)) {
      throw new ReadingError('Invalid layout snapshot.')
    }
    seenIds.add(snapshot.id)
    try {
      validateArrangement(snapshot.placements, intended, snapshot.protection, snapshot.groups)
    } catch (error) {
      throw new ReadingError(error instanceof PlacementConflict ? error.message : 'Invalid layout snapshot arrangement.')
    }
    for (const { bookId, copyId } of snapshot.placements) {
      if ((managed.has(bookId) || bindings.has(copyId)) && bindings.get(copyId) !== bookId) {
        throw new ReadingError('Snapshot placement does not match the saved copy.')
      }
    }
  }
}
