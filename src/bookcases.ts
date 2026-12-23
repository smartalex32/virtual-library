import type { GuestLibrary } from './catalog'
import { canStand, routeToPoint } from './navigation'
import {
  caseProtection, casePlacements, isShelfLocked, normalizeGroups, placementCaseId, PlacementConflict,
  replaceCaseProtection, shelfGaps, shelfRow, shelfUnits, shelves, shelfWidth, withCase,
  type DisplayPlacement, type Placement, type ReservedGap, type ShelfGroup, type ShelfProtection, type ShelfUnit,
} from './nook'
import {
  activeBookcases, bookcaseApproach, bookcaseFacings, bookcaseFootprint, defaultBookcase, doorways,
  fixedObstacles, overlaps, pilasters, room, roomObstacles, zones,
  type Bookcase, type BookcasePose, type Point,
} from './scene/layout'

// Bookcases move, arrive and leave as units. Positions inside a case are relative to it, so
// a move changes one pose. The floor plan, the room and backups all apply these checks.

/** Extra berth around a bookcase, on top of the reader's own, that makes a passage comfortable. */
const comfort = 0.16

export type RoomCheck = {
  /** Why this layout can't be used. */
  problem?: string
  /** Usable, but a required passage is tight. */
  warning?: string
}

export type BookcasePreview = RoomCheck & {
  entry: Bookcase
  bookcases: Bookcase[]
  unchanged: boolean
  status: 'valid' | 'narrow' | 'blocked'
}

export function samePose(a: BookcasePose, b: BookcasePose) {
  return a.x === b.x && a.z === b.z && a.facing === b.facing
}

export function sameBookcases(a: Bookcase[] | undefined, b: Bookcase[] | undefined) {
  const left = activeBookcases(a), right = activeBookcases(b)
  return left.length === right.length && left.every((entry, i) =>
    entry.id === right[i].id && entry.name === right[i].name && samePose(entry, right[i]))
}

/** The original arrangement needs no record; an emptied nook does. */
export function normalizeBookcases(bookcases: Bookcase[] | undefined): Bookcase[] | undefined {
  if (!bookcases || sameBookcases(bookcases, undefined)) return undefined
  return bookcases.map(({ id, name, x, z, facing }) => ({ id, name, x, z, facing }))
}

function wellFormed(bookcases: Bookcase[]) {
  return Array.isArray(bookcases) &&
    new Set(bookcases.map(entry => entry?.id)).size === bookcases.length &&
    bookcases.every(entry => !!entry && typeof entry === 'object' &&
      typeof entry.id === 'string' && !!entry.id.trim() && entry.id.trim() === entry.id &&
      typeof entry.name === 'string' && !!entry.name.trim() && entry.name.trim() === entry.name &&
      Number.isFinite(entry.x) && Number.isFinite(entry.z) && bookcaseFacings.includes(entry.facing))
}

/**
 * Check a whole arrangement: footprints, doorways, and a walking route from the Entrance to
 * every required stop. Teleporting never makes up for a blocked route.
 */
export function validateRoomBookcases(bookcases: Bookcase[]): RoomCheck {
  if (!wellFormed(bookcases)) return { problem: 'Enter a position and direction for every bookcase.' }
  const footprints = roomObstacles(bookcases)
  for (const entry of bookcases) {
    const own = bookcaseFootprint(entry)
    if (own.minX < room.minX || own.maxX > room.maxX || own.minZ < room.minZ || own.maxZ > room.maxZ) {
      return { problem: `${entry.name} reaches past the walls. Move it inside the room.` }
    }
    if (overlaps(own, doorways.entrance.clearance)) {
      return { problem: `Blocked doorway: ${entry.name} stands in the way of the Entrance door.` }
    }
    if (overlaps(own, doorways.inner.clearance)) {
      return { problem: `Blocked doorway: ${entry.name} stands in the way of the inner door.` }
    }
    const furnishing = fixedObstacles.find(o => overlaps(own, o))
    if (furnishing) return { problem: `${entry.name} overlaps the ${furnishing.name}.` }
    if (pilasters.some(o => overlaps(own, o))) {
      return { problem: `${entry.name} overlaps a wall pilaster. Move it along the wall.` }
    }
    const other = bookcases.find(o => o !== entry && overlaps(own, bookcaseFootprint(o)))
    if (other) return { problem: `${entry.name} overlaps ${other.name}.` }
  }

  const start = doorways.entrance.approach
  if (!canStand(start, bookcases)) return { problem: 'Blocked doorway: no room to stand inside the Entrance.' }
  const stops: { point: Point; blocked: string; name: string }[] = [
    { point: doorways.inner.approach, name: 'the inner door', blocked: 'Blocked doorway: no walking route reaches the inner door.' },
    ...(['Armchair', 'Window'] as const).map(name => ({
      point: zones[name], name: `the ${name.toLowerCase()}`,
      blocked: `Blocked route: no walking route reaches the ${name.toLowerCase()}.`,
    })),
  ]
  for (const entry of bookcases) {
    const point = bookcaseApproach(entry, footprints)
    if (!point) return { problem: `Blocked shelves: there is no room to stand in front of ${entry.name}.` }
    stops.push({
      point, name: `the front of ${entry.name}`,
      blocked: `Blocked route: no walking route reaches the front of ${entry.name}.`,
    })
  }
  const unreachable = stops.find(stop => !routeToPoint(start, stop.point, bookcases).length)
  if (unreachable) return { problem: unreachable.blocked }
  const tight = stops.find(stop => !routeToPoint(start, stop.point, bookcases, comfort).length)
  return tight ? { warning: `Narrow route: the way to ${tight.name} is passable but tight.` } : {}
}

/** Refuse a layout the reader could not walk. */
export function requireValidRoom(bookcases: Bookcase[]) {
  const { problem } = validateRoomBookcases(bookcases)
  if (problem) throw new PlacementConflict(problem)
}

function preview(entry: Bookcase, bookcases: Bookcase[], unchanged: boolean): BookcasePreview {
  const check = validateRoomBookcases(bookcases)
  return {
    ...check, entry, bookcases, unchanged,
    status: check.problem ? 'blocked' : check.warning ? 'narrow' : 'valid',
  }
}

function findBookcase(bookcases: Bookcase[] | undefined, caseId: string) {
  const entry = activeBookcases(bookcases).find(b => b.id === caseId)
  if (!entry) throw new PlacementConflict('This bookcase is no longer in the nook. Reload to see the latest layout.')
  return entry
}

export function previewBookcaseMove(bookcases: Bookcase[] | undefined, caseId: string, pose: BookcasePose): BookcasePreview {
  const current = findBookcase(bookcases, caseId)
  const entry = { ...current, x: pose.x, z: pose.z, facing: pose.facing }
  return preview(entry, activeBookcases(bookcases).map(b => (b === current ? entry : b)), samePose(current, entry))
}

export function previewBookcaseAdd(
  bookcases: Bookcase[] | undefined, pose: BookcasePose, id = 'new-bookcase',
): BookcasePreview {
  const active = activeBookcases(bookcases)
  const names = new Set(active.map(b => b.name))
  let name = defaultBookcase.name
  for (let n = 2; names.has(name); n++) name = `${defaultBookcase.name} ${n}`
  const entry: Bookcase = { id, name, x: pose.x, z: pose.z, facing: pose.facing }
  return preview(entry, [...active, entry], false)
}

const mm = (metres: number) => Math.round(metres * 1000) / 1000

/** Slide a pose back until its whole footprint is inside the walls. */
export function keepInRoom(pose: BookcasePose): BookcasePose {
  const own = bookcaseFootprint(pose)
  return {
    ...pose,
    x: mm(pose.x + Math.max(0, room.minX - own.minX) - Math.max(0, own.maxX - room.maxX)),
    z: mm(pose.z + Math.max(0, room.minZ - own.minZ) - Math.max(0, own.maxZ - room.maxZ)),
  }
}

/** Centre the footprint on a point of the floor, or as near as the walls allow. */
export function centreBookcase(point: Point, facing: BookcasePose['facing']): BookcasePose {
  const own = bookcaseFootprint({ x: 0, z: 0, facing })
  const round = (value: number) => Math.round(value * 20) / 20
  return keepInRoom({
    x: round(point.x) - (own.minX + own.maxX) / 2, z: round(point.z) - (own.minZ + own.maxZ) / 2, facing,
  })
}

/** Turn a bookcase about the middle of its footprint. */
export function turnBookcase(pose: BookcasePose, facing: BookcasePose['facing']): BookcasePose {
  const own = bookcaseFootprint(pose), next = bookcaseFootprint({ x: 0, z: 0, facing })
  return keepInRoom({
    x: (own.minX + own.maxX - next.minX - next.maxX) / 2,
    z: (own.minZ + own.maxZ - next.minZ - next.maxZ) / 2,
    facing,
  })
}

// ── Removing a loaded bookcase ─────────────────────────────────────────────

/** Everything a bookcase change can touch, ready to save as one step. */
export type RoomContents = {
  placements: DisplayPlacement[]
  protection?: ShelfProtection
  groups?: ShelfGroup[]
}

export type BookcaseTransfer = RoomContents & {
  target: Bookcase
  /** Copies keeping their exact shelf, offset, orientation and lock. */
  preserved: number
  /** Copies moved to the nearest open space. */
  relocated: number
  /** Copies with no room in the other bookcase; they become unshelved. */
  overflow: Placement[]
  /** Shelf locks and reserved gaps that clash with the other bookcase. */
  droppedLocks: number[]
  droppedGaps: ReservedGap[]
}

type Contents = Pick<GuestLibrary, 'placements' | 'protection' | 'groups' | 'bookcases'>
type Span = { start: number; end: number }

/** Open offset on a shelf that moves the unit least, or undefined when nothing fits. */
function nearestOpening(taken: Span[], width: number, wanted: number) {
  let cursor = 0
  let best: number | undefined
  for (const span of [...taken, { start: shelfWidth, end: shelfWidth }].sort((a, b) => a.start - b.start)) {
    if (span.start - cursor >= width) {
      const offset = Math.min(Math.max(wanted, cursor), span.start - width)
      if (best === undefined || Math.abs(offset - wanted) < Math.abs(best - wanted)) best = offset
    }
    cursor = Math.max(cursor, span.end)
  }
  return best
}

const spanOf = (item: { offset: number; width: number }): Span => ({ start: item.offset, end: item.offset + item.width })
const clash = (span: Span, taken: Span[]) => taken.some(t => t.start < span.end && t.end > span.start)

/**
 * Plan moving every copy of one bookcase into another. Copies keep their exact position
 * wherever it is free. The rest take the nearest opening, in shelf order, without
 * disturbing what already stands there. Stacks travel whole.
 */
export function planBookcaseTransfer(library: Contents, fromId: string, targetId: string): BookcaseTransfer {
  findBookcase(library.bookcases, fromId)
  const target = findBookcase(library.bookcases, targetId)
  if (fromId === targetId) throw new PlacementConflict('Choose another bookcase to receive these books.')
  const source = casePlacements(library.placements, fromId)
  const sourceRules = caseProtection(library.protection, fromId)
  const targetRules = caseProtection(library.protection, targetId)
  const shelfNumbers = shelves.map(row => row[0].shelf)
  const taken = new Map(shelfNumbers.map(shelf => [shelf, [
    ...shelfUnits(shelfRow(library.placements, shelf, targetId)).map(spanOf),
    ...shelfGaps(targetRules, shelf).map(spanOf),
  ]]))
  const locks = sourceRules.lockedShelves.filter(shelf =>
    !isShelfLocked(targetRules, shelf) && !shelfRow(library.placements, shelf, targetId).length)

  const arrived: Placement[] = []
  const settle = (unit: ShelfUnit, shelf: number, offset: number) => {
    taken.get(shelf)!.push(spanOf({ offset, width: unit.width }))
    arrived.push(...unit.items.map(copy => withCase({ ...copy, shelf, offset }, targetId)))
  }

  const displaced: ShelfUnit[] = []
  let preserved = 0
  for (const shelf of shelfNumbers) {
    for (const unit of shelfUnits(shelfRow(source, shelf))) {
      if (isShelfLocked(targetRules, shelf) || clash(spanOf(unit), taken.get(shelf)!)) displaced.push(unit)
      else {
        settle(unit, shelf, unit.offset)
        preserved += unit.items.length
      }
    }
  }

  // Arriving gaps stay clear while there is other room, but never cost a book its place.
  const keptGaps = () => sourceRules.reservedGaps.filter(gap =>
    !isShelfLocked(targetRules, gap.shelf) && !clash(spanOf(gap), taken.get(gap.shelf)!))
  const reserved = keptGaps()
  const overflow: Placement[] = []
  let relocated = 0
  for (const unit of displaced) {
    const home = unit.items[0].shelf
    const options = [home, ...shelfNumbers.filter(shelf => shelf !== home)]
      .filter(shelf => !isShelfLocked(targetRules, shelf) && (shelf === home || !locks.includes(shelf)))
    const spot = [reserved, []].flatMap(gaps => options.map(shelf => ({
      shelf,
      offset: nearestOpening([...taken.get(shelf)!, ...shelfGaps({ lockedShelves: [], reservedGaps: gaps }, shelf).map(spanOf)],
        unit.width, unit.offset),
    }))).find((option): option is { shelf: number; offset: number } => option.offset !== undefined)
    if (spot) {
      settle(unit, spot.shelf, spot.offset)
      relocated += unit.items.length
    } else overflow.push(...unit.items)
  }

  const gaps = keptGaps()
  const placements = [
    ...library.placements.filter(p => p.orientation === 'flat' || placementCaseId(p) !== fromId),
    ...arrived,
  ]
  return {
    target, preserved, relocated, overflow, placements,
    droppedLocks: sourceRules.lockedShelves.filter(shelf => !locks.includes(shelf) && !isShelfLocked(targetRules, shelf)),
    droppedGaps: sourceRules.reservedGaps.filter(gap => !gaps.includes(gap)),
    protection: replaceCaseProtection(
      replaceCaseProtection(library.protection, fromId, { lockedShelves: [], reservedGaps: [] }),
      targetId,
      {
        lockedShelves: [...targetRules.lockedShelves, ...locks],
        reservedGaps: [...targetRules.reservedGaps, ...gaps],
      },
    ),
    groups: normalizeGroups(library.groups, placements),
  }
}

/** Take every copy of one bookcase off display. The catalog and the reading desk stay as they are. */
export function planBookcaseUnshelving(library: Contents, caseId: string): RoomContents {
  const placements = library.placements.filter(p => p.orientation === 'flat' || placementCaseId(p) !== caseId)
  return {
    placements,
    protection: replaceCaseProtection(library.protection, caseId, { lockedShelves: [], reservedGaps: [] }),
    groups: normalizeGroups(library.groups, placements),
  }
}

export type BookcaseRemoval = {
  entry: Bookcase
  copies: Placement[]
  /** Copies locked in place, individually or with their shelf. */
  locked: number
  transfers: BookcaseTransfer[]
}

/** What removing a bookcase would do, for each choice the reader has. Changes nothing. */
export function previewBookcaseRemoval(library: Contents, caseId: string): BookcaseRemoval {
  const entry = findBookcase(library.bookcases, caseId)
  const copies = casePlacements(library.placements, caseId)
  const rules = caseProtection(library.protection, caseId)
  return {
    entry, copies,
    locked: copies.filter(p => p.locked || isShelfLocked(rules, p.shelf)).length,
    transfers: activeBookcases(library.bookcases).filter(b => b.id !== caseId)
      .map(b => planBookcaseTransfer(library, caseId, b.id)),
  }
}
