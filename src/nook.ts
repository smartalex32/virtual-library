// Dimensions and offsets in millimetres. With no edition data yet, each
// upright copy uses the same fallback size, snapped to its spine thickness.
const size = { thickness: 30, height: 220, depth: 150 }
const shelfWidth = 300

export type Position = { shelf: number; offset: number }
export type Placement = Position & {
  copyId: string
  bookId: string
  dimensions: typeof size
  orientation: 'upright'
}

export const shelves = [1, 2, 3].map(shelf =>
  Array.from({ length: shelfWidth / size.thickness }, (_, index) => ({
    shelf, offset: index * size.thickness,
  })),
)

export function locationName(position: Position) {
  return `Shelf ${position.shelf}, position ${position.offset / size.thickness + 1}`
}

export function occupant(placements: Placement[], position: Position) {
  return placements.find(copy =>
    copy.shelf === position.shelf &&
    copy.offset < position.offset + size.thickness &&
    copy.offset + copy.dimensions.thickness > position.offset,
  )
}

export class PlacementConflict extends Error {}

export function planPlacement(
  placements: Placement[], bookId: string, position: Position, copyId?: string,
): Placement {
  const { shelf, offset } = position
  if (!shelves.some(row => row.some(p => p.shelf === shelf && p.offset === offset))) {
    throw new PlacementConflict('Choose a position on the bookcase.')
  }
  const existing = placements.find(copy => copy.bookId === bookId)
  if (existing?.shelf === shelf && existing.offset === offset) return existing
  if (existing || occupant(placements, position)) {
    throw new PlacementConflict('The arrangement changed. Reload to see the latest positions.')
  }
  return {
    shelf, offset, bookId, copyId: copyId ?? crypto.randomUUID(),
    dimensions: { ...size }, orientation: 'upright',
  }
}
