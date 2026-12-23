import {
  DEFAULT_BOOKCASE_ID, defaultBookcaseConfig, deskBook, DIVIDER_THICKNESS, resolveBookcaseConfig,
  type Bookcase, type BookcaseConfig, type ShelfDivider,
} from './scene/layout'

// Dimensions and offsets in millimetres. Without physical measurements, each
// upright copy uses the same fallback size, with ten quick placement guides per shelf.
export type Dimensions = { thickness: number; height: number; depth: number }
export const defaultDimensions: Dimensions = { thickness: 30, height: 220, depth: 150 }
const size: Dimensions = defaultDimensions
export const dimensionLimits = {
  thickness: { min: 8, max: 120 },
  height: { min: 110, max: 280 },
  depth: { min: 80, max: 240 },
} as const

export function isValidDimensions(value: unknown): value is Dimensions {
  if (!value || typeof value !== 'object') return false
  const { thickness, height, depth } = value as Record<string, unknown>
  return Number.isInteger(thickness) && (thickness as number) >= dimensionLimits.thickness.min &&
    (thickness as number) <= dimensionLimits.thickness.max &&
    Number.isInteger(height) && (height as number) >= dimensionLimits.height.min &&
    (height as number) <= dimensionLimits.height.max &&
    Number.isInteger(depth) && (depth as number) >= dimensionLimits.depth.min &&
    (depth as number) <= dimensionLimits.depth.max
}

export function isDefaultDimensions(d: unknown): boolean {
  if (!d || typeof d !== 'object') return false
  const candidate = d as Partial<Dimensions>
  return candidate.thickness === size.thickness && candidate.height === size.height && candidate.depth === size.depth
}

export function sameDimensions(a: Dimensions, b: Dimensions): boolean {
  return a.thickness === b.thickness && a.height === b.height && a.depth === b.depth
}
// The original case. A customized one passes its own `BookcaseConfig` to the planners below.
export const shelfWidth = 300
/** Clear height under the shelf above: 7 stacked 30 mm copies fit, an eighth does not. */
export const shelfHeight = 225
export const shelfDepth = 180
/** A deep copy may project this far past the front of the shelf. */
export const maxDepthOverhang = 30
export const leanAngleDeg = 18
export const angledYawDeg = 35

export type ShelfOrientation = 'upright' | 'leaning' | 'face-out' | 'angled' | 'stacked'
export const shelfOrientations: readonly ShelfOrientation[] = ['upright', 'leaning', 'face-out', 'angled', 'stacked']

export type Position = { shelf: number; offset: number }
export type Placement = Position & {
  copyId: string
  bookId: string
  dimensions: Dimensions
  orientation: ShelfOrientation
  /** Millimetres above the shelf for a stacked copy resting on others; omitted at the base. */
  elevation?: number
  locked?: true
  /** Bookcase holding the copy; omitted for the original one. */
  caseId?: string
}

export type DeskPlacement = Pick<Placement, 'copyId' | 'bookId' | 'dimensions'> & {
  surface: 'desk'
  orientation: 'flat'
}
export type DisplayPlacement = Placement | DeskPlacement

export type ReservedGap = {
  id: string
  shelf: number
  offset: number
  width: number
  label?: string
  /** Bookcase holding the gap; omitted for the original one. */
  caseId?: string
}

export type ShelfProtection = {
  lockedShelves: number[]
  reservedGaps: ReservedGap[]
  /** Locked shelves of every bookcase after the original one. */
  lockedByCase?: Record<string, number[]>
}

export type PlacementAlternative =
  | { kind: 'shelf'; position: Position; shifts: number }
  | { kind: 'desk' }

export type ShelfGroup = {
  id: string
  name?: string
  copyIds: string[]
}

export type GroupAlignment = 'left' | 'center' | 'right' | 'distribute'

export type GroupDestination =
  | { shelf: number; mode: 'position'; offset: number }
  | { shelf: number; mode: 'snap'; neighbor: string; side: 'before' | 'after' }
  | { shelf: number; mode: 'align'; alignment: GroupAlignment }

export type GroupSurfaceSegment = {
  surface: number | 'desk'
  bookIds: string[]
  offset?: number
  width?: number
}

export type GroupIntactAlternative = {
  shelf: number
  offset: number
  shifts: number
}

export type GroupSplitPlan = {
  segments: GroupSurfaceSegment[]
  shelves: number[]
  placements: DisplayPlacement[]
  shifts: number
}

export type GroupMovePreview =
  | {
    kind: 'ok'
    shelf: number
    shelves: number[]
    orderedBookIds: string[]
    totalWidth: number
    startOffset: number
    endOffset: number
    row: Placement[]
    after: DisplayPlacement[]
    unchanged: boolean
    splitsGroups?: ShelfGroup[]
  }
  | {
    kind: 'split-required'
    shelf: number
    orderedBookIds: string[]
    totalWidth: number
    availableWidth: number
    reason: string
    intact: GroupIntactAlternative[]
    split?: GroupSplitPlan
    splitsGroups?: ShelfGroup[]
  }

export const emptyProtection: ShelfProtection = { lockedShelves: [], reservedGaps: [] }

export function isShelved(copy: DisplayPlacement): copy is Placement {
  return copy.orientation !== 'flat'
}

// ── Bookcases ──────────────────────────────────────────────────────────────
// Shelf numbers and offsets are relative to one bookcase, so a case can move without
// touching its contents. Planners below work on a single bookcase: give them a `caseView`.

export function placementCaseId(copy: { caseId?: string }) {
  return copy.caseId ?? DEFAULT_BOOKCASE_ID
}

/** The same copy or gap, held by another bookcase. */
export function withCase<T extends { caseId?: string }>(item: T, caseId: string): T {
  if (placementCaseId(item) === caseId) return item
  const { caseId: _, ...rest } = item
  return (caseId === DEFAULT_BOOKCASE_ID ? rest : { ...rest, caseId }) as T
}

export function casePlacements(placements: DisplayPlacement[], caseId: string): Placement[] {
  return placements.filter(isShelved).filter(p => placementCaseId(p) === caseId)
}

/** One bookcase's own shelf locks and reserved gaps. */
export function caseProtection(protection: ShelfProtection | undefined, caseId: string): ShelfProtection {
  return {
    lockedShelves: (caseId === DEFAULT_BOOKCASE_ID
      ? protection?.lockedShelves : protection?.lockedByCase?.[caseId]) ?? [],
    reservedGaps: (protection?.reservedGaps ?? []).filter(gap => placementCaseId(gap) === caseId),
  }
}

/** Put one bookcase's edited locks and gaps back beside those of the others. */
export function replaceCaseProtection(
  protection: ShelfProtection | undefined, caseId: string, next: ShelfProtection,
): ShelfProtection | undefined {
  const { [caseId]: _, ...others } = protection?.lockedByCase ?? {}
  const original = caseId === DEFAULT_BOOKCASE_ID
  return normalizeProtection({
    lockedShelves: original ? next.lockedShelves : protection?.lockedShelves ?? [],
    lockedByCase: original ? others : { ...others, [caseId]: next.lockedShelves },
    reservedGaps: [
      ...(protection?.reservedGaps ?? []).filter(gap => placementCaseId(gap) !== caseId),
      ...next.reservedGaps.map(gap => withCase(gap, caseId)),
    ],
  })
}

/** The library as seen from one bookcase: its copies, locks, gaps and groups, plus the shared desk. */
export function caseView<T extends {
  placements: DisplayPlacement[]; protection?: ShelfProtection; groups?: ShelfGroup[]
}>(library: T, caseId: string): T {
  const placements = library.placements.filter(p => !isShelved(p) || placementCaseId(p) === caseId)
  return {
    ...library, placements,
    protection: normalizeProtection(caseProtection(library.protection, caseId)),
    groups: normalizeGroups(library.groups, placements),
  }
}

/** Whether the shelf holding this copy is locked, whichever bookcase it stands in. */
export function onLockedShelf(protection: ShelfProtection | undefined, copy: Placement): boolean {
  return isShelfLocked(caseProtection(protection, placementCaseId(copy)), copy.shelf)
}

/** Names the bookcase before a position when there is more than one to choose from. */
export function placeName(copy: DisplayPlacement, bookcases: Bookcase[] | undefined) {
  const entry = isShelved(copy) && bookcases && bookcases.length > 1
    ? bookcases.find(b => b.id === placementCaseId(copy)) : undefined
  return (entry ? `${entry.name} · ` : '') + locationName(copy)
}

const orientationLabels: Record<ShelfOrientation, string> = {
  upright: 'Upright', leaning: 'Leaning', 'face-out': 'Face-out', angled: 'Angled', stacked: 'Stacked',
}

export function orientationLabel(orientation: ShelfOrientation) {
  return orientationLabels[orientation]
}

export type Footprint = { width: number; height: number; depth: number; overhang: number }

/** Space a copy takes along the shelf, up toward the next shelf and back from the front, in mm. */
export function footprint(dimensions: Dimensions, orientation: ShelfOrientation, shelfDepthMm = shelfDepth): Footprint {
  const { thickness: t, height: h, depth: d } = dimensions
  const lean = leanAngleDeg * Math.PI / 180
  const yaw = angledYawDeg * Math.PI / 180
  const box = (() => {
    switch (orientation) {
      case 'leaning':
        return {
          width: Math.ceil(t * Math.cos(lean) + h * Math.sin(lean)),
          height: Math.ceil(h * Math.cos(lean) + t * Math.sin(lean)),
          depth: d,
        }
      case 'face-out': return { width: d, height: h, depth: t }
      case 'angled':
        return {
          width: Math.ceil(d * Math.sin(yaw) + t * Math.cos(yaw)),
          height: h,
          depth: Math.ceil(d * Math.cos(yaw) + t * Math.sin(yaw)),
        }
      case 'stacked': return { width: h, height: t, depth: d }
      default: return { width: t, height: h, depth: d }
    }
  })()
  return { ...box, overhang: Math.max(0, box.depth - shelfDepthMm) }
}

export function occupiedWidth(copy: Pick<Placement, 'dimensions' | 'orientation'>) {
  return footprint(copy.dimensions, copy.orientation).width
}

export function occupiedHeight(copy: Pick<Placement, 'dimensions' | 'orientation'>) {
  return footprint(copy.dimensions, copy.orientation).height
}

/** One horizontal run of shelf: a lone copy or every stacked copy sharing an offset. */
export type ShelfUnit = { offset: number; width: number; height: number; locked: boolean; items: Placement[] }

const rowOrder = (a: Placement, b: Placement) => a.offset - b.offset || (a.elevation ?? 0) - (b.elevation ?? 0)

export function shelfUnits(row: Placement[]): ShelfUnit[] {
  const units: ShelfUnit[] = []
  for (const copy of [...row].sort(rowOrder)) {
    const last = units.at(-1)
    const first = last?.items[0]
    if (last && first && copy.orientation === 'stacked' && first.orientation === 'stacked' &&
        first.shelf === copy.shelf && first.offset === copy.offset) {
      last.items.push(copy)
      last.width = Math.max(last.width, occupiedWidth(copy))
      last.height += occupiedHeight(copy)
      last.locked = last.locked || !!copy.locked
    } else {
      units.push({
        offset: copy.offset, width: occupiedWidth(copy), height: occupiedHeight(copy),
        locked: !!copy.locked, items: [copy],
      })
    }
  }
  return units
}


export function isShelfLocked(protection: ShelfProtection | undefined, shelf: number): boolean {
  return !!protection?.lockedShelves.includes(shelf)
}

export function shelfGaps(protection: ShelfProtection | undefined, shelf: number): ReservedGap[] {
  return (protection?.reservedGaps ?? [])
    .filter(gap => gap.shelf === shelf)
    .sort((a, b) => a.offset - b.offset)
}

export function gapAt(
  protection: ShelfProtection | undefined,
  position: Position,
  width = size.thickness,
): ReservedGap | undefined {
  return protection?.reservedGaps.find(gap =>
    gap.shelf === position.shelf &&
    gap.offset < position.offset + width &&
    gap.offset + gap.width > position.offset,
  )
}

export function gapLabel(gap: Pick<ReservedGap, 'offset' | 'width'>): string {
  if (gap.width === size.thickness && gap.offset % size.thickness === 0) {
    return `position ${gap.offset / size.thickness + 1}`
  }
  return `${gap.offset}–${gap.offset + gap.width} mm`
}

/** Whether an upright copy of this size could be placed at a quick position. */
export function hasOpenQuickSlot(
  placements: DisplayPlacement[],
  protection: ShelfProtection | undefined,
  position: Position,
  config: BookcaseConfig = defaultBookcaseConfig,
  dimensions: Dimensions = defaultDimensions,
): boolean {
  return takesUpright(config, position.shelf, dimensions) &&
    caseShelves(config).some(row => row.some(p => p.shelf === position.shelf && p.offset === position.offset)) &&
    !isShelfLocked(protection, position.shelf) &&
    !occupant(placements, position) &&
    !gapAt(protection, position)
}

export function normalizeProtection(protection?: ShelfProtection): ShelfProtection | undefined {
  if (!protection) return undefined
  const lockedShelves = [...new Set(protection.lockedShelves)].sort((a, b) => a - b)
  const reservedGaps = protection.reservedGaps
    .map(gap => ({
      id: gap.id,
      shelf: gap.shelf,
      offset: gap.offset,
      width: gap.width,
      ...(gap.label?.trim() ? { label: gap.label.trim() } : {}),
      ...(gap.caseId ? { caseId: gap.caseId } : {}),
    }))
    .sort((a, b) => compareCases(a, b) || a.shelf - b.shelf || a.offset - b.offset)
  const lockedByCase = tidyCaseLocks(protection.lockedByCase)
  if (!lockedShelves.length && !reservedGaps.length && !lockedByCase) return undefined
  return { lockedShelves, reservedGaps, ...(lockedByCase ? { lockedByCase } : {}) }
}

/** The original bookcase first, then the others in a stable order. */
function compareCases(a: { caseId?: string }, b: { caseId?: string }) {
  const left = a.caseId ?? '', right = b.caseId ?? ''
  return left < right ? -1 : left > right ? 1 : 0
}

function tidyCaseLocks(locks: Record<string, number[]> | undefined, keep = (_: number) => true) {
  const entries = Object.entries(locks ?? {})
    .map(([id, list]) => [id, [...new Set(list)].filter(keep).sort((a, b) => a - b)] as const)
    .filter(([, list]) => list.length)
    .sort(([a], [b]) => (a < b ? -1 : 1))
  return entries.length ? Object.fromEntries(entries) : undefined
}

export function filterProtection(protection: ShelfProtection | undefined, targetShelves: number[]): ShelfProtection {
  const allowed = new Set(targetShelves)
  const lockedShelves = (protection?.lockedShelves ?? []).filter(s => allowed.has(s)).sort((a, b) => a - b)
  const reservedGaps = (protection?.reservedGaps ?? [])
    .filter(g => allowed.has(g.shelf))
    .map(g => ({ ...g }))
    .sort((a, b) => compareCases(a, b) || a.shelf - b.shelf || a.offset - b.offset)
  const lockedByCase = tidyCaseLocks(protection?.lockedByCase, shelf => allowed.has(shelf))
  return { lockedShelves, reservedGaps, ...(lockedByCase ? { lockedByCase } : {}) }
}

export function sameProtection(a: ShelfProtection, b: ShelfProtection): boolean {
  if (a.lockedShelves.length !== b.lockedShelves.length || a.reservedGaps.length !== b.reservedGaps.length) {
    return false
  }
  if (a.lockedShelves.some((s, i) => s !== b.lockedShelves[i])) return false
  if (JSON.stringify(tidyCaseLocks(a.lockedByCase)) !== JSON.stringify(tidyCaseLocks(b.lockedByCase))) return false
  return a.reservedGaps.every((gap, i) => {
    const other = b.reservedGaps[i]
    return gap.id === other.id && gap.shelf === other.shelf && gap.offset === other.offset &&
      gap.width === other.width && gap.label === other.label && placementCaseId(gap) === placementCaseId(other)
  })
}

export function previewDesk(
  placements: DisplayPlacement[],
  bookId: string,
  protection: ShelfProtection = emptyProtection,
) {
  const source = placements.find(p => p.bookId === bookId)
  if (!source || !isShelved(source)) throw new PlacementConflict('Choose a shelved book.')
  if (isShelfLocked(protection, source.shelf)) {
    throw new PlacementConflict(`Shelf ${source.shelf} is locked. Unlock it before moving this book to the desk.`)
  }
  if (source.locked) {
    throw new PlacementConflict('This book is locked. Unlock it before moving to the desk.')
  }
  if (placements.some(p => p.orientation === 'flat')) {
    throw new PlacementConflict('The desk is occupied. Move its book to a shelf first.')
  }
  const { copyId, dimensions } = source
  const { height, depth, thickness } = deskBook.limit
  if (dimensions.height > height || dimensions.depth > depth || dimensions.thickness > thickness) {
    throw new PlacementConflict('This book is too large for the desk.')
  }
  const settled = settleShelfRemoval(placements, [bookId], protection)
  const desk: DeskPlacement = { bookId, copyId, dimensions, surface: 'desk', orientation: 'flat' }
  return { source, desk, settled }
}

/**
 * Shelved copies after removing the given volumes. Copies stacked above a removed
 * volume settle down onto the one below; everything else stays where it was.
 */
export function settleShelfRemoval(
  placements: DisplayPlacement[],
  removeBookIds: Iterable<string>,
  protection: ShelfProtection = emptyProtection,
): Placement[] {
  const removed = new Set(removeBookIds)
  const shelved = placements.filter(isShelved)
  const affected = new Set(shelved
    .filter(p => removed.has(p.bookId) && p.orientation === 'stacked')
    .map(p => `${p.shelf}:${p.offset}`))
  const settled = new Map<string, Placement>()
  for (const key of affected) {
    const stack = shelved
      .filter(p => p.orientation === 'stacked' && `${p.shelf}:${p.offset}` === key)
      .sort(rowOrder)
    let elevation = 0
    for (const copy of stack) {
      if (removed.has(copy.bookId)) continue
      if ((copy.elevation ?? 0) !== elevation) {
        if (copy.locked) {
          throw new PlacementConflict('Unlock the locked book resting above this volume before removing it from the stack.')
        }
        if (isShelfLocked(protection, copy.shelf)) {
          throw new PlacementConflict(`Shelf ${copy.shelf} is locked. Unlock it before removing a volume from this stack.`)
        }
        const { elevation: _, ...rest } = copy
        settled.set(copy.copyId, elevation ? { ...rest, elevation } : rest)
      }
      elevation += occupiedHeight(copy)
    }
  }
  return shelved.filter(p => !removed.has(p.bookId)).map(p => settled.get(p.copyId) ?? p)
}

export const shelves = [1, 2, 3].map(shelf =>
  Array.from({ length: shelfWidth / size.thickness }, (_, index) => ({
    shelf, offset: index * size.thickness,
  })),
)

// ── Customized bookcases ───────────────────────────────────────────────────

export function shelfNumbers(config: BookcaseConfig = defaultBookcaseConfig): number[] {
  return config.shelfHeights.map((_, i) => i + 1)
}

/** Clear height of a shelf, or 0 when the case has no such shelf. */
export function clearHeight(config: BookcaseConfig, shelf: number): number {
  return config.shelfHeights[shelf - 1] ?? 0
}

export function shelfDividers(config: BookcaseConfig | undefined, shelf: number): ShelfDivider[] {
  return (config?.dividers ?? []).filter(d => d.shelf === shelf).sort((a, b) => a.offset - b.offset)
}

/** The divider standing anywhere in this run of shelf. */
export function dividerAt(config: BookcaseConfig | undefined, shelf: number, offset: number, width: number) {
  return shelfDividers(config, shelf).find(d => d.offset < offset + width && d.offset + DIVIDER_THICKNESS > offset)
}

/** Quick positions on every shelf, leaving out those a divider crosses. */
export function caseShelves(config: BookcaseConfig = defaultBookcaseConfig): Position[][] {
  return shelfNumbers(config).map(shelf =>
    Array.from({ length: Math.floor(config.width / size.thickness) }, (_, index) => ({
      shelf, offset: index * size.thickness,
    })).filter(({ offset }) => !dividerAt(config, shelf, offset, size.thickness)))
}

/** Whether a copy could stand upright on this shelf, given room beside its neighbours. */
export function takesUpright(config: BookcaseConfig, shelf: number, { thickness, height, depth }: Dimensions) {
  return thickness <= config.width && height <= clearHeight(config, shelf) && depth <= config.depth + maxDepthOverhang
}

const dividerMessage = 'A divider stands in this position. Choose another position.'

export function locationName(position: Position | DisplayPlacement) {
  if ('surface' in position) return 'Reading desk'
  const label = position.offset % size.thickness
    ? `${position.offset} mm from left`
    : `position ${position.offset / size.thickness + 1}`
  const { orientation, elevation } = position as Partial<Placement>
  const note = !orientation || orientation === 'upright' ? ''
    : orientation === 'stacked' && elevation ? ` · Stacked (${elevation} mm up)`
    : ` · ${orientationLabel(orientation)}`
  return `Shelf ${position.shelf}, ${label}${note}`
}

export function occupant(placements: DisplayPlacement[], position: Position, width = size.thickness) {
  return placements.find(copy =>
    isShelved(copy) && copy.shelf === position.shelf &&
    copy.offset < position.offset + width &&
    copy.offset + occupiedWidth(copy) > position.offset,
  )
}

export class PlacementConflict extends Error {}

export function planPlacement(
  placements: DisplayPlacement[],
  bookId: string,
  position: Position,
  copyId?: string,
  protection: ShelfProtection = emptyProtection,
  dimensions: Dimensions = defaultDimensions,
  config: BookcaseConfig = defaultBookcaseConfig,
): Placement {
  const { width: shelfWidth, depth: shelfDepth } = config
  if (!isValidDimensions(dimensions)) {
    throw new PlacementConflict(
      `Enter whole millimetres: thickness ${dimensionLimits.thickness.min}–${dimensionLimits.thickness.max}, ` +
      `height ${dimensionLimits.height.min}–${dimensionLimits.height.max}, depth ${dimensionLimits.depth.min}–${dimensionLimits.depth.max}.`,
    )
  }
  const { shelf, offset } = position
  const shelfHeight = clearHeight(config, shelf)
  if (dividerAt(config, shelf, offset, dimensions.thickness)) throw new PlacementConflict(dividerMessage)
  if (!caseShelves(config).some(row => row.some(p => p.shelf === shelf && p.offset === offset))) {
    throw new PlacementConflict('Choose a position on the bookcase.')
  }
  const existing = placements.find(copy => copy.bookId === bookId)
  if (existing && isShelved(existing) && existing.shelf === shelf && existing.offset === offset) return existing
  if (isShelfLocked(protection, shelf)) {
    throw new PlacementConflict(`Shelf ${shelf} is locked. Unlock it to place books here, or choose another shelf.`)
  }
  if (dimensions.height > shelfHeight) {
    throw new PlacementConflict(`An upright copy stands ${dimensions.height} mm tall, but the shelf clears ${shelfHeight} mm.`)
  }
  if (dimensions.depth > shelfDepth + maxDepthOverhang) {
    throw new PlacementConflict(
      `An upright copy is ${dimensions.depth} mm deep, more than the ${shelfDepth} mm shelf plus ${maxDepthOverhang} mm overhang.`)
  }
  if (offset + dimensions.thickness > shelfWidth) {
    throw new PlacementConflict('No room at this offset. Choose another position.')
  }
  const gap = gapAt(protection, position, dimensions.thickness)
  if (gap) {
    throw new PlacementConflict(gap.label ? `This space is reserved for “${gap.label}”.` : 'This space is reserved for a future volume.')
  }
  if (existing || occupant(placements, position, dimensions.thickness)) {
    throw new PlacementConflict('The arrangement changed. Reload to see the latest positions.')
  }
  return {
    shelf, offset, bookId, copyId: copyId ?? crypto.randomUUID(),
    dimensions: { ...dimensions }, orientation: 'upright',
  }
}

/** Copies on one shelf, left to right. Name the bookcase unless `placements` is already a `caseView`. */
export function shelfRow(placements: DisplayPlacement[], shelf: number, caseId?: string) {
  return (caseId === undefined ? placements.filter(isShelved) : casePlacements(placements, caseId))
    .filter(copy => copy.shelf === shelf).sort(rowOrder)
}

export type Destination =
  | (Position & { orientation?: ShelfOrientation })
  | { shelf: number; neighbor: string; side: 'before' | 'after'; orientation?: ShelfOrientation }
  | { shelf: number; stackOn: string; orientation?: 'stacked' }

type Segment = { start: number; end: number; items: ShelfUnit[]; used: number }

function shelfSegments(units: ShelfUnit[], shelf: number, protection: ShelfProtection, config: BookcaseConfig) {
  const locked = units.filter(u => u.locked)
  const unlocked = units.filter(u => !u.locked)
  const barriers = [
    ...locked.map(u => ({ start: u.offset, end: u.offset + u.width })),
    ...shelfGaps(protection, shelf).map(g => ({ start: g.offset, end: g.offset + g.width })),
    ...shelfDividers(config, shelf).map(d => ({ start: d.offset, end: d.offset + DIVIDER_THICKNESS })),
  ].sort((a, b) => a.start - b.start)
  const segments: Segment[] = []
  const add = (start: number, end: number) => {
    const items = unlocked.filter(u => u.offset >= start && u.offset + u.width <= end)
    segments.push({ start, end, items, used: items.reduce((sum, u) => sum + u.width, 0) })
  }
  let cursor = 0
  for (const barrier of barriers) {
    if (barrier.start > cursor) add(cursor, barrier.start)
    cursor = Math.max(cursor, barrier.end)
  }
  if (cursor < config.width) add(cursor, config.width)
  return { locked, segments }
}

function shiftUnit(unit: ShelfUnit, offset: number, shelf?: number): ShelfUnit {
  if (offset === unit.offset && (shelf === undefined || unit.items[0].shelf === shelf)) return unit
  return {
    ...unit,
    offset,
    items: unit.items.map(p => ({ ...p, offset, ...(shelf !== undefined ? { shelf } : {}) })),
  }
}

export function groupOrder(a: Placement, b: Placement) {
  return compareCases(a, b) || a.shelf - b.shelf || a.offset - b.offset || (a.elevation ?? 0) - (b.elevation ?? 0)
}

/** Combine selected copies into shelf units in reading order, preserving stacks that shared one offset. */
export function groupMovingUnits(selected: Placement[]): ShelfUnit[] {
  const ordered = [...selected].sort(groupOrder)
  const units: ShelfUnit[] = []
  const originKey = (p: Placement) => `${p.shelf}:${p.offset}`
  let lastKey = ''
  for (const copy of ordered) {
    const { elevation: _, ...baseCopy } = copy
    const key = originKey(copy)
    const last = units.at(-1)
    const first = last?.items[0]
    if (last && first && copy.orientation === 'stacked' && first.orientation === 'stacked' && lastKey === key) {
      const elevation = last.height
      last.items.push({ ...baseCopy, elevation })
      last.width = Math.max(last.width, occupiedWidth(copy))
      last.height += occupiedHeight(copy)
      last.locked = last.locked || !!copy.locked
    } else {
      units.push({
        offset: copy.offset,
        width: occupiedWidth(copy),
        height: occupiedHeight(copy),
        locked: !!copy.locked,
        items: [baseCopy],
      })
      lastKey = key
    }
  }
  return units
}

export function normalizeGroups(
  groups: ShelfGroup[] | undefined,
  placements: DisplayPlacement[],
): ShelfGroup[] | undefined {
  if (!groups?.length) return undefined
  const byCopy = new Map(placements.filter(isShelved).map(p => [p.copyId, p]))
  const claimed = new Set<string>()
  const normalized: ShelfGroup[] = []
  for (const group of groups) {
    const members: Placement[] = []
    const local = new Set<string>()
    for (const copyId of group.copyIds) {
      if (local.has(copyId) || claimed.has(copyId)) continue
      const copy = byCopy.get(copyId)
      if (!copy) continue
      local.add(copyId)
      members.push(copy)
    }
    if (members.length < 2) continue
    members.sort(groupOrder)
    const copyIds = members.map(p => p.copyId)
    for (const id of copyIds) claimed.add(id)
    const name = group.name?.trim()
    normalized.push({
      id: group.id,
      ...(name ? { name } : {}),
      copyIds,
    })
  }
  if (!normalized.length) return undefined
  normalized.sort((a, b) =>
    groupOrder(byCopy.get(a.copyIds[0])!, byCopy.get(b.copyIds[0])!) || a.id.localeCompare(b.id),
  )
  return normalized
}

export function sameGroups(a: ShelfGroup[] | undefined, b: ShelfGroup[] | undefined): boolean {
  const left = a ?? []
  const right = b ?? []
  if (left.length !== right.length) return false
  return left.every((group, i) => {
    const other = right[i]
    return group.id === other.id && group.name === other.name &&
      group.copyIds.length === other.copyIds.length &&
      group.copyIds.every((id, j) => id === other.copyIds[j])
  })
}

export function groupOf(groups: ShelfGroup[] | undefined, copyId: string): ShelfGroup | undefined {
  return groups?.find(g => g.copyIds.includes(copyId))
}

export function splitSavedGroups(
  placements: DisplayPlacement[],
  nextPlacements: DisplayPlacement[],
  movedBookIds: Iterable<string>,
  groups: ShelfGroup[] | undefined,
): ShelfGroup[] {
  if (!groups?.length) return []
  const beforeByCopy = new Map(placements.map(p => [p.copyId, p]))
  const afterByCopy = new Map(nextPlacements.map(p => [p.copyId, p]))
  const movedSet = new Set(movedBookIds)
  const movedCopyIds = new Set(placements.filter(p => movedSet.has(p.bookId)).map(p => p.copyId))
  const surface = (p: DisplayPlacement) => isShelved(p) ? `${placementCaseId(p)}:${p.shelf}` : 'desk'

  return groups.filter(group => {
    const moved = group.copyIds.filter(id => movedCopyIds.has(id))
    const stayed = group.copyIds.filter(id => !movedCopyIds.has(id))
    if (!moved.length || !stayed.length) return false
    const afterSurfaces = new Set(
      group.copyIds
        .map(id => afterByCopy.get(id) ?? beforeByCopy.get(id))
        .filter((p): p is DisplayPlacement => !!p)
        .map(surface),
    )
    const movedChangedSurface = moved.some(id => {
      const before = beforeByCopy.get(id)
      const after = afterByCopy.get(id)
      return !!before && !!after && surface(before) !== surface(after)
    })
    return afterSurfaces.size > 1 && movedChangedSurface
  })
}

export function planShelfGroup(
  placements: DisplayPlacement[],
  bookIds: string[],
  name?: string,
  id: string = crypto.randomUUID(),
): ShelfGroup {
  const uniqueIds = [...new Set(bookIds)]
  const selected = uniqueIds.map(bookId => placements.find(p => p.bookId === bookId))
  if (selected.length < 2 || selected.some(p => !p || !isShelved(p))) {
    throw new PlacementConflict('Choose at least two shelved books to group.')
  }
  const ordered = (selected as Placement[]).sort(groupOrder)
  const trimmed = name?.trim()
  return {
    id,
    ...(trimmed ? { name: trimmed } : {}),
    copyIds: ordered.map(p => p.copyId),
  }
}

function destinationOrientation(current: DisplayPlacement | undefined, target: Destination): ShelfOrientation {
  if ('stackOn' in target) return 'stacked'
  return target.orientation ?? (current && isShelved(current) ? current.orientation : 'upright')
}

// The stack a stacked copy would join, among shelved copies without the moving one.
function stackFor(units: ShelfUnit[], target: Destination, orientation: ShelfOrientation) {
  const stacks = units.filter(u => u.items[0].orientation === 'stacked')
  if ('stackOn' in target) return stacks.find(u => u.items.some(p => p.copyId === target.stackOn))
  if (orientation === 'stacked' && 'offset' in target) return stacks.find(u => u.offset === target.offset)
  return undefined
}

function withoutMover(placements: DisplayPlacement[], current: DisplayPlacement | undefined, protection: ShelfProtection) {
  return current && isShelved(current) ? settleShelfRemoval(placements, [current.bookId], protection) : placements
}

export type ClearanceFeedback = {
  width: number
  shelfWidth: number
  /** Full height of the resulting stack when the copy goes on an existing stack. */
  height: number
  shelfHeight: number
  depth: number
  shelfDepth: number
  overhang: number
  maxOverhang: number
  /** Millimetres above the shelf where the copy would rest. */
  elevation: number
  stackCount?: number
  widthFits: boolean
  heightFits: boolean
  depthFits: boolean
}

export function describeClearance(
  placements: DisplayPlacement[],
  bookId: string,
  target: Destination,
  protection: ShelfProtection = emptyProtection,
  initialDimensions?: Dimensions,
  config: BookcaseConfig = defaultBookcaseConfig,
): ClearanceFeedback {
  const { width: shelfWidth, depth: shelfDepth } = config
  const shelfHeight = clearHeight(config, target.shelf)
  const current = placements.find(p => p.bookId === bookId)
  const orientation = destinationOrientation(current, target)
  const dims = current ? current.dimensions : (initialDimensions ?? size)
  const fp = footprint(dims, orientation, shelfDepth)
  let base: Placement[]
  try {
    base = withoutMover(placements, current, protection) as Placement[]
  } catch {
    base = placements.filter(isShelved).filter(p => p.bookId !== bookId)
  }
  const stack = stackFor(shelfUnits(shelfRow(base, target.shelf)), target, orientation)
  const elevation = stack?.height ?? 0
  const width = stack ? Math.max(stack.width, fp.width) : fp.width
  const height = elevation + fp.height
  return {
    width, shelfWidth, height, shelfHeight, depth: fp.depth, shelfDepth,
    overhang: fp.overhang, maxOverhang: maxDepthOverhang, elevation,
    ...(stack ? { stackCount: stack.items.length + 1 } : {}),
    widthFits: width <= shelfWidth,
    heightFits: height <= shelfHeight,
    depthFits: fp.depth <= shelfDepth + maxDepthOverhang,
  }
}

function reservedMessage(gap: ReservedGap) {
  return gap.label ? `This space is reserved for “${gap.label}”.` : 'This space is reserved for a future volume.'
}

// Try every insertion inside barrier-free segments while preserving unit order.
// Pushing unlocked neighbors only as far as contact minimizes total travel.
export function previewMove(
  placements: DisplayPlacement[],
  bookId: string,
  target: Destination,
  newCopyId = `preview-${bookId}`,
  protection: ShelfProtection = emptyProtection,
  initialDimensions?: Dimensions,
  config: BookcaseConfig = defaultBookcaseConfig,
) {
  const { shelf } = target
  const { width: shelfWidth, depth: shelfDepth } = config
  const shelfHeight = clearHeight(config, shelf)
  if (!shelfNumbers(config).includes(shelf)) {
    throw new PlacementConflict('Choose a position on the bookcase.')
  }
  const current = placements.find(p => p.bookId === bookId)
  if (current && isShelved(current)) {
    if (isShelfLocked(protection, current.shelf)) {
      throw new PlacementConflict(`Shelf ${current.shelf} is locked. Unlock it to move books on this shelf.`)
    }
    if (current.locked) {
      throw new PlacementConflict('This book is locked. Unlock it before moving.')
    }
  }
  if (isShelfLocked(protection, shelf)) {
    throw new PlacementConflict(`Shelf ${shelf} is locked. Unlock it to place books here, or choose another shelf.`)
  }
  const orientation = destinationOrientation(current, target)
  if (current && isShelved(current) && current.orientation === 'stacked' && orientation === 'stacked' &&
      !('stackOn' in target) && !('neighbor' in target) &&
      target.shelf === current.shelf && target.offset === current.offset) {
    return shelfRow(placements, shelf)
  }
  const dimensions = current ? current.dimensions : (initialDimensions ?? { ...size })
  if (!isValidDimensions(dimensions)) {
    throw new PlacementConflict('Choose valid whole-millimetre dimensions.')
  }
  const fp = footprint(dimensions, orientation, shelfDepth)
  const label = orientationLabel(orientation).toLowerCase()
  if (fp.height > shelfHeight) {
    throw new PlacementConflict(`A ${label} copy stands ${fp.height} mm tall, but the shelf clears ${shelfHeight} mm.`)
  }
  if (fp.depth > shelfDepth + maxDepthOverhang) {
    throw new PlacementConflict(
      `A ${label} copy is ${fp.depth} mm deep, more than the ${shelfDepth} mm shelf plus ${maxDepthOverhang} mm overhang.`)
  }
  if (fp.width > shelfWidth) {
    throw new PlacementConflict(`A ${label} copy is ${fp.width} mm wide, wider than the ${shelfWidth} mm shelf.`)
  }
  // Moving a lower volume settles anything resting above it, so honor those locks too.
  const base = withoutMover(placements, current, protection)
  const row = shelfRow(base, shelf)
  const units = shelfUnits(row)
  const moving: Placement = {
    bookId, copyId: current ? current.copyId : newCopyId, dimensions, orientation, shelf, offset: 0,
  }

  const stack = stackFor(units, target, orientation)
  if ('stackOn' in target && !stack) throw new PlacementConflict('That stack is no longer on this shelf.')
  if (stack) {
    if (stack.height + fp.height > shelfHeight) {
      throw new PlacementConflict(
        `Stacking here reaches ${stack.height + fp.height} mm, but the shelf clears ${shelfHeight} mm.`)
    }
    if (fp.width > stack.width) {
      const gap = gapAt(protection, { shelf, offset: stack.offset }, fp.width)
      if (gap) throw new PlacementConflict(reservedMessage(gap))
      if (dividerAt(config, shelf, stack.offset, fp.width)) {
        throw new PlacementConflict('A divider leaves no room beside this stack for a wider copy.')
      }
      if (stack.offset + fp.width > shelfWidth ||
          units.some(u => u !== stack && u.offset < stack.offset + fp.width && u.offset + u.width > stack.offset)) {
        throw new PlacementConflict('There is no room beside this stack for a wider copy.')
      }
    }
    const placed: Placement = { ...moving, offset: stack.offset, elevation: stack.height }
    return [...row, placed].sort(rowOrder)
  }

  const width = fp.width
  const total = units.reduce((sum, u) => sum + u.width, width)
  if (total > shelfWidth) throw new PlacementConflict('This shelf is full. Choose another shelf.')

  const { locked, segments } = shelfSegments(units, shelf, protection, config)
  let bestSegment: Segment | undefined
  let bestItems: ShelfUnit[] | undefined
  let least = Infinity

  function consider(seg: Segment, i: number, offset: number) {
    const next = seg.items.slice()
    let cost = 0
    let edge = offset
    for (let j = i - 1; j >= 0; j--) {
      const u = seg.items[j]
      edge = Math.min(u.offset, edge - u.width)
      cost += u.offset - edge
      next[j] = shiftUnit(u, edge)
    }
    edge = offset + width
    for (let j = i; j < seg.items.length; j++) {
      const u = seg.items[j]
      const start = Math.max(u.offset, edge)
      cost += start - u.offset
      next[j] = shiftUnit(u, start)
      edge = start + u.width
    }
    if (cost < least) {
      least = cost
      next.splice(i, 0, {
        offset, width, height: fp.height, locked: false, items: [{ ...moving, offset }],
      })
      bestSegment = seg
      bestItems = next
    }
  }

  if ('neighbor' in target) {
    const anchor = units.find(u => u.items.some(p => p.copyId === target.neighbor))
    if (!anchor) throw new PlacementConflict('That neighbor is no longer on this shelf.')
    const before = target.side === 'before'
    if (anchor.locked) {
      const offset = before ? anchor.offset - width : anchor.offset + anchor.width
      const seg = segments.find(s =>
        before ? s.end === anchor.offset : s.start === anchor.offset + anchor.width,
      )
      if (!seg || offset < seg.start || offset + width > seg.end || seg.used + width > seg.end - seg.start) {
        throw new PlacementConflict(`No room ${target.side} this locked book. Try another position.`)
      }
      consider(seg, before ? seg.items.length : 0, offset)
      if (!bestItems) throw new PlacementConflict(`No room ${target.side} this locked book. Try another position.`)
    } else {
      const seg = segments.find(s => s.items.includes(anchor))!
      if (seg.used + width > seg.end - seg.start) {
        throw new PlacementConflict('Protected space or a locked book leaves no room beside this book. Try another position.')
      }
      const anchorIndex = seg.items.indexOf(anchor)
      const i = before ? anchorIndex : anchorIndex + 1
      const leftWidth = seg.items.slice(0, i).reduce((sum, u) => sum + u.width, 0)
      const min = seg.start + leftWidth
      const max = min + (seg.end - seg.start) - (seg.used + width)
      // Start flush. Moving the anchor can cost less than pushing a long
      // chain on the other side. Try each millimetre until the pair separates
      // from the rest of that chain. Prefer a stationary anchor on ties.
      const flush = before ? anchor.offset - width : anchor.offset + anchor.width
      for (let shift = 0; shift <= width; shift++) {
        const offset = flush + (before ? shift : -shift)
        if (offset >= min && offset <= max) consider(seg, i, offset)
      }
      if (!bestItems) {
        throw new PlacementConflict('Protected space or a locked book leaves no room beside this book. Try another position.')
      }
    }
  } else {
    const { offset } = target as Position
    if (!Number.isInteger(offset) || offset < 0 || offset > shelfWidth - width) {
      throw new PlacementConflict(`Enter a whole number from 0 to ${shelfWidth - width} mm.`)
    }
    const gap = gapAt(protection, { shelf, offset }, width)
    if (gap) throw new PlacementConflict(reservedMessage(gap))
    if (dividerAt(config, shelf, offset, width)) throw new PlacementConflict(dividerMessage)
    if (locked.some(u => u.offset < offset + width && u.offset + u.width > offset)) {
      throw new PlacementConflict('A locked book occupies this position. Unlock it or choose another position.')
    }
    const seg = segments.find(s => offset >= s.start && offset + width <= s.end)
    if (!seg || seg.used + width > seg.end - seg.start) {
      throw new PlacementConflict('Protected books or reserved space leave no room here. Try another position.')
    }
    let leftWidth = 0
    for (let i = 0; i <= seg.items.length; i++) {
      const min = seg.start + leftWidth
      const max = min + (seg.end - seg.start) - (seg.used + width)
      leftWidth += seg.items[i]?.width ?? 0
      if (offset >= min && offset <= max) consider(seg, i, offset)
    }
    if (!bestItems) throw new PlacementConflict('No room at this offset. Snap beside a book or try another position.')
  }

  return [
    ...locked,
    ...segments.flatMap(seg => (seg === bestSegment ? bestItems! : seg.items)),
  ].flatMap(u => u.items).sort(rowOrder)
}

export function previewCompact(
  placements: DisplayPlacement[],
  shelf: number,
  protection: ShelfProtection = emptyProtection,
  config: BookcaseConfig = defaultBookcaseConfig,
): Placement[] {
  if (!shelfNumbers(config).includes(shelf)) {
    throw new PlacementConflict('Choose a position on the bookcase.')
  }
  if (isShelfLocked(protection, shelf)) {
    throw new PlacementConflict(`Shelf ${shelf} is locked. Unlock it before compacting.`)
  }
  const { locked, segments } = shelfSegments(shelfUnits(shelfRow(placements, shelf)), shelf, protection, config)
  const compacted: ShelfUnit[] = [...locked]
  for (const seg of segments) {
    let cursor = seg.start
    for (const unit of seg.items) {
      compacted.push(shiftUnit(unit, cursor))
      cursor += unit.width
    }
  }
  return compacted.flatMap(u => u.items.map(p => ({ ...p }))).sort(rowOrder)
}

export function planReservedGap(
  placements: DisplayPlacement[],
  protection: ShelfProtection = emptyProtection,
  draft: { shelf: number; offset: number; width: number; label?: string },
  id: string = crypto.randomUUID(),
  config: BookcaseConfig = defaultBookcaseConfig,
): ReservedGap {
  const { width: shelfWidth } = config
  const { shelf, offset, width } = draft
  if (!shelfNumbers(config).includes(shelf)) {
    throw new PlacementConflict('Choose a shelf on the bookcase.')
  }
  if (isShelfLocked(protection, shelf)) {
    throw new PlacementConflict(`Shelf ${shelf} is locked. Unlock it before reserving space.`)
  }
  if (!Number.isInteger(width) || width < 1 || width > shelfWidth) {
    throw new PlacementConflict(`Enter a gap width from 1 to ${shelfWidth} mm.`)
  }
  if (!Number.isInteger(offset) || offset < 0 || offset + width > shelfWidth) {
    throw new PlacementConflict(`Enter a whole number from 0 to ${shelfWidth - width} mm.`)
  }
  const row = shelfRow(placements, shelf)
  if (row.some(p => p.offset < offset + width && p.offset + occupiedWidth(p) > offset)) {
    throw new PlacementConflict('A book already occupies this space.')
  }
  if (gapAt(protection, { shelf, offset }, width)) {
    throw new PlacementConflict('This space overlaps another reserved gap.')
  }
  if (dividerAt(config, shelf, offset, width)) {
    throw new PlacementConflict('A divider crosses this space. Reserve room on one side of it.')
  }
  const label = draft.label?.trim()
  return { id, shelf, offset, width, ...(label ? { label } : {}) }
}

export function suggestAlternatives(
  placements: DisplayPlacement[],
  bookId: string,
  preferredShelf: number,
  protection: ShelfProtection = emptyProtection,
  preferredOffset?: number,
  orientation?: ShelfOrientation,
  initialDimensions?: Dimensions,
  config: BookcaseConfig = defaultBookcaseConfig,
): PlacementAlternative[] {
  const { width: shelfWidth, depth: shelfDepth } = config
  const current = placements.find(p => p.bookId === bookId)
  if (current && isShelved(current) && (current.locked || isShelfLocked(protection, current.shelf))) {
    return []
  }
  const chosen = orientation ?? (current && isShelved(current) ? current.orientation : 'upright')
  const dims = current ? current.dimensions : (initialDimensions ?? size)
  const fp = footprint(dims, chosen, shelfDepth)
  const width = fp.width
  let base: Placement[]
  try {
    base = withoutMover(placements, current, protection) as Placement[]
  } catch {
    return []
  }
  const fits = isValidDimensions(dims) && fp.depth <= shelfDepth + maxDepthOverhang && width <= shelfWidth
  const shelfOrder = [
    preferredShelf,
    ...shelfNumbers(config).filter(s => s !== preferredShelf),
  ].filter(s => fp.height <= clearHeight(config, s) && !isShelfLocked(protection, s))
  const skip = (shelf: number, offset: number) =>
    (current && isShelved(current) && current.shelf === shelf && offset === current.offset) ||
    (shelf === preferredShelf && preferredOffset !== undefined && offset === preferredOffset)

  const alternatives: PlacementAlternative[] = []
  for (const shelf of fits ? shelfOrder : []) {
    const units = shelfUnits(shelfRow(base, shelf))
    if (chosen === 'stacked') {
      // Prefer an unlocked stack with headroom over starting a new one.
      const open = units.find(u => u.items[0].orientation === 'stacked' && !u.locked &&
        u.height + fp.height <= clearHeight(config, shelf) && !skip(shelf, u.offset))
      if (open) {
        alternatives.push({ kind: 'shelf', position: { shelf, offset: open.offset }, shifts: 0 })
        continue
      }
    }
    const { segments } = shelfSegments(units, shelf, protection, config)
    const zeroShift: number[] = []
    for (const seg of segments) {
      let cursor = seg.start
      const intervals: [number, number][] = []
      for (const item of seg.items) {
        if (item.offset - cursor >= width) intervals.push([cursor, item.offset])
        cursor = item.offset + item.width
      }
      if (seg.end - cursor >= width) intervals.push([cursor, seg.end])
      for (const [start, end] of intervals) {
        const guides: number[] = []
        if (width === size.thickness) {
          for (let g = Math.ceil(start / size.thickness) * size.thickness; g <= end - width; g += size.thickness) {
            guides.push(g)
          }
        }
        const candidates = guides.length ? guides : [start]
        for (const offset of candidates) {
          if (skip(shelf, offset)) continue
          zeroShift.push(offset)
        }
      }
    }
    if (zeroShift.length) {
      const targetOffset = shelf === preferredShelf && preferredOffset !== undefined
        ? zeroShift.reduce((best, offset) =>
          Math.abs(offset - preferredOffset) < Math.abs(best - preferredOffset) ? offset : best)
        : zeroShift[0]
      alternatives.push({ kind: 'shelf', position: { shelf, offset: targetOffset }, shifts: 0 })
      continue
    }

    if (units.reduce((sum, u) => sum + u.width, width) > shelfWidth) continue
    let bestAlt: { offset: number; shifts: number; travel: number } | undefined
    for (const seg of segments) {
      if (seg.end - seg.start - seg.used < width) continue
      const candidates = new Set<number>()
      let left = 0
      for (let i = 0; i <= seg.items.length; i++) {
        const min = seg.start + left
        const max = seg.end - (seg.used - left) - width
        candidates.add(min)
        if (max >= min) candidates.add(max)
        left += seg.items[i]?.width ?? 0
      }
      for (const offset of candidates) {
        if (skip(shelf, offset)) continue
        try {
          const next = previewMove(placements, bookId, { shelf, offset, orientation: chosen }, undefined, protection, dims, config)
          let shifts = 0
          let travel = 0
          for (const unit of units) {
            const moved = next.find(p => p.copyId === unit.items[0].copyId)!
            if (moved.offset !== unit.offset) {
              shifts++
              travel += Math.abs(moved.offset - unit.offset)
            }
          }
          if (!bestAlt || shifts < bestAlt.shifts ||
              (shifts === bestAlt.shifts && (travel < bestAlt.travel || (travel === bestAlt.travel && offset < bestAlt.offset)))) {
            bestAlt = { offset, shifts, travel }
          }
        } catch {
          // Ignore offsets rejected by finer checks.
        }
      }
    }
    if (bestAlt) {
      alternatives.push({ kind: 'shelf', position: { shelf, offset: bestAlt.offset }, shifts: bestAlt.shifts })
    }
  }

  alternatives.sort((a, b) => {
    const aShifts = a.kind === 'shelf' ? a.shifts : Infinity
    const bShifts = b.kind === 'shelf' ? b.shifts : Infinity
    return (aShifts === 0 ? 0 : 1) - (bShifts === 0 ? 0 : 1) || aShifts - bShifts
  })

  if (current && isShelved(current)) {
    try {
      previewDesk(placements, bookId, protection)
      alternatives.push({ kind: 'desk' })
    } catch {
      // Desk is unavailable or occupied.
    }
  }

  return alternatives
}

function packBlockInSegment(
  seg: Segment,
  insertIndex: number,
  startOffset: number,
  movingUnits: ShelfUnit[],
  shelf: number,
) {
  const blockWidth = movingUnits.reduce((sum, u) => sum + u.width, 0)
  const next = seg.items.slice()
  let cost = 0
  let edge = startOffset
  for (let j = insertIndex - 1; j >= 0; j--) {
    const u = seg.items[j]
    edge = Math.min(u.offset, edge - u.width)
    cost += u.offset - edge
    next[j] = shiftUnit(u, edge)
  }
  edge = startOffset + blockWidth
  for (let j = insertIndex; j < seg.items.length; j++) {
    const u = seg.items[j]
    const start = Math.max(u.offset, edge)
    cost += start - u.offset
    next[j] = shiftUnit(u, start)
    edge = start + u.width
  }
  let cursor = startOffset
  const placedUnits = movingUnits.map(unit => {
    const placed = shiftUnit(unit, cursor, shelf)
    cursor += unit.width
    return placed
  })
  next.splice(insertIndex, 0, ...placedUnits)
  return { cost, items: next }
}

function distributeBlockInSegment(
  seg: Segment,
  movingUnits: ShelfUnit[],
  shelf: number,
) {
  const totalWidth = movingUnits.reduce((sum, u) => sum + u.width, 0)
  const placeAcross = (start: number, end: number) => {
    const free = (end - start) - totalWidth
    let prefix = 0
    return movingUnits.map((unit, index) => {
      const gap = movingUnits.length > 1 ? Math.round((free * index) / (movingUnits.length - 1)) : 0
      const placed = shiftUnit(unit, start + prefix + gap, shelf)
      prefix += unit.width
      return placed
    })
  }

  let cursor = seg.start
  let widest: { start: number; end: number; after: number } | undefined
  for (let i = 0; i <= seg.items.length; i++) {
    const end = i < seg.items.length ? seg.items[i].offset : seg.end
    const width = end - cursor
    if (width >= totalWidth && (!widest || width > widest.end - widest.start)) {
      widest = { start: cursor, end, after: i }
    }
    if (i < seg.items.length) cursor = seg.items[i].offset + seg.items[i].width
  }
  if (widest) {
    const next = seg.items.slice()
    next.splice(widest.after, 0, ...placeAcross(widest.start, widest.end))
    return next
  }

  let bestCost = Infinity
  let bestItems: ShelfUnit[] | undefined
  let left = 0
  for (let i = 0; i <= seg.items.length; i++) {
    const next = seg.items.slice()
    let cost = 0
    let pos = seg.start
    for (let j = 0; j < i; j++) {
      const u = seg.items[j]
      cost += u.offset - pos
      next[j] = shiftUnit(u, pos)
      pos += u.width
    }
    const right = seg.used - left
    pos = seg.end - right
    const spanEnd = pos
    for (let j = i; j < seg.items.length; j++) {
      const u = seg.items[j]
      cost += pos - u.offset
      next[j] = shiftUnit(u, pos)
      pos += u.width
    }
    if (cost < bestCost) {
      bestCost = cost
      next.splice(i, 0, ...placeAcross(seg.start + left, spanEnd))
      bestItems = next
    }
    left += seg.items[i]?.width ?? 0
  }
  return bestItems!
}

function fitSliceInSegment(
  seg: Segment,
  slice: ShelfUnit[],
  shelf: number,
  preferredOffset?: number,
): { cost: number; shifts: number; offset: number; items: ShelfUnit[] } | undefined {
  const sliceWidth = slice.reduce((sum, u) => sum + u.width, 0)
  if (seg.end - seg.start - seg.used < sliceWidth) return undefined

  let cursor = seg.start
  for (let i = 0; i <= seg.items.length; i++) {
    const end = i < seg.items.length ? seg.items[i].offset : seg.end
    if (end - cursor >= sliceWidth) {
      const offset = preferredOffset !== undefined && preferredOffset >= cursor && preferredOffset + sliceWidth <= end
        ? preferredOffset
        : cursor
      const packed = packBlockInSegment(seg, i, offset, slice, shelf)
      return { ...packed, shifts: 0, offset }
    }
    if (i < seg.items.length) cursor = seg.items[i].offset + seg.items[i].width
  }

  let best: { cost: number; shifts: number; offset: number; items: ShelfUnit[] } | undefined
  let leftWidth = 0
  for (let i = 0; i <= seg.items.length; i++) {
    const min = seg.start + leftWidth
    const max = min + (seg.end - seg.start) - (seg.used + sliceWidth)
    const candidates = new Set([min, max])
    if (preferredOffset !== undefined && preferredOffset >= min && preferredOffset <= max) {
      candidates.add(preferredOffset)
    }
    for (const offset of candidates) {
      const packed = packBlockInSegment(seg, i, offset, slice, shelf)
      let shifts = 0
      for (const unit of seg.items) {
        const moved = packed.items.find(u => u.items[0].copyId === unit.items[0].copyId)!
        if (moved.offset !== unit.offset) shifts++
      }
      if (!best || shifts < best.shifts || (shifts === best.shifts && packed.cost < best.cost)) {
        best = { ...packed, shifts, offset }
      }
    }
    leftWidth += seg.items[i]?.width ?? 0
  }
  return best
}

function bestIntactForShelf(
  placements: DisplayPlacement[],
  base: Placement[],
  movingUnits: ShelfUnit[],
  shelf: number,
  protection: ShelfProtection,
  config: BookcaseConfig,
): GroupIntactAlternative | undefined {
  if (movingUnits.some(u => u.height > clearHeight(config, shelf))) return undefined
  const totalWidth = movingUnits.reduce((sum, u) => sum + u.width, 0)
  const units = shelfUnits(shelfRow(base, shelf))
  const { segments } = shelfSegments(units, shelf, protection, config)
  let best: { offset: number; shifts: number; travel: number } | undefined

  for (const seg of segments) {
    if (seg.end - seg.start - seg.used < totalWidth) continue
    let cursor = seg.start
    for (let i = 0; i <= seg.items.length; i++) {
      const end = i < seg.items.length ? seg.items[i].offset : seg.end
      if (end - cursor >= totalWidth) {
        const guideOffset = totalWidth % size.thickness === 0
          ? Math.ceil(cursor / size.thickness) * size.thickness
          : cursor
        const offset = guideOffset + totalWidth <= end ? guideOffset : cursor
        if (!best || best.shifts > 0 || offset < best.offset) {
          best = { offset, shifts: 0, travel: 0 }
        }
        break
      }
      if (i < seg.items.length) cursor = seg.items[i].offset + seg.items[i].width
    }
    if (best?.shifts === 0) continue

    let left = 0
    for (let i = 0; i <= seg.items.length; i++) {
      const min = seg.start + left
      const max = min + (seg.end - seg.start) - (seg.used + totalWidth)
      for (const offset of new Set([min, max])) {
        const packed = packBlockInSegment(seg, i, offset, movingUnits, shelf)
        let shifts = 0
        for (const unit of seg.items) {
          const moved = packed.items.find(u => u.items[0].copyId === unit.items[0].copyId)!
          if (moved.offset !== unit.offset) shifts++
        }
        if (!best || shifts < best.shifts ||
            (shifts === best.shifts && (packed.cost < best.travel || (packed.cost === best.travel && offset < best.offset)))) {
          best = { offset, shifts, travel: packed.cost }
        }
      }
      left += seg.items[i]?.width ?? 0
    }
  }
  return best ? { shelf, offset: best.offset, shifts: best.shifts } : undefined
}

export function suggestGroupIntactAlternatives(
  placements: DisplayPlacement[],
  bookIds: string[],
  preferredShelf: number,
  protection: ShelfProtection = emptyProtection,
  includePreferred = true,
  config: BookcaseConfig = defaultBookcaseConfig,
): GroupIntactAlternative[] {
  const uniqueIds = [...new Set(bookIds)]
  const selected = uniqueIds.map(id => placements.find(p => p.bookId === id))
  if (selected.length < 2 || selected.some(p => !p || !isShelved(p))) return []
  const shelved = selected as Placement[]
  if (shelved.some(p => p.locked || isShelfLocked(protection, p.shelf))) return []
  let base: Placement[]
  try {
    base = settleShelfRemoval(placements, uniqueIds, protection)
  } catch {
    return []
  }
  const movingUnits = groupMovingUnits(shelved)
  const shelfOrder = shelfNumbers(config)
    .filter(s => (includePreferred || s !== preferredShelf) && !isShelfLocked(protection, s))
    .sort((a, b) =>
      (a === preferredShelf ? -1 : b === preferredShelf ? 1 : 0) ||
      Math.abs(a - preferredShelf) - Math.abs(b - preferredShelf) || a - b,
    )
  const out: GroupIntactAlternative[] = []
  for (const shelf of shelfOrder) {
    const alt = bestIntactForShelf(placements, base, movingUnits, shelf, protection, config)
    if (!alt) continue
    try {
      const check = previewGroupMove(placements, uniqueIds, { shelf: alt.shelf, mode: 'position', offset: alt.offset }, protection, undefined, config)
      if (check.kind === 'ok' && !check.unchanged) out.push(alt)
    } catch {
      // Ignore positions rejected by finer checks.
    }
  }
  return out.sort((a, b) =>
    (a.shifts === 0 ? 0 : 1) - (b.shifts === 0 ? 0 : 1) ||
    a.shifts - b.shifts ||
    Math.abs(a.shelf - preferredShelf) - Math.abs(b.shelf - preferredShelf),
  )
}

function buildGroupSplitPlan(
  placements: DisplayPlacement[],
  base: Placement[],
  movingUnits: ShelfUnit[],
  sourceShelves: number[],
  preferredShelf: number,
  protection: ShelfProtection,
  config: BookcaseConfig,
  preferredOffset?: number,
): GroupSplitPlan | undefined {
  const sourceSet = new Set(sourceShelves)
  const otherUnlocked = shelfNumbers(config)
    .filter(s => s !== preferredShelf && !isShelfLocked(protection, s))
    .sort((a, b) =>
      Number(sourceSet.has(a)) - Number(sourceSet.has(b)) ||
      Number(a < preferredShelf) - Number(b < preferredShelf) ||
      Math.abs(a - preferredShelf) - Math.abs(b - preferredShelf) || a - b,
    )
  const shelfCandidates = [preferredShelf, ...otherUnlocked]

  let working = base.slice()
  let cursor = 0
  let totalShifts = 0
  const planSegments: GroupSurfaceSegment[] = []

  for (const s of shelfCandidates) {
    if (cursor >= movingUnits.length) break
    const row = shelfRow(working, s)
    const units = shelfUnits(row)
    const { locked, segments } = shelfSegments(units, s, protection, config)

    let bestChoice: {
      count: number
      seg: Segment
      fit: NonNullable<ReturnType<typeof fitSliceInSegment>>
    } | undefined

    for (const seg of segments) {
      const segFree = seg.end - seg.start - seg.used
      let maxCount = 0
      let sum = 0
      while (cursor + maxCount < movingUnits.length &&
          movingUnits[cursor + maxCount].height <= clearHeight(config, s) &&
          sum + movingUnits[cursor + maxCount].width <= segFree) {
        sum += movingUnits[cursor + maxCount].width
        maxCount++
      }
      if (maxCount === 0) continue
      const fit = fitSliceInSegment(
        seg,
        movingUnits.slice(cursor, cursor + maxCount),
        s,
        s === preferredShelf ? preferredOffset : undefined,
      )
      if (!fit) continue
      if (!bestChoice ||
          maxCount > bestChoice.count ||
          (maxCount === bestChoice.count && (
            fit.shifts < bestChoice.fit.shifts ||
            (fit.shifts === bestChoice.fit.shifts && fit.cost < bestChoice.fit.cost)
          ))) {
        bestChoice = { count: maxCount, seg, fit }
      }
    }

    if (!bestChoice) {
      if (s === preferredShelf) return undefined
      continue
    }

    const slice = movingUnits.slice(cursor, cursor + bestChoice.count)
    const sliceWidth = slice.reduce((sum, u) => sum + u.width, 0)
    const nextRow = [
      ...locked,
      ...segments.flatMap(seg => seg === bestChoice.seg ? bestChoice.fit.items : seg.items),
    ].flatMap(u => u.items).sort(rowOrder)
    working = [...working.filter(p => p.shelf !== s), ...nextRow]
    totalShifts += bestChoice.fit.shifts
    planSegments.push({
      surface: s,
      bookIds: slice.flatMap(u => u.items.map(p => p.bookId)),
      offset: bestChoice.fit.offset,
      width: sliceWidth,
    })
    cursor += bestChoice.count
  }

  let deskPlacement: DeskPlacement | undefined
  if (cursor === movingUnits.length - 1 && movingUnits[cursor].items.length === 1 &&
      !placements.some(p => !isShelved(p))) {
    const last = movingUnits[cursor].items[0]
    const { height, depth, thickness } = deskBook.limit
    if (last.dimensions.height <= height && last.dimensions.depth <= depth && last.dimensions.thickness <= thickness) {
      deskPlacement = {
        bookId: last.bookId,
        copyId: last.copyId,
        dimensions: last.dimensions,
        surface: 'desk',
        orientation: 'flat',
      }
      planSegments.push({ surface: 'desk', bookIds: [last.bookId] })
      cursor++
    }
  }

  if (cursor < movingUnits.length || planSegments.length < 2 || planSegments[0].surface !== preferredShelf) {
    return undefined
  }

  const destShelves = planSegments
    .map(seg => seg.surface)
    .filter((surface): surface is number => typeof surface === 'number')
  const affectedShelves = [...new Set([...sourceShelves, ...destShelves])].sort((a, b) => a - b)
  const affectedPlacements: DisplayPlacement[] = [
    ...affectedShelves.flatMap(s => shelfRow(working, s)),
    ...(deskPlacement ? [deskPlacement] : []),
  ]
  return {
    segments: planSegments,
    shelves: affectedShelves,
    placements: affectedPlacements,
    shifts: totalShifts,
  }
}

export function previewGroupMove(
  placements: DisplayPlacement[],
  bookIds: string[],
  target: GroupDestination,
  protection: ShelfProtection = emptyProtection,
  groups?: ShelfGroup[],
  config: BookcaseConfig = defaultBookcaseConfig,
): GroupMovePreview {
  const { shelf } = target
  const { width: shelfWidth } = config
  if (!shelfNumbers(config).includes(shelf)) {
    throw new PlacementConflict('Choose a shelf on the bookcase.')
  }
  const uniqueIds = [...new Set(bookIds)]
  if (uniqueIds.length < 2) {
    throw new PlacementConflict('Select at least two books to move together.')
  }
  const selected: Placement[] = []
  for (const id of uniqueIds) {
    const copy = placements.find(p => p.bookId === id)
    if (!copy || !isShelved(copy)) {
      throw new PlacementConflict('Select only shelved books to move together.')
    }
    selected.push(copy)
  }
  const sourceShelves = [...new Set(selected.map(p => p.shelf))].sort((a, b) => a - b)
  for (const sourceShelf of sourceShelves) {
    if (isShelfLocked(protection, sourceShelf)) {
      throw new PlacementConflict(`Shelf ${sourceShelf} is locked. Unlock it to move books on this shelf.`)
    }
  }
  if (selected.some(p => p.locked)) {
    throw new PlacementConflict('Unlock locked books in this selection before moving them together.')
  }
  if (isShelfLocked(protection, shelf)) {
    throw new PlacementConflict(`Shelf ${shelf} is locked. Unlock it to place books here, or choose another shelf.`)
  }

  const base = settleShelfRemoval(placements, uniqueIds, protection)
  const movingUnits = groupMovingUnits(selected)
  const tallest = Math.max(...movingUnits.map(u => u.height))
  if (tallest > clearHeight(config, shelf)) {
    throw new PlacementConflict(
      `This group stands ${tallest} mm tall, but shelf ${shelf} clears ${clearHeight(config, shelf)} mm.`)
  }
  const orderedBookIds = movingUnits.flatMap(u => u.items.map(p => p.bookId))
  const totalWidth = movingUnits.reduce((sum, u) => sum + u.width, 0)
  const rowBase = shelfRow(base, shelf)
  const units = shelfUnits(rowBase)
  const { locked, segments } = shelfSegments(units, shelf, protection, config)
  const maxSegmentFree = segments.reduce((max, seg) => Math.max(max, seg.end - seg.start - seg.used), 0)

  if (totalWidth > maxSegmentFree) {
    const reason = totalWidth > shelfWidth
      ? `This group needs ${totalWidth} mm, wider than a ${shelfWidth} mm shelf.`
      : maxSegmentFree === 0
        ? `Shelf ${shelf} has no contiguous unlocked space left for this ${totalWidth} mm group.`
        : `Shelf ${shelf} only has ${maxSegmentFree} mm of open space, too narrow for this ${totalWidth} mm group.`
    const intact = suggestGroupIntactAlternatives(placements, uniqueIds, shelf, protection, false, config)
    const split = buildGroupSplitPlan(
      placements,
      base,
      movingUnits,
      sourceShelves,
      shelf,
      protection,
      config,
      target.mode === 'position' ? target.offset : undefined,
    )
    const splitsGroups = split
      ? (() => {
        const affectedSet = new Set(split.shelves)
        const usesDesk = split.placements.some(p => !isShelved(p))
        const fullAfter = [
          ...placements.filter(p => (isShelved(p) ? !affectedSet.has(p.shelf) : !usesDesk)),
          ...split.placements,
        ]
        return splitSavedGroups(placements, fullAfter, orderedBookIds, groups)
      })()
      : []
    return {
      kind: 'split-required',
      shelf,
      orderedBookIds,
      totalWidth,
      availableWidth: maxSegmentFree,
      reason,
      intact,
      split,
      ...(splitsGroups.length ? { splitsGroups } : {}),
    }
  }

  let bestSegment: Segment | undefined
  let bestItems: ShelfUnit[] | undefined
  let least = Infinity

  function consider(seg: Segment, i: number, startOffset: number) {
    const packed = packBlockInSegment(seg, i, startOffset, movingUnits, shelf)
    if (packed.cost < least) {
      least = packed.cost
      bestSegment = seg
      bestItems = packed.items
    }
  }

  if (target.mode === 'position') {
    const { offset } = target
    if (!Number.isInteger(offset) || offset < 0 || offset > shelfWidth - totalWidth) {
      throw new PlacementConflict(`Enter a whole number from 0 to ${shelfWidth - totalWidth} mm.`)
    }
    const gap = gapAt(protection, { shelf, offset }, totalWidth)
    if (gap) throw new PlacementConflict(reservedMessage(gap))
    if (dividerAt(config, shelf, offset, totalWidth)) throw new PlacementConflict(dividerMessage)
    if (locked.some(u => u.offset < offset + totalWidth && u.offset + u.width > offset)) {
      throw new PlacementConflict('A locked book occupies this position. Unlock it or choose another position.')
    }
    const seg = segments.find(s => offset >= s.start && offset + totalWidth <= s.end)
    if (!seg || seg.used + totalWidth > seg.end - seg.start) {
      throw new PlacementConflict('Protected books or reserved space leave no room here. Try another position.')
    }
    let leftWidth = 0
    for (let i = 0; i <= seg.items.length; i++) {
      const min = seg.start + leftWidth
      const max = min + (seg.end - seg.start) - (seg.used + totalWidth)
      leftWidth += seg.items[i]?.width ?? 0
      if (offset >= min && offset <= max) consider(seg, i, offset)
    }
    if (!bestItems) {
      throw new PlacementConflict('No room at this offset. Snap beside a book or try another position.')
    }
  } else if (target.mode === 'snap') {
    const anchor = units.find(u => u.items.some(p => p.copyId === target.neighbor))
    if (!anchor) throw new PlacementConflict('That neighbor is no longer on this shelf.')
    const before = target.side === 'before'
    if (anchor.locked) {
      const offset = before ? anchor.offset - totalWidth : anchor.offset + anchor.width
      const seg = segments.find(s =>
        before ? s.end === anchor.offset : s.start === anchor.offset + anchor.width,
      )
      if (!seg || offset < seg.start || offset + totalWidth > seg.end || seg.used + totalWidth > seg.end - seg.start) {
        throw new PlacementConflict(`No room ${target.side} this locked book. Try another position.`)
      }
      consider(seg, before ? seg.items.length : 0, offset)
      if (!bestItems) throw new PlacementConflict(`No room ${target.side} this locked book. Try another position.`)
    } else {
      const seg = segments.find(s => s.items.includes(anchor))!
      if (seg.used + totalWidth > seg.end - seg.start) {
        throw new PlacementConflict('Protected space or a locked book leaves no room beside this book. Try another position.')
      }
      const anchorIndex = seg.items.indexOf(anchor)
      const i = before ? anchorIndex : anchorIndex + 1
      const leftWidth = seg.items.slice(0, i).reduce((sum, u) => sum + u.width, 0)
      const min = seg.start + leftWidth
      const max = min + (seg.end - seg.start) - (seg.used + totalWidth)
      const flush = before ? anchor.offset - totalWidth : anchor.offset + anchor.width
      for (let shift = 0; shift <= totalWidth; shift++) {
        const offset = flush + (before ? shift : -shift)
        if (offset >= min && offset <= max) consider(seg, i, offset)
      }
      if (!bestItems) {
        throw new PlacementConflict('Protected space or a locked book leaves no room beside this book. Try another position.')
      }
    }
  } else {
    const fitting = segments.filter(s => s.end - s.start - s.used >= totalWidth)
    if (target.alignment === 'left') {
      const seg = fitting[0]
      consider(seg, 0, seg.start)
    } else if (target.alignment === 'right') {
      const seg = fitting.at(-1)!
      consider(seg, seg.items.length, seg.end - totalWidth)
    } else if (target.alignment === 'center') {
      const ideal = Math.round((shelfWidth - totalWidth) / 2)
      let bestDist = Infinity
      for (const seg of fitting) {
        let leftWidth = 0
        for (let i = 0; i <= seg.items.length; i++) {
          const min = seg.start + leftWidth
          const max = min + (seg.end - seg.start) - (seg.used + totalWidth)
          leftWidth += seg.items[i]?.width ?? 0
          const offset = Math.max(min, Math.min(max, ideal))
          const dist = Math.abs(offset - ideal)
          const packed = packBlockInSegment(seg, i, offset, movingUnits, shelf)
          if (dist < bestDist || (dist === bestDist && packed.cost < least)) {
            bestDist = dist
            least = packed.cost
            bestSegment = seg
            bestItems = packed.items
          }
        }
      }
    } else {
      if (movingUnits.length < 2) {
        throw new PlacementConflict('Select at least two separate shelf positions to distribute across a shelf.')
      }
      const seg = fitting.reduce((bestSeg, candidate) => {
        const bestFree = bestSeg.end - bestSeg.start - bestSeg.used
        const candFree = candidate.end - candidate.start - candidate.used
        return candFree > bestFree || (candFree === bestFree && candidate.end - candidate.start > bestSeg.end - bestSeg.start)
          ? candidate
          : bestSeg
      })
      bestSegment = seg
      bestItems = distributeBlockInSegment(seg, movingUnits, shelf)
    }
  }

  const destRow = [
    ...locked,
    ...segments.flatMap(seg => seg === bestSegment ? bestItems! : seg.items),
  ].flatMap(u => u.items).sort(rowOrder)
  const affectedShelves = [...new Set([...sourceShelves, shelf])].sort((a, b) => a - b)
  const before = affectedShelves.flatMap(s => shelfRow(placements, s))
  const after = affectedShelves.flatMap(s => s === shelf ? destRow : shelfRow(base, s))
  const unchanged = before.length === after.length && before.every((prev, index) => {
    const next = after[index]
    return prev.copyId === next.copyId && prev.shelf === next.shelf && prev.offset === next.offset &&
      prev.orientation === next.orientation && (prev.elevation ?? 0) === (next.elevation ?? 0)
  })
  const movedSet = new Set(orderedBookIds)
  const placedMoving = destRow.filter(p => movedSet.has(p.bookId))
  const affectedSet = new Set(affectedShelves)
  const fullAfter = [...placements.filter(p => !isShelved(p) || !affectedSet.has(p.shelf)), ...after]
  const splitsGroups = splitSavedGroups(placements, fullAfter, orderedBookIds, groups)
  return {
    kind: 'ok',
    shelf,
    shelves: affectedShelves,
    orderedBookIds,
    totalWidth,
    startOffset: Math.min(...placedMoving.map(p => p.offset)),
    endOffset: Math.max(...placedMoving.map(p => p.offset + occupiedWidth(p))),
    row: destRow,
    after,
    unchanged,
    ...(splitsGroups.length ? { splitsGroups } : {}),
  }
}

export type ResizeShift = {
  bookId: string
  copyId: string
  kind: 'offset' | 'elevation'
  shelf: number
  from: number
  to: number
}

export type ResizePreview = {
  bookId: string
  copyId: string
  surface: number | 'desk'
  orientation: ShelfOrientation | 'flat'
  fromDimensions: Dimensions
  toDimensions: Dimensions
  unchanged: boolean
  clearance: ClearanceFeedback
  row: Placement[]
  after: DisplayPlacement[]
  shifts: ResizeShift[]
  problem?: string
  alternatives: PlacementAlternative[]
}

function packUnitIntoSegment(
  seg: Segment,
  insertIndex: number,
  unit: ShelfUnit,
  preferredOffset: number,
): { offset: number; items: ShelfUnit[] } | undefined {
  const leftWidth = seg.items.slice(0, insertIndex).reduce((sum, u) => sum + u.width, 0)
  const min = seg.start + leftWidth
  const max = min + (seg.end - seg.start) - (seg.used + unit.width)
  if (max < min) return undefined

  let bestOffset = min
  let bestItems: ShelfUnit[] = []
  let bestCost = Infinity
  let bestSelfDist = Infinity

  for (let offset = min; offset <= max; offset++) {
    const next = seg.items.slice()
    let cost = 0
    let edge = offset
    for (let j = insertIndex - 1; j >= 0; j--) {
      const u = seg.items[j]
      edge = Math.min(u.offset, edge - u.width)
      cost += u.offset - edge
      next[j] = shiftUnit(u, edge)
    }
    edge = offset + unit.width
    for (let j = insertIndex; j < seg.items.length; j++) {
      const u = seg.items[j]
      const start = Math.max(u.offset, edge)
      cost += start - u.offset
      next[j] = shiftUnit(u, start)
      edge = start + u.width
    }
    const selfDist = Math.abs(offset - preferredOffset)
    if (cost < bestCost || (cost === bestCost && (selfDist < bestSelfDist || (selfDist === bestSelfDist && offset < bestOffset)))) {
      bestCost = cost
      bestSelfDist = selfDist
      bestOffset = offset
      next.splice(insertIndex, 0, shiftUnit(unit, offset))
      bestItems = next
    }
  }
  return { offset: bestOffset, items: bestItems }
}

/**
 * Preview changing a placed copy's display dimensions without committing.
 * Keeps neighbors stationary whenever free shelf space absorbs the change,
 * otherwise calculates the minimal neighbor shift or stack settling inside unlocked bounds.
 */
export function previewResize(
  placements: DisplayPlacement[],
  bookId: string,
  nextDimensions: Dimensions,
  protection: ShelfProtection = emptyProtection,
  config: BookcaseConfig = defaultBookcaseConfig,
): ResizePreview {
  if (!isValidDimensions(nextDimensions)) {
    throw new PlacementConflict(
      `Enter whole millimetres: thickness ${dimensionLimits.thickness.min}–${dimensionLimits.thickness.max}, ` +
      `height ${dimensionLimits.height.min}–${dimensionLimits.height.max}, depth ${dimensionLimits.depth.min}–${dimensionLimits.depth.max}.`,
    )
  }
  const current = placements.find(p => p.bookId === bookId)
  if (!current) {
    throw new PlacementConflict('Place this book before resizing its shelf footprint.')
  }
  const toDimensions = { ...nextDimensions }
  const unchanged = sameDimensions(current.dimensions, toDimensions)

  if (!isShelved(current)) {
    const { limit } = deskBook
    const clearance: ClearanceFeedback = {
      width: toDimensions.thickness,
      shelfWidth: limit.thickness,
      height: toDimensions.height,
      shelfHeight: limit.height,
      depth: toDimensions.depth,
      shelfDepth: limit.depth,
      overhang: 0,
      maxOverhang: 0,
      elevation: 0,
      widthFits: toDimensions.thickness <= limit.thickness,
      heightFits: toDimensions.height <= limit.height,
      depthFits: toDimensions.depth <= limit.depth,
    }
    const fitsDesk = clearance.widthFits && clearance.heightFits && clearance.depthFits
    if (!fitsDesk) {
      return {
        bookId,
        copyId: current.copyId,
        surface: 'desk',
        orientation: 'flat',
        fromDimensions: current.dimensions,
        toDimensions,
        unchanged,
        clearance,
        row: [],
        after: [current],
        shifts: [],
        problem: `The reading desk fits up to ${limit.thickness} × ${limit.height} × ${limit.depth} mm.`,
        alternatives: suggestAlternatives(
          placements.filter(p => p.bookId !== bookId),
          bookId,
          1,
          protection,
          undefined,
          'upright',
          toDimensions,
          config,
        ),
      }
    }
    return {
      bookId,
      copyId: current.copyId,
      surface: 'desk',
      orientation: 'flat',
      fromDimensions: current.dimensions,
      toDimensions,
      unchanged,
      clearance,
      row: [],
      after: unchanged ? [current] : [{ ...current, dimensions: toDimensions }],
      shifts: [],
      alternatives: [],
    }
  }

  const shelf = current.shelf
  const { width: shelfWidth, depth: shelfDepth } = config
  const shelfHeight = clearHeight(config, shelf)
  const beforeRow = shelfRow(placements, shelf)
  const fp = footprint(toDimensions, current.orientation, shelfDepth)
  const label = orientationLabel(current.orientation).toLowerCase()

  const stackMembers = current.orientation === 'stacked'
    ? beforeRow.filter(p => p.orientation === 'stacked' && p.offset === current.offset)
    : []
  let stackHeight = fp.height
  let stackWidth = fp.width
  let newElevation = 0
  let lockedUpper = false
  const nextStack: Placement[] = []
  if (current.orientation === 'stacked') {
    let cursorElevation = 0
    stackWidth = 0
    for (const member of stackMembers) {
      const updated = member.copyId === current.copyId
        ? { ...member, dimensions: toDimensions }
        : { ...member }
      if (member.copyId !== current.copyId && (member.elevation ?? 0) !== cursorElevation && member.locked) {
        lockedUpper = true
      }
      const { elevation: _, ...rest } = updated
      nextStack.push(cursorElevation ? { ...rest, elevation: cursorElevation } : rest)
      if (member.copyId === current.copyId) newElevation = cursorElevation
      cursorElevation += occupiedHeight(updated)
      stackWidth = Math.max(stackWidth, occupiedWidth(updated))
    }
    stackHeight = cursorElevation
  }

  const clearance: ClearanceFeedback = {
    width: stackWidth,
    shelfWidth,
    height: stackHeight,
    shelfHeight,
    depth: fp.depth,
    shelfDepth,
    overhang: fp.overhang,
    maxOverhang: maxDepthOverhang,
    elevation: newElevation,
    ...(current.orientation === 'stacked' ? { stackCount: stackMembers.length } : {}),
    widthFits: stackWidth <= shelfWidth,
    heightFits: stackHeight <= shelfHeight,
    depthFits: fp.depth <= shelfDepth + maxDepthOverhang,
  }

  if (unchanged) {
    return {
      bookId,
      copyId: current.copyId,
      surface: shelf,
      orientation: current.orientation,
      fromDimensions: current.dimensions,
      toDimensions,
      unchanged: true,
      clearance,
      row: beforeRow,
      after: beforeRow,
      shifts: [],
      alternatives: [],
    }
  }

  const fail = (problem: string, includeAlternatives = false): ResizePreview => ({
    bookId,
    copyId: current.copyId,
    surface: shelf,
    orientation: current.orientation,
    fromDimensions: current.dimensions,
    toDimensions,
    unchanged: false,
    clearance,
    row: beforeRow,
    after: beforeRow,
    shifts: [],
    problem,
    alternatives: includeAlternatives
      ? suggestAlternatives(
        placements.map(p => (p.copyId === current.copyId ? { ...p, dimensions: toDimensions } : p)),
        bookId,
        shelf,
        protection,
        current.offset,
        current.orientation,
        undefined,
        config,
      )
      : [],
  })

  if (isShelfLocked(protection, shelf)) {
    return fail(`Shelf ${shelf} is locked. Unlock it before resizing books on this shelf.`)
  }
  if (current.locked) {
    return fail('This book is locked. Unlock it before resizing.')
  }
  if (fp.depth > shelfDepth + maxDepthOverhang) {
    return fail(
      `A ${label} copy is ${fp.depth} mm deep, more than the ${shelfDepth} mm shelf plus ${maxDepthOverhang} mm overhang.`,
      true,
    )
  }
  if (fp.width > shelfWidth) {
    return fail(`A ${label} copy is ${fp.width} mm wide, wider than the ${shelfWidth} mm shelf.`, true)
  }
  if (current.orientation !== 'stacked' && fp.height > shelfHeight) {
    return fail(`A ${label} copy stands ${fp.height} mm tall, but the shelf clears ${shelfHeight} mm.`, true)
  }

  let afterRow: Placement[]
  if (current.orientation === 'stacked') {
    if (lockedUpper) {
      return fail('Unlock the locked book resting above this volume before changing its stacked thickness.')
    }
    if (stackHeight > shelfHeight) {
      return fail(`Resizing makes this stack ${stackHeight} mm tall, but the shelf clears ${shelfHeight} mm.`, true)
    }
    const oldStackWidth = Math.max(...stackMembers.map(occupiedWidth))
    const stackSet = new Set(stackMembers.map(p => p.copyId))
    const others = beforeRow.filter(p => !stackSet.has(p.copyId))
    const otherUnits = shelfUnits(others)
    const fitsInPlace =
      stackWidth <= oldStackWidth ||
      (current.offset + stackWidth <= shelfWidth &&
        !gapAt(protection, { shelf, offset: current.offset }, stackWidth) &&
        !dividerAt(config, shelf, current.offset, stackWidth) &&
        !otherUnits.some(u => u.offset < current.offset + stackWidth && u.offset + u.width > current.offset))

    if (fitsInPlace) {
      afterRow = [...others, ...nextStack].sort(rowOrder)
    } else {
      if (stackMembers.some(member => member.locked)) {
        return fail('Unlock the locked book in this stack before widening it into neighboring space.')
      }
      const { locked, segments } = shelfSegments(otherUnits, shelf, protection, config)
      const seg = segments.find(s => current.offset >= s.start && current.offset + oldStackWidth <= s.end)
      if (!seg || seg.used + stackWidth > seg.end - seg.start) {
        return fail('Protected books or reserved space leave no room to widen this stack here.', true)
      }
      const insertIndex = seg.items.filter(u => u.offset < current.offset).length
      const unit: ShelfUnit = {
        offset: current.offset,
        width: stackWidth,
        height: stackHeight,
        locked: false,
        items: nextStack,
      }
      const packed = packUnitIntoSegment(seg, insertIndex, unit, current.offset)
      if (!packed) {
        return fail('Protected books or reserved space leave no room to widen this stack here.', true)
      }
      afterRow = [
        ...locked,
        ...segments.flatMap(s => (s === seg ? packed.items : s.items)),
      ].flatMap(u => u.items).sort(rowOrder)
    }
  } else {
    const oldWidth = occupiedWidth(current)
    const others = beforeRow.filter(p => p.copyId !== current.copyId)
    const otherUnits = shelfUnits(others)
    const fitsInPlace =
      current.offset + fp.width <= shelfWidth &&
      !gapAt(protection, { shelf, offset: current.offset }, fp.width) &&
      !dividerAt(config, shelf, current.offset, fp.width) &&
      !otherUnits.some(u => u.offset < current.offset + fp.width && u.offset + u.width > current.offset)

    if (fitsInPlace) {
      afterRow = [...others, { ...current, dimensions: toDimensions }].sort(rowOrder)
    } else {
      const { locked, segments } = shelfSegments(otherUnits, shelf, protection, config)
      const seg = segments.find(s => current.offset >= s.start && current.offset + oldWidth <= s.end)
      if (!seg || seg.used + fp.width > seg.end - seg.start) {
        const message = otherUnits.reduce((sum, u) => sum + u.width, fp.width) > shelfWidth
          ? 'This shelf does not have enough room for the resized book.'
          : 'Protected books or reserved space leave no room to resize here.'
        return fail(message, true)
      }
      const insertIndex = seg.items.filter(u => u.offset < current.offset).length
      const unit: ShelfUnit = {
        offset: current.offset,
        width: fp.width,
        height: fp.height,
        locked: false,
        items: [{ ...current, dimensions: toDimensions }],
      }
      const packed = packUnitIntoSegment(seg, insertIndex, unit, current.offset)
      if (!packed) {
        return fail('Protected books or reserved space leave no room to resize here.', true)
      }
      afterRow = [
        ...locked,
        ...segments.flatMap(s => (s === seg ? packed.items : s.items)),
      ].flatMap(u => u.items).sort(rowOrder)
    }
  }

  const shifts: ResizeShift[] = []
  for (const prev of beforeRow) {
    if (prev.copyId === current.copyId) continue
    const next = afterRow.find(p => p.copyId === prev.copyId)
    if (!next) continue
    if (next.offset !== prev.offset) {
      shifts.push({ bookId: prev.bookId, copyId: prev.copyId, kind: 'offset', shelf, from: prev.offset, to: next.offset })
    }
    if ((next.elevation ?? 0) !== (prev.elevation ?? 0)) {
      shifts.push({
        bookId: prev.bookId,
        copyId: prev.copyId,
        kind: 'elevation',
        shelf,
        from: prev.elevation ?? 0,
        to: next.elevation ?? 0,
      })
    }
  }

  return {
    bookId,
    copyId: current.copyId,
    surface: shelf,
    orientation: current.orientation,
    fromDimensions: current.dimensions,
    toDimensions,
    unchanged: false,
    clearance,
    row: afterRow,
    after: afterRow,
    shifts,
    alternatives: [],
  }
}

export type GroupHeightConflict = {
  bookId: string
  copyId: string
  shelf: number
  reason: string
  kind: 'shelf-locked' | 'book-locked' | 'height-limit' | 'width-limit' | 'depth-limit' | 'space'
}

export type GroupHeightChange = {
  bookId: string
  copyId: string
  shelf: number
  fromHeight: number
  toHeight: number
  fromWidth: number
  toWidth: number
}

export type GroupHeightPreview = {
  targetHeight: number
  orderedBookIds: string[]
  shelves: number[]
  unchanged: boolean
  changes: GroupHeightChange[]
  conflicts: GroupHeightConflict[]
  shifts: ResizeShift[]
  after: DisplayPlacement[]
  rows: Record<number, Placement[]>
}

function heightConflictKind(
  copy: Placement,
  resize: ResizePreview,
  protection: ShelfProtection,
): GroupHeightConflict['kind'] {
  if (isShelfLocked(protection, copy.shelf)) return 'shelf-locked'
  if (copy.locked) return 'book-locked'
  if (!resize.clearance.depthFits) return 'depth-limit'
  if (!resize.clearance.widthFits) return 'width-limit'
  if (!resize.clearance.heightFits) return 'height-limit'
  return /locked book (resting|in this stack)/.test(resize.problem ?? '') ? 'book-locked' : 'space'
}

/**
 * Preview giving several shelved copies one height. Never mutates `placements`;
 * every conflicting copy is reported, and a shelf with any conflict keeps its saved row.
 */
export function previewGroupHeight(
  placements: DisplayPlacement[],
  bookIds: string[],
  targetHeight: number,
  protection: ShelfProtection = emptyProtection,
  config: BookcaseConfig = defaultBookcaseConfig,
): GroupHeightPreview {
  const { min, max } = dimensionLimits.height
  if (!Number.isInteger(targetHeight) || targetHeight < min || targetHeight > max) {
    throw new PlacementConflict(`Enter a whole height from ${min} to ${max} mm.`)
  }
  const selected = [...new Set(bookIds)].map(id => placements.find(p => p.bookId === id))
  if (selected.length < 2 || selected.some(p => !p || !isShelved(p))) {
    throw new PlacementConflict('Choose at least two shelved books to match heights.')
  }
  const ordered = (selected as Placement[]).sort(groupOrder)
  const changing = ordered.filter(p => p.dimensions.height !== targetHeight)
  const affected = [...new Set(changing.map(p => p.shelf))].sort((a, b) => a - b)
  const conflicts: GroupHeightConflict[] = []
  const shifts: ResizeShift[] = []
  const rows: Record<number, Placement[]> = {}
  for (const shelf of affected) {
    const before = shelfRow(placements, shelf)
    let row = before
    let blocked = false
    // Shorter copies go first, so the room they free is available to the ones that grow.
    const members = changing.filter(p => p.shelf === shelf)
      .sort((a, b) => Number(a.dimensions.height < targetHeight) - Number(b.dimensions.height < targetHeight))
    for (const member of members) {
      const copy = row.find(p => p.copyId === member.copyId)!
      const resize = previewResize(row, copy.bookId, { ...copy.dimensions, height: targetHeight }, protection, config)
      if (resize.problem) {
        blocked = true
        conflicts.push({
          bookId: copy.bookId, copyId: copy.copyId, shelf, reason: resize.problem,
          kind: heightConflictKind(copy, resize, protection),
        })
      } else row = resize.row
    }
    rows[shelf] = blocked ? before : row
    for (const was of before) {
      const now = rows[shelf].find(p => p.copyId === was.copyId)!
      const base = { bookId: was.bookId, copyId: was.copyId, shelf }
      if (now.offset !== was.offset) shifts.push({ ...base, kind: 'offset', from: was.offset, to: now.offset })
      if ((now.elevation ?? 0) !== (was.elevation ?? 0)) {
        shifts.push({ ...base, kind: 'elevation', from: was.elevation ?? 0, to: now.elevation ?? 0 })
      }
    }
  }
  const order = ordered.map(p => p.copyId)
  conflicts.sort((a, b) => order.indexOf(a.copyId) - order.indexOf(b.copyId))
  const byCopy = new Map(Object.values(rows).flat().map(p => [p.copyId, p]))
  return {
    targetHeight,
    orderedBookIds: ordered.map(p => p.bookId),
    shelves: affected,
    unchanged: !changing.length,
    changes: changing.map(copy => ({
      bookId: copy.bookId,
      copyId: copy.copyId,
      shelf: copy.shelf,
      fromHeight: copy.dimensions.height,
      toHeight: targetHeight,
      fromWidth: occupiedWidth(copy),
      toWidth: occupiedWidth({ ...copy, dimensions: { ...copy.dimensions, height: targetHeight } }),
    })),
    conflicts,
    shifts,
    after: placements.map(p => byCopy.get(p.copyId) ?? p),
    rows,
  }
}

// A version 1 guest library has one display size, millimetre offsets and one desk.
// Shelved copies may stand, lean, face out, angle, or stack in contiguous columns.
export function validateArrangement(
  placements: DisplayPlacement[],
  bookIds: Set<string>,
  protection?: ShelfProtection,
  groups?: ShelfGroup[],
  /** Bookcases that exist; when given, every copy, lock and gap must belong to one of them. */
  bookcases?: Bookcase[],
  /** Size assumed for a bookcase that isn't listed. */
  unlisted: BookcaseConfig = defaultBookcaseConfig,
) {
  const cases = bookcases && new Set(bookcases.map(entry => entry.id))
  const configs = new Map(bookcases?.map(entry => [entry.id, resolveBookcaseConfig(entry)]))
  const configFor = (item: { caseId?: string }) => configs.get(placementCaseId(item)) ?? unlisted
  const validCase = (item: { caseId?: string }) =>
    (!('caseId' in item) || (typeof item.caseId === 'string' && !!item.caseId &&
      item.caseId.trim() === item.caseId && item.caseId !== DEFAULT_BOOKCASE_ID)) &&
    (!cases || cases.has(placementCaseId(item)))
  const placed = new Set<string>()
  const copies = new Set<string>()
  const accepted: DisplayPlacement[] = []
  for (const copy of placements) {
    const { bookId, copyId, dimensions } = copy
    if (!bookIds.has(bookId) || placed.has(bookId) || copies.has(copyId) ||
        typeof copyId !== 'string' || !copyId.trim() ||
        !isValidDimensions(dimensions)) {
      throw new PlacementConflict('Invalid displayed copy.')
    }
    if (isShelved(copy)) {
      if (!validCase(copy)) throw new PlacementConflict('Invalid bookcase for a displayed copy.')
      if ('locked' in copy && copy.locked !== true) throw new PlacementConflict('Invalid book lock.')
      if ('surface' in copy || !shelfOrientations.includes(copy.orientation) ||
          !shelfNumbers(configFor(copy)).includes(copy.shelf) ||
          !Number.isInteger(copy.offset) || copy.offset < 0) throw new PlacementConflict('Invalid shelf position.')
      if ('elevation' in copy && (copy.orientation !== 'stacked' ||
          !Number.isInteger(copy.elevation) || copy.elevation! <= 0)) {
        throw new PlacementConflict('Invalid stack elevation.')
      }
      const config = configFor(copy)
      const fp = footprint(dimensions, copy.orientation, config.depth)
      if (copy.offset + fp.width > config.width || fp.height > clearHeight(config, copy.shelf) ||
          fp.depth > config.depth + maxDepthOverhang || dividerAt(config, copy.shelf, copy.offset, fp.width)) {
        throw new PlacementConflict('Invalid shelf position.')
      }
      if (accepted.some(other => isShelved(other) && other.shelf === copy.shelf &&
          placementCaseId(other) === placementCaseId(copy) &&
          other.offset < copy.offset + fp.width && other.offset + occupiedWidth(other) > copy.offset &&
          !(other.orientation === 'stacked' && copy.orientation === 'stacked' && other.offset === copy.offset))) {
        throw new PlacementConflict('Invalid shelf position.')
      }
    } else if (copy.orientation !== 'flat' || copy.surface !== 'desk' ||
        'shelf' in copy || 'offset' in copy || 'locked' in copy || 'elevation' in copy || 'caseId' in copy ||
        dimensions.height > deskBook.limit.height || dimensions.depth > deskBook.limit.depth ||
        dimensions.thickness > deskBook.limit.thickness ||
        accepted.some(p => !isShelved(p))) {
      throw new PlacementConflict('Invalid desk position.')
    }
    placed.add(bookId)
    copies.add(copyId)
    accepted.push(copy)
  }

  // Every stack is a contiguous column from the shelf: 0, h₀, h₀ + h₁, … within the clearance.
  const stacks = new Map<string, Placement[]>()
  for (const copy of accepted.filter(isShelved).filter(p => p.orientation === 'stacked')) {
    const key = `${placementCaseId(copy)}:${copy.shelf}:${copy.offset}`
    stacks.set(key, [...(stacks.get(key) ?? []), copy])
  }
  for (const stack of stacks.values()) {
    let elevation = 0
    for (const copy of stack.sort(rowOrder)) {
      if ((copy.elevation ?? 0) !== elevation) throw new PlacementConflict('Invalid stack elevation.')
      elevation += occupiedHeight(copy)
    }
    if (elevation > clearHeight(configFor(stack[0]), stack[0].shelf)) throw new PlacementConflict('Invalid stack height.')
  }

  if (protection !== undefined) {
    if (!protection || typeof protection !== 'object' ||
        !Array.isArray(protection.lockedShelves) || !Array.isArray(protection.reservedGaps) ||
        (!protection.lockedShelves.length && !protection.reservedGaps.length && !protection.lockedByCase)) {
      throw new PlacementConflict('Invalid shelf protection.')
    }
    const { lockedByCase } = protection
    if (lockedByCase !== undefined && (!lockedByCase || typeof lockedByCase !== 'object' || Array.isArray(lockedByCase) ||
        !Object.keys(lockedByCase).length ||
        Object.entries(lockedByCase).some(([caseId, list]) => !validCase({ caseId }) || !Array.isArray(list) || !list.length))) {
      throw new PlacementConflict('Invalid bookcase locks.')
    }
    if (cases && protection.lockedShelves.length && !validCase({})) throw new PlacementConflict('Invalid bookcase locks.')
    for (const [caseId, locked] of [[DEFAULT_BOOKCASE_ID, protection.lockedShelves] as const, ...Object.entries(lockedByCase ?? {})]) {
      if (new Set(locked).size !== locked.length || locked.some(s => !shelfNumbers(configFor({ caseId })).includes(s))) {
        throw new PlacementConflict('Invalid locked shelf.')
      }
    }
    const gapIds = new Set<string>()
    const seenGaps: ReservedGap[] = []
    for (const gap of protection.reservedGaps) {
      if (!gap || typeof gap !== 'object' || typeof gap.id !== 'string' || !gap.id.trim() ||
          gap.id.trim() !== gap.id || gapIds.has(gap.id) ||
          !shelfNumbers(configFor(gap)).includes(gap.shelf) || !validCase(gap) ||
          !Number.isInteger(gap.width) || gap.width < 1 ||
          !Number.isInteger(gap.offset) || gap.offset < 0 || gap.offset + gap.width > configFor(gap).width ||
          dividerAt(configFor(gap), gap.shelf, gap.offset, gap.width)) {
        throw new PlacementConflict('Invalid reserved gap.')
      }
      if ('label' in gap && gap.label !== undefined &&
          (typeof gap.label !== 'string' || !gap.label.trim() || gap.label.trim() !== gap.label)) {
        throw new PlacementConflict('Invalid reserved gap label.')
      }
      if (accepted.some(p => isShelved(p) && p.shelf === gap.shelf && placementCaseId(p) === placementCaseId(gap) &&
          p.offset < gap.offset + gap.width && p.offset + occupiedWidth(p) > gap.offset)) {
        throw new PlacementConflict('Reserved gap overlaps a placed book.')
      }
      if (seenGaps.some(other => other.shelf === gap.shelf && placementCaseId(other) === placementCaseId(gap) &&
          other.offset < gap.offset + gap.width && other.offset + other.width > gap.offset)) {
        throw new PlacementConflict('Reserved gaps cannot overlap.')
      }
      gapIds.add(gap.id)
      seenGaps.push(gap)
    }
  }

  if (groups !== undefined) {
    if (!Array.isArray(groups) || !groups.length) {
      throw new PlacementConflict('Invalid shelf groups.')
    }
    const shelvedCopies = new Set(accepted.filter(isShelved).map(p => p.copyId))
    const groupIds = new Set<string>()
    const seenCopies = new Set<string>()
    for (const group of groups) {
      if (!group || typeof group !== 'object' || typeof group.id !== 'string' || !group.id.trim() ||
          group.id.trim() !== group.id || groupIds.has(group.id) ||
          !Array.isArray(group.copyIds) || group.copyIds.length < 2) {
        throw new PlacementConflict('Invalid shelf group.')
      }
      if ('name' in group && group.name !== undefined &&
          (typeof group.name !== 'string' || !group.name.trim() || group.name.trim() !== group.name)) {
        throw new PlacementConflict('Invalid shelf group name.')
      }
      for (const copyId of group.copyIds) {
        if (typeof copyId !== 'string' || !shelvedCopies.has(copyId) || seenCopies.has(copyId)) {
          throw new PlacementConflict('Invalid shelf group member.')
        }
        seenCopies.add(copyId)
      }
      groupIds.add(group.id)
    }
  }
}
