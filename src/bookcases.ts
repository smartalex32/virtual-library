import type { GuestLibrary } from './catalog'
import { intendedVolumes } from './display'
import { canStand, routeToPoint } from './navigation'
import {
  caseProtection, casePlacements, clearHeight, dividerAt, footprint, isShelfLocked, maxDepthOverhang, normalizeGroups,
  occupiedHeight, placementCaseId, PlacementConflict, replaceCaseProtection, shelfDividers, shelfGaps, shelfNumbers,
  shelfRow, shelfUnits, withCase,
  type DisplayPlacement, type Placement, type ReservedGap, type ShelfGroup, type ShelfProtection, type ShelfUnit,
} from './nook'
import {
  activeBookcases, bookcaseApproach, bookcaseDimensions3D, bookcaseFacings, bookcaseFootprint, defaultBookcase,
  DIVIDER_THICKNESS, doorways, fixedObstacles, normalizeBookcaseConfig, overlaps, pilasters, resolveBookcaseConfig,
  room, roomObstacles, sameBookcaseConfig, sameBookcaseStructure, validateBookcaseConfig, wallSconce, zones,
  type Bookcase, type BookcaseConfig, type BookcasePose, type Point, type SizedPose,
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
    entry.id === right[i].id && entry.name === right[i].name && samePose(entry, right[i]) &&
    sameBookcaseConfig(entry.config, right[i].config))
}

/** The original arrangement needs no record; an emptied nook does. */
export function normalizeBookcases(bookcases: Bookcase[] | undefined): Bookcase[] | undefined {
  if (!bookcases || sameBookcases(bookcases, undefined)) return undefined
  return bookcases.map(entry => {
    const { id, name, x, z, facing } = entry
    const config = normalizeBookcaseConfig(entry.config)
    return { id, name, x, z, facing, ...(config ? { config } : {}) }
  })
}

function wellFormed(bookcases: Bookcase[]) {
  return Array.isArray(bookcases) &&
    new Set(bookcases.map(entry => entry?.id)).size === bookcases.length &&
    bookcases.every(entry => !!entry && typeof entry === 'object' &&
      typeof entry.id === 'string' && !!entry.id.trim() && entry.id.trim() === entry.id &&
      typeof entry.name === 'string' && !!entry.name.trim() && entry.name.trim() === entry.name &&
      Number.isFinite(entry.x) && Number.isFinite(entry.z) && bookcaseFacings.includes(entry.facing) &&
      (!('config' in entry) || !validateBookcaseConfig(entry.config)))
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
    if (overlaps(own, wallSconce) && bookcaseDimensions3D(entry.config).caseTop > wallSconce.maxCaseTop) {
      return { problem: `${entry.name} is too tall to stand under the wall sconce. Lower its shelves or move it along the wall.` }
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
export function keepInRoom(pose: SizedPose): BookcasePose {
  const own = bookcaseFootprint(pose)
  return {
    facing: pose.facing,
    x: mm(pose.x + Math.max(0, room.minX - own.minX) - Math.max(0, own.maxX - room.maxX)),
    z: mm(pose.z + Math.max(0, room.minZ - own.minZ) - Math.max(0, own.maxZ - room.maxZ)),
  }
}

/** Centre the footprint on a point of the floor, or as near as the walls allow. */
export function centreBookcase(point: Point, facing: BookcasePose['facing'], config?: BookcaseConfig): BookcasePose {
  const own = bookcaseFootprint({ x: 0, z: 0, facing, config })
  const round = (value: number) => Math.round(value * 20) / 20
  return keepInRoom({
    x: round(point.x) - (own.minX + own.maxX) / 2, z: round(point.z) - (own.minZ + own.maxZ) / 2, facing, config,
  })
}

/** Turn a bookcase about the middle of its footprint. */
export function turnBookcase(pose: SizedPose, facing: BookcasePose['facing']): BookcasePose {
  const { config } = pose
  const own = bookcaseFootprint(pose), next = bookcaseFootprint({ x: 0, z: 0, facing, config })
  return keepInRoom({
    x: (own.minX + own.maxX - next.minX - next.maxX) / 2,
    z: (own.minZ + own.maxZ - next.minZ - next.maxZ) / 2,
    facing, config,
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
function nearestOpening(taken: Span[], width: number, wanted: number, shelfWidth: number) {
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
const dividerSpans = (config: BookcaseConfig, shelf: number): Span[] =>
  shelfDividers(config, shelf).map(d => ({ start: d.offset, end: d.offset + DIVIDER_THICKNESS }))

/** Whether a unit could stand on this shelf at all, given a wide enough opening. */
const shelfTakes = (config: BookcaseConfig, shelf: number, unit: ShelfUnit) =>
  unit.height <= clearHeight(config, shelf) &&
  unit.items.every(copy => footprint(copy.dimensions, copy.orientation).depth <= config.depth + maxDepthOverhang)

/**
 * Plan moving every copy of one bookcase into another. Copies keep their exact position
 * wherever it is free. The rest take the nearest opening, in shelf order, without
 * disturbing what already stands there. Stacks travel whole.
 */
export function planBookcaseTransfer(library: Contents, fromId: string, targetId: string): BookcaseTransfer {
  const from = findBookcase(library.bookcases, fromId)
  const target = findBookcase(library.bookcases, targetId)
  if (fromId === targetId) throw new PlacementConflict('Choose another bookcase to receive these books.')
  const source = casePlacements(library.placements, fromId)
  const sourceRules = caseProtection(library.protection, fromId)
  const targetRules = caseProtection(library.protection, targetId)
  const config = resolveBookcaseConfig(target)
  const targetShelves = shelfNumbers(config)
  const taken = new Map(targetShelves.map(shelf => [shelf, [
    ...dividerSpans(config, shelf),
    ...shelfUnits(shelfRow(library.placements, shelf, targetId)).map(spanOf),
    ...shelfGaps(targetRules, shelf).map(spanOf),
  ]]))
  const locks = sourceRules.lockedShelves.filter(shelf => targetShelves.includes(shelf) &&
    !isShelfLocked(targetRules, shelf) && !shelfRow(library.placements, shelf, targetId).length)

  const arrived: Placement[] = []
  const settle = (unit: ShelfUnit, shelf: number, offset: number) => {
    taken.get(shelf)!.push(spanOf({ offset, width: unit.width }))
    arrived.push(...unit.items.map(copy => withCase({ ...copy, shelf, offset }, targetId)))
  }

  const displaced: ShelfUnit[] = []
  let preserved = 0
  for (const shelf of shelfNumbers(resolveBookcaseConfig(from))) {
    for (const unit of shelfUnits(shelfRow(source, shelf))) {
      if (!shelfTakes(config, shelf, unit) || unit.offset + unit.width > config.width ||
          isShelfLocked(targetRules, shelf) || clash(spanOf(unit), taken.get(shelf)!)) displaced.push(unit)
      else {
        settle(unit, shelf, unit.offset)
        preserved += unit.items.length
      }
    }
  }

  // Arriving gaps stay clear while there is other room, but never cost a book its place.
  const keptGaps = () => sourceRules.reservedGaps.filter(gap =>
    targetShelves.includes(gap.shelf) && gap.offset + gap.width <= config.width &&
    !isShelfLocked(targetRules, gap.shelf) && !clash(spanOf(gap), taken.get(gap.shelf)!))
  const reserved = keptGaps()
  const overflow: Placement[] = []
  let relocated = 0
  for (const unit of displaced) {
    const home = unit.items[0].shelf
    const options = [home, ...targetShelves.filter(shelf => shelf !== home)]
      .filter(shelf => shelfTakes(config, shelf, unit) && !isShelfLocked(targetRules, shelf) && (shelf === home || !locks.includes(shelf)))
    const spot = [reserved, []].flatMap(gaps => options.map(shelf => ({
      shelf,
      offset: nearestOpening([...taken.get(shelf)!, ...shelfGaps({ lockedShelves: [], reservedGaps: gaps }, shelf).map(spanOf)],
        unit.width, unit.offset, config.width),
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

// ── Customizing a loaded bookcase ──────────────────────────────────────────

export type DisplacedVolume = {
  bookId: string
  copyId: string
  title: string
  /** The saved position. */
  from: Placement
  /** Everything about the new case that stops the copy staying put. */
  reasons: string[]
  /** Locked itself, or standing on a locked shelf. */
  locked: boolean
  outcome: 'reflowed' | 'unshelved'
  to?: Placement
}

export type CustomizationMode = 'reflow' | 'unshelve'

export type BookcaseCustomization = RoomContents & RoomCheck & {
  entry: Bookcase
  bookcases: Bookcase[]
  unchanged: boolean
  /** Only the finish differs, so nothing on the shelves is touched. */
  materialOnly: boolean
  status: 'valid' | 'narrow' | 'blocked'
  /** Copies keeping their exact shelf, offset, orientation and lock. */
  preserved: Placement[]
  displaced: DisplacedVolume[]
  droppedLocks: number[]
  droppedGaps: ReservedGap[]
}

/** The same copies as one free-standing unit, resting on the shelf. */
function regroup(items: Placement[], orientation?: Placement['orientation']): ShelfUnit {
  let elevation = 0
  const settled = items.map(({ elevation: _, ...copy }) => {
    const placed: Placement = {
      ...copy, ...(orientation ? { orientation } : {}), ...(elevation ? { elevation } : {}),
    }
    elevation += occupiedHeight(placed)
    return placed
  })
  return shelfUnits(settled)[0]
}

/**
 * Preview rebuilding one bookcase around its books. Copies that still fit keep their exact
 * place; every other copy is listed with the reasons and where it would go. Changes nothing.
 */
export function previewBookcaseCustomization(
  library: Contents & Pick<GuestLibrary, 'books'>, caseId: string, nextConfig: BookcaseConfig,
  mode: CustomizationMode = 'reflow',
): BookcaseCustomization {
  const invalid = validateBookcaseConfig(nextConfig)
  if (invalid) throw new PlacementConflict(invalid)
  const current = findBookcase(library.bookcases, caseId)
  const was = resolveBookcaseConfig(current)
  const config = normalizeBookcaseConfig(nextConfig)
  const now = resolveBookcaseConfig({ config })
  const { config: _, ...plain } = current
  const entry: Bookcase = config ? { ...plain, config } : plain
  const bookcases = activeBookcases(library.bookcases).map(b => (b === current ? entry : b))
  const contents = casePlacements(library.placements, caseId)
  const unchanged = sameBookcaseConfig(was, now)

  if (sameBookcaseStructure(was, now)) {
    return {
      entry, bookcases, unchanged, materialOnly: !unchanged, status: 'valid',
      preserved: contents, displaced: [], droppedLocks: [], droppedGaps: [],
      placements: library.placements, protection: library.protection, groups: library.groups,
    }
  }

  const rules = caseProtection(library.protection, caseId)
  const numbers = shelfNumbers(now)
  const titles = new Map(intendedVolumes(library.books).map(v => [v.book.id, v.book.title]))
  const taken = new Map(numbers.map(shelf => [shelf, dividerSpans(now, shelf)]))

  const misfits = (copy: Placement, elevation: number) => {
    const { shelf, offset } = copy
    if (!numbers.includes(shelf)) return [`Shelf ${shelf} is removed.`]
    const fp = footprint(copy.dimensions, copy.orientation)
    const clear = clearHeight(now, shelf)
    const reasons: string[] = []
    if (elevation + fp.height > clear) {
      reasons.push(elevation
        ? `The stack is too tall: it reaches ${elevation + fp.height} mm here and shelf ${shelf} clears ${clear} mm.`
        : `Too tall: it stands ${fp.height} mm and shelf ${shelf} clears ${clear} mm.`)
    }
    if (fp.depth > now.depth + maxDepthOverhang) {
      reasons.push(`Too deep: it is ${fp.depth} mm and the ${now.depth} mm shelf allows ${maxDepthOverhang} mm of overhang.`)
    }
    if (offset + fp.width > now.width) {
      reasons.push(`Past the narrowed width: it ends at ${offset + fp.width} mm on a ${now.width} mm shelf.`)
    }
    const divider = dividerAt(now, shelf, offset, fp.width)
    if (divider) reasons.push(`Blocked by the divider at ${divider.offset} mm.`)
    return reasons
  }

  const preserved: Placement[] = []
  const leaving: { items: Placement[]; reasons: Map<string, string[]> }[] = []
  for (const shelf of shelfNumbers(was)) {
    for (const unit of shelfUnits(shelfRow(contents, shelf))) {
      const checks = unit.items.map(copy => misfits(copy, copy.elevation ?? 0))
      const first = checks.findIndex(reasons => reasons.length)
      const staying = first < 0 ? unit.items : unit.items.slice(0, first)
      preserved.push(...staying)
      if (staying.length) taken.get(shelf)!.push(spanOf(regroup(staying)))
      if (first < 0) continue
      const items = unit.items.slice(first)
      leaving.push({
        items,
        reasons: new Map(items.map((copy, i) => [copy.copyId,
          checks[first + i].length ? checks[first + i] : ['It rests on a book that no longer fits.']])),
      })
    }
  }

  // Dividers and preserved books are settled, so a surviving gap needs only its shelf and width.
  const gaps = rules.reservedGaps.filter(gap => numbers.includes(gap.shelf) &&
    gap.offset + gap.width <= now.width && !dividerAt(now, gap.shelf, gap.offset, gap.width))
  for (const gap of gaps) taken.get(gap.shelf)!.push(spanOf(gap))

  const settled = new Map<string, Placement>()
  /** Put a unit in the nearest opening, on its own shelf first. */
  const settle = (unit: ShelfUnit) => {
    const home = unit.items[0].shelf
    const spot = numbers
      .filter(shelf => shelfTakes(now, shelf, unit) && (shelf === home || !isShelfLocked(rules, shelf)))
      .sort((a, b) => Math.abs(a - home) - Math.abs(b - home) || a - b)
      .map(shelf => ({ shelf, offset: nearestOpening(taken.get(shelf)!, unit.width, unit.offset, now.width) }))
      .find((option): option is { shelf: number; offset: number } => option.offset !== undefined)
    if (!spot) return false
    taken.get(spot.shelf)!.push(spanOf({ offset: spot.offset, width: unit.width }))
    for (const copy of unit.items) settled.set(copy.copyId, { ...copy, ...spot })
    return true
  }
  if (mode === 'reflow') {
    for (const { items } of leaving) {
      if (settle(regroup(items)) || items[0].orientation !== 'stacked') continue
      // No room for the whole pile: stand its books up, or lay them down one by one.
      for (const copy of items) if (!settle(regroup([copy], 'upright'))) settle(regroup([copy]))
    }
  }

  const displaced = leaving.flatMap(({ items, reasons }) => items.map((copy): DisplacedVolume => {
    const to = settled.get(copy.copyId)
    return {
      bookId: copy.bookId, copyId: copy.copyId, title: titles.get(copy.bookId) ?? 'Book', from: copy,
      reasons: reasons.get(copy.copyId)!, locked: !!copy.locked || isShelfLocked(rules, copy.shelf),
      ...(to ? { outcome: 'reflowed' as const, to } : { outcome: 'unshelved' as const }),
    }
  }))
  const gone = new Set(displaced.filter(d => !d.to).map(d => d.copyId))
  const placements = library.placements.filter(p => !gone.has(p.copyId)).map(p => settled.get(p.copyId) ?? p)
  const check = validateRoomBookcases(bookcases)
  return {
    ...check, entry, bookcases, unchanged: false, materialOnly: false,
    status: check.problem ? 'blocked' : check.warning ? 'narrow' : 'valid',
    preserved, displaced, placements,
    droppedLocks: rules.lockedShelves.filter(shelf => !numbers.includes(shelf)),
    droppedGaps: rules.reservedGaps.filter(gap => !gaps.includes(gap)),
    protection: replaceCaseProtection(library.protection, caseId, {
      lockedShelves: rules.lockedShelves.filter(shelf => numbers.includes(shelf)), reservedGaps: gaps,
    }),
    groups: normalizeGroups(library.groups, placements),
  }
}
