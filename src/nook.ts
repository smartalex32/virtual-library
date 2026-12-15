import { deskBook } from './scene/layout'

// Dimensions and offsets in millimetres. Without physical measurements, each
// upright copy uses the same fallback size, with ten quick placement guides per shelf.
const size = { thickness: 30, height: 220, depth: 150 }
export const shelfWidth = 300

export type Position = { shelf: number; offset: number }
export type Placement = Position & {
  copyId: string
  bookId: string
  dimensions: typeof size
  orientation: 'upright'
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
  return copy.orientation === 'upright'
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
  const desk: DeskPlacement = { bookId, copyId, dimensions, surface: 'desk', orientation: 'flat' }
  return { source, desk }
}

export const shelves = [1, 2, 3].map(shelf =>
  Array.from({ length: shelfWidth / size.thickness }, (_, index) => ({
    shelf, offset: index * size.thickness,
  })),
)

export function locationName(position: Position | DeskPlacement) {
  if ('surface' in position) return 'Reading desk'
  const label = position.offset % size.thickness
    ? `${position.offset} mm from left`
    : `position ${position.offset / size.thickness + 1}`
  return `Shelf ${position.shelf}, ${label}`
}

export function occupant(placements: DisplayPlacement[], position: Position) {
  return placements.find(copy =>
    isShelved(copy) && copy.shelf === position.shelf &&
    copy.offset < position.offset + size.thickness &&
    copy.offset + copy.dimensions.thickness > position.offset,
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
  return placements.filter(isShelved).filter(copy => copy.shelf === shelf).sort((a, b) => a.offset - b.offset)
}

export type Destination = Position | { shelf: number, neighbor: string, side: 'before' | 'after' }

type Segment = { start: number; end: number; items: Placement[]; used: number }

function shelfSegments(row: Placement[], shelf: number, protection: ShelfProtection) {
  const locked = row.filter(p => p.locked)
  const unlocked = row.filter(p => !p.locked)
  const barriers = [
    ...locked.map(p => ({ start: p.offset, end: p.offset + p.dimensions.thickness })),
    ...shelfGaps(protection, shelf).map(g => ({ start: g.offset, end: g.offset + g.width })),
  ].sort((a, b) => a.start - b.start)
  const segments: Segment[] = []
  let cursor = 0
  for (const barrier of barriers) {
    if (barrier.start > cursor) {
      const items = unlocked.filter(p => p.offset >= cursor && p.offset + p.dimensions.thickness <= barrier.start)
      const used = items.reduce((sum, p) => sum + p.dimensions.thickness, 0)
      segments.push({ start: cursor, end: barrier.start, items, used })
    }
    cursor = Math.max(cursor, barrier.end)
  }
  if (cursor < shelfWidth) {
    const items = unlocked.filter(p => p.offset >= cursor && p.offset + p.dimensions.thickness <= shelfWidth)
    const used = items.reduce((sum, p) => sum + p.dimensions.thickness, 0)
    segments.push({ start: cursor, end: shelfWidth, items, used })
  }
  return { locked, segments }
}

// Try every insertion inside barrier-free segments while preserving copy order.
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
  const row = shelfRow(placements, shelf).filter(p => p !== current)
  const moving: Placement = current
    ? { bookId, copyId: current.copyId, dimensions: current.dimensions, orientation: 'upright', shelf, offset: 0 }
    : planPlacement([], bookId, shelves[shelf - 1][0], newCopyId)
  const width = moving.dimensions.thickness
  const total = row.reduce((sum, p) => sum + p.dimensions.thickness, width)
  if (total > shelfWidth) throw new PlacementConflict('This shelf is full. Choose another shelf.')

  const { locked, segments } = shelfSegments(row, shelf, protection)
  let bestSegment: Segment | undefined
  let bestItems: Placement[] | undefined
  let least = Infinity

  function consider(seg: Segment, i: number, offset: number) {
    const next = seg.items.slice()
    let cost = 0
    let edge = offset
    for (let j = i - 1; j >= 0; j--) {
      const p = seg.items[j]
      edge = Math.min(p.offset, edge - p.dimensions.thickness)
      cost += p.offset - edge
      next[j] = { ...p, offset: edge }
    }
    edge = offset + width
    for (let j = i; j < seg.items.length; j++) {
      const p = seg.items[j]
      const start = Math.max(p.offset, edge)
      cost += start - p.offset
      next[j] = { ...p, offset: start }
      edge = start + p.dimensions.thickness
    }
    if (cost < least) {
      least = cost
      next.splice(i, 0, { ...moving, offset })
      bestSegment = seg
      bestItems = next
    }
  }

  if ('neighbor' in target) {
    const anchor = row.find(p => p.copyId === target.neighbor)
    if (!anchor) throw new PlacementConflict('That neighbor is no longer on this shelf.')
    const before = target.side === 'before'
    if (anchor.locked) {
      const offset = before ? anchor.offset - width : anchor.offset + anchor.dimensions.thickness
      const seg = segments.find(s =>
        before ? s.end === anchor.offset : s.start === anchor.offset + anchor.dimensions.thickness,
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
      const leftWidth = seg.items.slice(0, i).reduce((sum, p) => sum + p.dimensions.thickness, 0)
      const min = seg.start + leftWidth
      const max = min + (seg.end - seg.start) - (seg.used + width)
      // Start flush. Moving the anchor can cost less than pushing a long
      // chain on the other side. Try each millimetre until the pair separates
      // from the rest of that chain. Prefer a stationary anchor on ties.
      const flush = before ? anchor.offset - width : anchor.offset + anchor.dimensions.thickness
      for (let shift = 0; shift <= width; shift++) {
        const offset = flush + (before ? shift : -shift)
        if (offset >= min && offset <= max) consider(seg, i, offset)
      }
      if (!bestItems) {
        throw new PlacementConflict('Protected space or a locked book leaves no room beside this book. Try another position.')
      }
    }
  } else {
    const { offset } = target
    if (!Number.isInteger(offset) || offset < 0 || offset > shelfWidth - width) {
      throw new PlacementConflict(`Enter a whole number from 0 to ${shelfWidth - width} mm.`)
    }
    const gap = gapAt(protection, target, width)
    if (gap) {
      throw new PlacementConflict(gap.label ? `This space is reserved for “${gap.label}”.` : 'This space is reserved for a future volume.')
    }
    if (locked.some(p => p.offset < offset + width && p.offset + p.dimensions.thickness > offset)) {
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
      leftWidth += seg.items[i]?.dimensions.thickness ?? 0
      if (offset >= min && offset <= max) consider(seg, i, offset)
    }
    if (!bestItems) throw new PlacementConflict('No room at this offset. Snap beside a book or try another position.')
  }

  return [
    ...locked,
    ...segments.flatMap(seg => (seg === bestSegment ? bestItems! : seg.items)),
  ].sort((a, b) => a.offset - b.offset)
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
  const row = shelfRow(placements, shelf)
  const { locked, segments } = shelfSegments(row, shelf, protection)
  const compacted: Placement[] = locked.map(p => ({ ...p }))
  for (const seg of segments) {
    let cursor = seg.start
    for (const p of seg.items) {
      compacted.push({ ...p, offset: cursor })
      cursor += p.dimensions.thickness
    }
  }
  return compacted.sort((a, b) => a.offset - b.offset)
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
  if (row.some(p => p.offset < offset + width && p.offset + p.dimensions.thickness > offset)) {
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
): PlacementAlternative[] {
  const current = placements.find(p => p.bookId === bookId)
  if (current && isShelved(current) && (current.locked || isShelfLocked(protection, current.shelf))) {
    return []
  }
  const width = current ? current.dimensions.thickness : size.thickness
  const shelfOrder = [
    preferredShelf,
    ...shelves.map(row => row[0].shelf).filter(s => s !== preferredShelf),
  ].filter(s => shelves.some(row => row[0].shelf === s) && !isShelfLocked(protection, s))

  const alternatives: PlacementAlternative[] = []
  for (const shelf of shelfOrder) {
    const row = shelfRow(placements, shelf).filter(p => p !== current)
    const { segments } = shelfSegments(row, shelf, protection)
    const zeroShift: number[] = []
    for (const seg of segments) {
      let cursor = seg.start
      const intervals: [number, number][] = []
      for (const item of seg.items) {
        if (item.offset - cursor >= width) intervals.push([cursor, item.offset])
        cursor = item.offset + item.dimensions.thickness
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
          if (current && isShelved(current) && current.shelf === shelf && offset === current.offset) continue
          if (shelf === preferredShelf && preferredOffset !== undefined && offset === preferredOffset) continue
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

    if (row.reduce((sum, p) => sum + p.dimensions.thickness, width) > shelfWidth) continue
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
        left += seg.items[i]?.dimensions.thickness ?? 0
      }
      for (const offset of candidates) {
        if (current && isShelved(current) && current.shelf === shelf && offset === current.offset) continue
        if (shelf === preferredShelf && preferredOffset !== undefined && offset === preferredOffset) continue
        try {
          const next = previewMove(placements, bookId, { shelf, offset }, undefined, protection)
          let shifts = 0
          let travel = 0
          for (const prev of row) {
            const moved = next.find(p => p.copyId === prev.copyId)!
            if (moved.offset !== prev.offset) {
              shifts++
              travel += Math.abs(moved.offset - prev.offset)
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
      if ('surface' in copy || !shelves.some(row => row[0].shelf === copy.shelf) ||
          !Number.isInteger(copy.offset) || copy.offset < 0 || copy.offset + size.thickness > shelfWidth ||
          occupant(accepted, copy)) throw new PlacementConflict('Invalid shelf position.')
    } else if (copy.orientation !== 'flat' || copy.surface !== 'desk' ||
        'shelf' in copy || 'offset' in copy || 'locked' in copy || accepted.some(p => !isShelved(p))) {
      throw new PlacementConflict('Invalid desk position.')
    }
    placed.add(bookId)
    copies.add(copyId)
    accepted.push(copy)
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
          p.offset < gap.offset + gap.width && p.offset + p.dimensions.thickness > gap.offset)) {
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
