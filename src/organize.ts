import { recordedDimensionsFor } from './binding'
import type { CompletedBook, GuestLibrary } from './catalog'
import { formatDestination, resolveWorkDestination, workIdForVolume } from './destinations'
import { intendedVolumes } from './display'
import {
  activeBookcases, bookcaseConfigLimits, DEFAULT_BOOKCASE_ID, defaultBookcaseConfig, DIVIDER_THICKNESS,
  resolveBookcaseConfig, type BookcaseConfig,
} from './scene/layout'
import {
  caseView, emptyProtection, isShelved, isShelfLocked, normalizeGroups,
  normalizeProtection, occupiedHeight, occupiedWidth, placementCaseId, PlacementConflict,
  shelfDividers, shelfGaps, shelfNumbers, shelfRow, shelfUnits, takesUpright, validateArrangement, withCase,
  type Dimensions, type DisplayPlacement, type Placement, type ShelfGroup, type ShelfProtection,
} from './nook'
import {
  buildOpenSegments, compareSortCandidates, createSortCandidate, defaultBookDimensions,
  defaultOrganizationOptions, densityPreset, densityPresets, orderLabel, organizationOrders,
  type DensityPreset, type DensityPresetId, type OrganizationOptions, type OrganizationOrder,
  type SegmentCursor, type SortCandidate,
} from './organizePresets'
import { ReadingError } from './reading'

export {
  defaultOrganizationOptions, densityPreset, densityPresets, orderLabel, organizationOrders,
  type DensityPreset, type DensityPresetId, type OrganizationOptions, type OrganizationOrder,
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
  /** Bookcase this arranges; omitted when there is none. */
  caseId?: string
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
  unresolvedConflicts?: { bookId: string; title: string; author: string; competing: string[] }[]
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

type Candidate = SortCandidate

type ShelfSlotState = {
  shelf: number
  config: BookcaseConfig
  locked: boolean
  reservedMm: number
  usableMm: number
  targetBudgetMm: number
  lockedBookMm: number
  remainingBudgetMm: number
  segments: SegmentCursor[]
  placed: Placement[]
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
  if (items.some(item => !takesUpright(state.config, state.shelf, item.dimensions))) return undefined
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
  room: GuestLibrary,
  options: OrganizationOptions = {},
): OrganizationPreview {
  const standing = activeBookcases(room.bookcases)
  const caseId = options.caseId ?? standing[0]?.id
  const config = resolveBookcaseConfig(standing.find(entry => entry.id === caseId))
  // Arrange one bookcase. Copies in the others are neither moved nor offered as waiting.
  const library = caseView(room, caseId ?? DEFAULT_BOOKCASE_ID)
  const elsewhere = room.placements.filter(copy => !library.placements.includes(copy))
  const elsewhereIds = new Set(elsewhere.map(copy => copy.bookId))
  const order = options.order ?? defaultOrganizationOptions.order
  const density = densityPreset(options.density ?? defaultOrganizationOptions.density)
  const includeUnshelved = options.includeUnshelved ?? defaultOrganizationOptions.includeUnshelved
  const protection = normalizeProtection(library.protection) ?? emptyProtection
  const volumes = intendedVolumes(library.books).filter(volume => !elsewhereIds.has(volume.book.id))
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

  for (const shelfNum of shelfNumbers(config)) {
    const row = shelfRow(library.placements, shelfNum)
    const lockedShelf = isShelfLocked(protection, shelfNum)
    if (lockedShelf) {
      protectedSpace.push({
        kind: 'locked-shelf',
        shelf: shelfNum,
        label: `Shelf ${shelfNum} locked (${row.length} ${row.length === 1 ? 'book' : 'books'})`,
        widthMm: config.width,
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
    candidates.push(createSortCandidate(
      volume.book,
      existing?.copyId ?? volume.copyId ?? `org-${volume.book.id}`,
      existing ? existing.dimensions : (recordedDimensionsFor(volume.book, volume.book.id) ?? defaultBookDimensions),
      index,
      shelvedExisting,
    ))
  }

  const sorted = [...candidates].sort(compareSortCandidates(order))
  const blocks = buildBlocks(sorted, normalizedGroups, order)

  const shelfStates: ShelfSlotState[] = shelfNumbers(config).map(shelfNum => {
    const locked = isShelfLocked(protection, shelfNum)
    const fixedRow = shelfRow(library.placements, shelfNum).filter(copy => fixedBookIds.has(copy.bookId))
    const gaps = shelfGaps(protection, shelfNum)
    const reservedMm = gaps.reduce((sum, gap) => sum + gap.width, 0)
    const usableMm = Math.max(0, config.width - reservedMm - shelfDividers(config, shelfNum).length * DIVIDER_THICKNESS)
    const lockedBookMm = shelfUnits(fixedRow).reduce((sum, unit) => sum + unit.width, 0)
    const targetBudgetMm = locked ? lockedBookMm : Math.floor(usableMm * density.maxRatio)
    const remainingBudgetMm = locked ? 0 : Math.max(0, targetBudgetMm - lockedBookMm)
    return {
      shelf: shelfNum,
      config,
      locked,
      reservedMm,
      usableMm,
      targetBudgetMm,
      lockedBookMm,
      remainingBudgetMm,
      segments: locked ? [] : buildOpenSegments(fixedRow, gaps, config, shelfNum),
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
      if (!shelfStates.some(state => takesUpright(config, state.shelf, item.dimensions))) {
        overflowIds.push(item.book.id)
        overflowItems.push({
          bookId: item.book.id,
          title: item.book.title,
          author: item.book.author,
          series: item.book.series,
          genre: item.book.genre,
          fromShelf: item.current?.shelf,
          reason: `Dimensions (${item.dimensions.thickness} × ${item.dimensions.height} × ${item.dimensions.depth} mm) exceed upright shelf clearance.`,
        })
        continue
      }
      let placed = false
      let tooLow = false
      for (let idx = currentShelfIndex; idx < shelfStates.length; idx++) {
        const state = shelfStates[idx]
        if (!takesUpright(config, state.shelf, item.dimensions)) {
          tooLow = true
          continue
        }
        if (state.locked || state.remainingBudgetMm < item.dimensions.thickness) continue
        const seg = state.segments.find(segment => segment.end - segment.cursor >= item.dimensions.thickness)
        if (seg) {
          // Passing over a shelf that is only too low keeps it open for the shorter books after this one.
          if (!tooLow) currentShelfIndex = idx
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

  const unresolvedConflicts: { bookId: string; title: string; author: string; competing: string[] }[] = []
  let remainingBlocks = blocks

  if (library.placementRules?.assignments?.length) {
    const collectionsById = new Map((library.collections ?? []).map(col => [col.id, col]))
    const resolutions = new Map(candidates.map(c => [
      c.book.id,
      resolveWorkDestination(library, workIdForVolume(c.book.id)),
    ]))
    for (const candidate of candidates) {
      const resolution = resolutions.get(candidate.book.id)
      if (resolution?.status === 'review-required') {
        unresolvedConflicts.push({
          bookId: candidate.book.id,
          title: candidate.book.title,
          author: candidate.book.author,
          competing: resolution.tied.map(entry => {
            const name = collectionsById.get(entry.collectionId)?.name ?? 'Collection'
            return `${name} (${formatDestination(entry.target)})`
          }),
        })
      }
    }

    const deferred: OrganizationBlock[] = []
    for (const block of blocks) {
      const targets = block.items.map(item => resolutions.get(item.book.id)?.target)
      const first = targets[0]
      const assignedShelf = first?.scope === 'shelf' &&
        targets.every(t => t?.scope === 'shelf' && t.shelf === first.shelf)
        ? first.shelf
        : undefined
      const targetState = assignedShelf !== undefined
        ? shelfStates.find(state => state.shelf === assignedShelf)
        : undefined
      const segment = targetState ? canFitBlockContiguous(targetState, block.items) : undefined
      if (targetState && segment) {
        for (const item of block.items) {
          const nextCopy = placeInSegment(targetState, segment, item)
          placedByBookId.set(item.book.id, nextCopy)
        }
        const bookIds = block.items.map(item => item.book.id)
        if (block.kind === 'series') {
          groupedSeries.push({
            name: block.name,
            bookIds,
            shelves: [targetState.shelf],
            overflowIds: [],
            keptIntactOnNextShelf: false,
            status: 'intact',
          })
        } else if (block.kind === 'saved-group') {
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
        deferred.push(block)
      }
    }
    remainingBlocks = deferred
  }

  for (const block of remainingBlocks) {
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
      const tooLow = shelfStates.slice(currentShelfIndex, intactShelfIndex).some(state =>
        block.items.some(item => !takesUpright(config, state.shelf, item.dimensions)))
      if (!tooLow) currentShelfIndex = intactShelfIndex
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
    .map(copy => withCase(copy, caseId ?? DEFAULT_BOOKCASE_ID))
  const nextPlacements: DisplayPlacement[] = [...nextShelved, ...deskPlacements]
  const nextGroups = normalizeGroups(room.groups, [...nextPlacements, ...elsewhere])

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
      totalMm: config.width,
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
    ...(caseId !== undefined ? { caseId } : {}),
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
    ...(unresolvedConflicts.length ? { unresolvedConflicts } : {}),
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
  const { caseId } = options

  const orders = organizationOrders.map(entry => {
    const preview = previewOrganization(library, {
      order: entry.id,
      density: activeDensity,
      includeUnshelved,
      caseId,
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
      caseId,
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

// A saved layout outlives the case it was saved from, so keep any that could stand in the
// roomiest one. Restoring checks it against the bookcases standing now.
const roomiestCase: BookcaseConfig = {
  ...defaultBookcaseConfig,
  width: bookcaseConfigLimits.width.max,
  depth: bookcaseConfigLimits.depth.max,
  shelfHeights: Array.from({ length: bookcaseConfigLimits.shelfCount.max }, () => bookcaseConfigLimits.shelfHeight.max),
}

const stackOrder = (a: Placement, b: Placement) =>
  placementCaseId(a).localeCompare(placementCaseId(b)) || a.shelf - b.shelf || a.offset - b.offset || (a.elevation ?? 0) - (b.elevation ?? 0)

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
    const key = `${placementCaseId(copy)}:${copy.shelf}:${copy.offset}`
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
      !placements.some(p => isShelved(p) && p.shelf === gap.shelf && placementCaseId(p) === placementCaseId(gap) &&
        p.offset < gap.offset + gap.width && p.offset + occupiedWidth(p) > gap.offset),
    )
    const protection = normalizeProtection(
      rawProtection
        ? { ...rawProtection, reservedGaps: filteredGaps }
        : undefined,
    )
    const groups = normalizeGroups(snapshot.groups, placements)
    try {
      validateArrangement(placements, intendedIds, protection, groups, undefined, roomiestCase)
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
      validateArrangement(snapshot.placements, intended, snapshot.protection, snapshot.groups, undefined, roomiestCase)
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
