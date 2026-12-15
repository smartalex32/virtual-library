import { deskBook } from './scene/layout'

// Dimensions and offsets in millimetres. Without physical measurements, each
// upright copy uses the same fallback size, with ten quick placement guides per shelf.
export type Dimensions = { thickness: number; height: number; depth: number }
const size: Dimensions = { thickness: 30, height: 220, depth: 150 }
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
}

export type ShelfProtection = {
  lockedShelves: number[]
  reservedGaps: ReservedGap[]
}

export type PlacementAlternative =
  | { kind: 'shelf'; position: Position; shifts: number }
  | { kind: 'desk' }

export const emptyProtection: ShelfProtection = { lockedShelves: [], reservedGaps: [] }

export function isShelved(copy: DisplayPlacement): copy is Placement {
  return copy.orientation !== 'flat'
}

const orientationLabels: Record<ShelfOrientation, string> = {
  upright: 'Upright', leaning: 'Leaning', 'face-out': 'Face-out', angled: 'Angled', stacked: 'Stacked',
}

export function orientationLabel(orientation: ShelfOrientation) {
  return orientationLabels[orientation]
}

export type Footprint = { width: number; height: number; depth: number; overhang: number }

/** Space a copy takes along the shelf, up toward the next shelf and back from the front, in mm. */
export function footprint(dimensions: Dimensions, orientation: ShelfOrientation): Footprint {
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
  return { ...box, overhang: Math.max(0, box.depth - shelfDepth) }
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

export function hasOpenQuickSlot(
  placements: DisplayPlacement[],
  protection: ShelfProtection | undefined,
  position: Position,
): boolean {
  return !isShelfLocked(protection, position.shelf) &&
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
    }))
    .sort((a, b) => a.shelf - b.shelf || a.offset - b.offset)
  if (!lockedShelves.length && !reservedGaps.length) return undefined
  return { lockedShelves, reservedGaps }
}

export function filterProtection(protection: ShelfProtection | undefined, targetShelves: number[]): ShelfProtection {
  const allowed = new Set(targetShelves)
  const lockedShelves = (protection?.lockedShelves ?? []).filter(s => allowed.has(s)).sort((a, b) => a - b)
  const reservedGaps = (protection?.reservedGaps ?? [])
    .filter(g => allowed.has(g.shelf))
    .map(g => ({ ...g }))
    .sort((a, b) => a.shelf - b.shelf || a.offset - b.offset)
  return { lockedShelves, reservedGaps }
}

export function sameProtection(a: ShelfProtection, b: ShelfProtection): boolean {
  if (a.lockedShelves.length !== b.lockedShelves.length || a.reservedGaps.length !== b.reservedGaps.length) {
    return false
  }
  if (a.lockedShelves.some((s, i) => s !== b.lockedShelves[i])) return false
  return a.reservedGaps.every((gap, i) => {
    const other = b.reservedGaps[i]
    return gap.id === other.id && gap.shelf === other.shelf && gap.offset === other.offset &&
      gap.width === other.width && gap.label === other.label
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

export function occupant(placements: DisplayPlacement[], position: Position) {
  return placements.find(copy =>
    isShelved(copy) && copy.shelf === position.shelf &&
    copy.offset < position.offset + size.thickness &&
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
): Placement {
  const { shelf, offset } = position
  if (!shelves.some(row => row.some(p => p.shelf === shelf && p.offset === offset))) {
    throw new PlacementConflict('Choose a position on the bookcase.')
  }
  const existing = placements.find(copy => copy.bookId === bookId)
  if (existing && isShelved(existing) && existing.shelf === shelf && existing.offset === offset) return existing
  if (isShelfLocked(protection, shelf)) {
    throw new PlacementConflict(`Shelf ${shelf} is locked. Unlock it to place books here, or choose another shelf.`)
  }
  const gap = gapAt(protection, position)
  if (gap) {
    throw new PlacementConflict(gap.label ? `This space is reserved for “${gap.label}”.` : 'This space is reserved for a future volume.')
  }
  if (existing || occupant(placements, position)) {
    throw new PlacementConflict('The arrangement changed. Reload to see the latest positions.')
  }
  return {
    shelf, offset, bookId, copyId: copyId ?? crypto.randomUUID(),
    dimensions: { ...size }, orientation: 'upright',
  }
}

export function shelfRow(placements: DisplayPlacement[], shelf: number) {
  return placements.filter(isShelved).filter(copy => copy.shelf === shelf).sort(rowOrder)
}

export type Destination =
  | (Position & { orientation?: ShelfOrientation })
  | { shelf: number; neighbor: string; side: 'before' | 'after'; orientation?: ShelfOrientation }
  | { shelf: number; stackOn: string; orientation?: 'stacked' }

type Segment = { start: number; end: number; items: ShelfUnit[]; used: number }

function shelfSegments(units: ShelfUnit[], shelf: number, protection: ShelfProtection) {
  const locked = units.filter(u => u.locked)
  const unlocked = units.filter(u => !u.locked)
  const barriers = [
    ...locked.map(u => ({ start: u.offset, end: u.offset + u.width })),
    ...shelfGaps(protection, shelf).map(g => ({ start: g.offset, end: g.offset + g.width })),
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
  if (cursor < shelfWidth) add(cursor, shelfWidth)
  return { locked, segments }
}

function shiftUnit(unit: ShelfUnit, offset: number): ShelfUnit {
  return offset === unit.offset ? unit : { ...unit, offset, items: unit.items.map(p => ({ ...p, offset })) }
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
): ClearanceFeedback {
  const current = placements.find(p => p.bookId === bookId)
  const orientation = destinationOrientation(current, target)
  const fp = footprint(current ? current.dimensions : size, orientation)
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
) {
  const { shelf } = target
  if (!shelves.some(row => row[0].shelf === shelf)) {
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
  const dimensions = current ? current.dimensions : { ...size }
  const fp = footprint(dimensions, orientation)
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

  const { locked, segments } = shelfSegments(units, shelf, protection)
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
): Placement[] {
  if (!shelves.some(row => row[0].shelf === shelf)) {
    throw new PlacementConflict('Choose a position on the bookcase.')
  }
  if (isShelfLocked(protection, shelf)) {
    throw new PlacementConflict(`Shelf ${shelf} is locked. Unlock it before compacting.`)
  }
  const { locked, segments } = shelfSegments(shelfUnits(shelfRow(placements, shelf)), shelf, protection)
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
): ReservedGap {
  const { shelf, offset, width } = draft
  if (!shelves.some(row => row[0].shelf === shelf)) {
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
): PlacementAlternative[] {
  const current = placements.find(p => p.bookId === bookId)
  if (current && isShelved(current) && (current.locked || isShelfLocked(protection, current.shelf))) {
    return []
  }
  const chosen = orientation ?? (current && isShelved(current) ? current.orientation : 'upright')
  const fp = footprint(current ? current.dimensions : size, chosen)
  const width = fp.width
  let base: Placement[]
  try {
    base = withoutMover(placements, current, protection) as Placement[]
  } catch {
    return []
  }
  const fits = fp.height <= shelfHeight && fp.depth <= shelfDepth + maxDepthOverhang && width <= shelfWidth
  const shelfOrder = [
    preferredShelf,
    ...shelves.map(row => row[0].shelf).filter(s => s !== preferredShelf),
  ].filter(s => shelves.some(row => row[0].shelf === s) && !isShelfLocked(protection, s))
  const skip = (shelf: number, offset: number) =>
    (current && isShelved(current) && current.shelf === shelf && offset === current.offset) ||
    (shelf === preferredShelf && preferredOffset !== undefined && offset === preferredOffset)

  const alternatives: PlacementAlternative[] = []
  for (const shelf of fits ? shelfOrder : []) {
    const units = shelfUnits(shelfRow(base, shelf))
    if (chosen === 'stacked') {
      // Prefer an unlocked stack with headroom over starting a new one.
      const open = units.find(u => u.items[0].orientation === 'stacked' && !u.locked &&
        u.height + fp.height <= shelfHeight && !skip(shelf, u.offset))
      if (open) {
        alternatives.push({ kind: 'shelf', position: { shelf, offset: open.offset }, shifts: 0 })
        continue
      }
    }
    const { segments } = shelfSegments(units, shelf, protection)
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
          const next = previewMove(placements, bookId, { shelf, offset, orientation: chosen }, undefined, protection)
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

// A version 1 guest library has one display size, millimetre offsets and one desk.
// Shelved copies may stand, lean, face out, angle, or stack in contiguous columns.
export function validateArrangement(
  placements: DisplayPlacement[],
  bookIds: Set<string>,
  protection?: ShelfProtection,
) {
  const placed = new Set<string>()
  const copies = new Set<string>()
  const accepted: DisplayPlacement[] = []
  for (const copy of placements) {
    const { bookId, copyId, dimensions } = copy
    if (!bookIds.has(bookId) || placed.has(bookId) || copies.has(copyId) ||
        typeof copyId !== 'string' || !copyId.trim() ||
        dimensions.thickness !== size.thickness || dimensions.height !== size.height || dimensions.depth !== size.depth) {
      throw new PlacementConflict('Invalid displayed copy.')
    }
    if (isShelved(copy)) {
      if ('locked' in copy && copy.locked !== true) throw new PlacementConflict('Invalid book lock.')
      if ('surface' in copy || !shelfOrientations.includes(copy.orientation) ||
          !shelves.some(row => row[0].shelf === copy.shelf) ||
          !Number.isInteger(copy.offset) || copy.offset < 0) throw new PlacementConflict('Invalid shelf position.')
      if ('elevation' in copy && (copy.orientation !== 'stacked' ||
          !Number.isInteger(copy.elevation) || copy.elevation! <= 0)) {
        throw new PlacementConflict('Invalid stack elevation.')
      }
      const fp = footprint(dimensions, copy.orientation)
      if (copy.offset + fp.width > shelfWidth || fp.height > shelfHeight ||
          fp.depth > shelfDepth + maxDepthOverhang) {
        throw new PlacementConflict('Invalid shelf position.')
      }
      if (accepted.some(other => isShelved(other) && other.shelf === copy.shelf &&
          other.offset < copy.offset + fp.width && other.offset + occupiedWidth(other) > copy.offset &&
          !(other.orientation === 'stacked' && copy.orientation === 'stacked' && other.offset === copy.offset))) {
        throw new PlacementConflict('Invalid shelf position.')
      }
    } else if (copy.orientation !== 'flat' || copy.surface !== 'desk' ||
        'shelf' in copy || 'offset' in copy || 'locked' in copy || accepted.some(p => !isShelved(p))) {
      throw new PlacementConflict('Invalid desk position.')
    }
    placed.add(bookId)
    copies.add(copyId)
    accepted.push(copy)
  }

  // Every stack is a contiguous column from the shelf: 0, h₀, h₀ + h₁, … within the clearance.
  const stacks = new Map<string, Placement[]>()
  for (const copy of accepted.filter(isShelved).filter(p => p.orientation === 'stacked')) {
    const key = `${copy.shelf}:${copy.offset}`
    stacks.set(key, [...(stacks.get(key) ?? []), copy])
  }
  for (const stack of stacks.values()) {
    let elevation = 0
    for (const copy of stack.sort(rowOrder)) {
      if ((copy.elevation ?? 0) !== elevation) throw new PlacementConflict('Invalid stack elevation.')
      elevation += occupiedHeight(copy)
    }
    if (elevation > shelfHeight) throw new PlacementConflict('Invalid stack height.')
  }

  if (protection !== undefined) {
    if (!protection || typeof protection !== 'object' ||
        !Array.isArray(protection.lockedShelves) || !Array.isArray(protection.reservedGaps) ||
        (!protection.lockedShelves.length && !protection.reservedGaps.length)) {
      throw new PlacementConflict('Invalid shelf protection.')
    }
    const seenShelves = new Set<number>()
    for (const shelf of protection.lockedShelves) {
      if (!shelves.some(row => row[0].shelf === shelf) || seenShelves.has(shelf)) {
        throw new PlacementConflict('Invalid locked shelf.')
      }
      seenShelves.add(shelf)
    }
    const gapIds = new Set<string>()
    const seenGaps: ReservedGap[] = []
    for (const gap of protection.reservedGaps) {
      if (!gap || typeof gap !== 'object' || typeof gap.id !== 'string' || !gap.id.trim() ||
          gap.id.trim() !== gap.id || gapIds.has(gap.id) ||
          !shelves.some(row => row[0].shelf === gap.shelf) ||
          !Number.isInteger(gap.width) || gap.width < 1 || gap.width > shelfWidth ||
          !Number.isInteger(gap.offset) || gap.offset < 0 || gap.offset + gap.width > shelfWidth) {
        throw new PlacementConflict('Invalid reserved gap.')
      }
      if ('label' in gap && gap.label !== undefined &&
          (typeof gap.label !== 'string' || !gap.label.trim() || gap.label.trim() !== gap.label)) {
        throw new PlacementConflict('Invalid reserved gap label.')
      }
      if (accepted.some(p => isShelved(p) && p.shelf === gap.shelf &&
          p.offset < gap.offset + gap.width && p.offset + occupiedWidth(p) > gap.offset)) {
        throw new PlacementConflict('Reserved gap overlaps a placed book.')
      }
      if (seenGaps.some(other => other.shelf === gap.shelf &&
          other.offset < gap.offset + gap.width && other.offset + other.width > gap.offset)) {
        throw new PlacementConflict('Reserved gaps cannot overlap.')
      }
      gapIds.add(gap.id)
      seenGaps.push(gap)
    }
  }
}
