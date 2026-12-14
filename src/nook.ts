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
}

export type DeskPlacement = Pick<Placement, 'copyId' | 'bookId' | 'dimensions'> & {
  surface: 'desk'
  orientation: 'flat'
}
export type DisplayPlacement = Placement | DeskPlacement

export function isShelved(copy: DisplayPlacement): copy is Placement {
  return copy.orientation === 'upright'
}

export function previewDesk(placements: DisplayPlacement[], bookId: string) {
  const source = placements.find(p => p.bookId === bookId)
  if (!source || !isShelved(source)) throw new PlacementConflict('Choose a shelved book.')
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
  placements: DisplayPlacement[], bookId: string, position: Position, copyId?: string,
): Placement {
  const { shelf, offset } = position
  if (!shelves.some(row => row.some(p => p.shelf === shelf && p.offset === offset))) {
    throw new PlacementConflict('Choose a position on the bookcase.')
  }
  const existing = placements.find(copy => copy.bookId === bookId)
  if (existing && isShelved(existing) && existing.shelf === shelf && existing.offset === offset) return existing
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

// Try every insertion preserving the order of the other copies. For a given
// split, pushing outwards only as far as contact minimizes each displacement.
export function previewMove(
  placements: DisplayPlacement[], bookId: string, target: Destination, newCopyId = `preview-${bookId}`,
) {
  const { shelf } = target
  const current = placements.find(p => p.bookId === bookId)
  if (!shelves.some(row => row[0].shelf === shelf) || (current && isShelved(current) && current.shelf !== shelf)) {
    throw new PlacementConflict('Choose a position on the same shelf.')
  }
  const row = shelfRow(placements, shelf).filter(p => p !== current)
  const moving: Placement = current
    ? { bookId, copyId: current.copyId, dimensions: current.dimensions, orientation: 'upright', shelf, offset: 0 }
    : planPlacement([], bookId, shelves[shelf - 1][0], newCopyId)
  const width = moving.dimensions.thickness
  const total = row.reduce((sum, p) => sum + p.dimensions.thickness, width)
  if (total > shelfWidth) throw new PlacementConflict('This shelf is full. Choose another shelf.')

  let best: Placement[] | undefined
  let least = Infinity
  let leftWidth = 0
  for (let i = 0; i <= row.length; i++) {
    const min = leftWidth
    const max = min + shelfWidth - total
    leftWidth += row[i]?.dimensions.thickness ?? 0
    if ('neighbor' in target) {
      const before = target.side === 'before'
      const anchor = row[before ? i : i - 1]
      if (anchor?.copyId !== target.neighbor) continue
      // Start flush. Moving the anchor can cost less than pushing a long
      // chain on the other side. Try each millimetre until the pair separates
      // from the rest of that chain. Prefer a stationary anchor on ties.
      const flush = before ? anchor.offset - width : anchor.offset + anchor.dimensions.thickness
      for (let shift = 0; shift <= width; shift++) {
        const offset = flush + (before ? shift : -shift)
        if (offset >= min && offset <= max) consider(i, offset)
      }
    } else {
      const { offset } = target
      if (!Number.isInteger(offset) || offset < 0 || offset > shelfWidth - width) {
        throw new PlacementConflict(`Enter a whole number from 0 to ${shelfWidth - width} mm.`)
      }
      if (offset >= min && offset <= max) consider(i, offset)
    }
  }
  if (!best) throw new PlacementConflict('No room at this offset. Snap beside a book or try another position.')
  return best

  function consider(i: number, offset: number) {
    const next = row.slice()
    let cost = 0
    let edge = offset
    for (let j = i - 1; j >= 0; j--) {
      const p = row[j]
      edge = Math.min(p.offset, edge - p.dimensions.thickness)
      cost += p.offset - edge
      next[j] = { ...p, offset: edge }
    }
    edge = offset + width
    for (let j = i; j < row.length; j++) {
      const p = row[j]
      const start = Math.max(p.offset, edge)
      cost += start - p.offset
      next[j] = { ...p, offset: start }
      edge = start + p.dimensions.thickness
    }
    if (cost < least) {
      least = cost
      next.splice(i, 0, { ...moving, offset })
      best = next
    }
  }
}

// A version 1 guest library has one display size, millimetre offsets and one desk.
export function validateArrangement(placements: DisplayPlacement[], bookIds: Set<string>) {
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
      if ('surface' in copy || !shelves.some(row => row[0].shelf === copy.shelf) ||
          !Number.isInteger(copy.offset) || copy.offset < 0 || copy.offset + size.thickness > shelfWidth ||
          occupant(accepted, copy)) throw new PlacementConflict('Invalid shelf position.')
    } else if (copy.orientation !== 'flat' || copy.surface !== 'desk' ||
        'shelf' in copy || 'offset' in copy || accepted.some(p => !isShelved(p))) {
      throw new PlacementConflict('Invalid desk position.')
    }
    placed.add(bookId)
    copies.add(copyId)
    accepted.push(copy)
  }
}
