import { occupiedWidth, type Placement } from '../nook'

// Reading Nook × Dark Academia floor plan. Metres, Y up, the entrance looks toward −Z.
// Kept free of Three.js so movement, collision and tests can use it without graphics.

export type Rect = { minX: number; maxX: number; minZ: number; maxZ: number }
export type Point = { x: number; z: number }
export type ZoneName = 'Entrance' | 'Armchair' | 'Window' | 'Bookcase'

/** Interior wall faces and ceiling. */
export const room = { minX: -2.4, maxX: 2.4, minZ: -4.2, maxZ: 1.2, height: 4.2 }

/** Area the eye may occupy, already kept 0.25 m clear of the wall faces. */
export const bounds: Rect = { minX: -2.15, maxX: 2.15, minZ: -3.95, maxZ: 0.95 }

/** Stone window bay cut into the back wall. */
export const windowBay = { minX: -1.95, maxX: 0.65, depth: 0.75, seatHeight: 0.58, spring: 2.2 }

export const armchair = { x: -1.35, z: -2.5, yaw: 0.69 }
/** Tripod tea table; `surface` is the height of its top, `yaw` turns its legs and fittings. */
export const teaTable = { x: -1.72, z: -1.51, radius: 0.33, height: 0.66, surface: 0.665, yaw: 1.06 }

/**
 * Where the reading desk copy lies on the tea table, as in the approved concept: flat, front
 * cover up, beside the teacup with its spine toward the Armchair stop. `yaw` turns the
 * book's spine (local +Z) about +Y; its head lies on the reader's left. The footprint fits
 * the 220 × 150 mm desk limit and clears the saucer by 21 mm and the lamp foot and vase by more.
 */
export const deskBook = (() => {
  const local = { x: 0.186, z: -0.01, yaw: 0.05 }
  const c = Math.cos(teaTable.yaw), s = Math.sin(teaTable.yaw)
  return {
    x: teaTable.x + c * local.x + s * local.z,
    z: teaTable.z - s * local.x + c * local.z,
    y: teaTable.surface,
    yaw: teaTable.yaw + local.yaw,
    /** Largest copy the desk takes, in millimetres. */
    limit: { height: 220, depth: 150, thickness: 30 },
  }
})()

/**
 * Carved walnut case standing against the right wall and facing −X. Shelf 1 is the top
 * shelf; slot offsets run left to right as seen from the front (toward +Z).
 */
export const bookcase = {
  /** Back of the case, held 35 mm off the panelling to clear the chair rail. */
  x: 2.365, z: -1.8, depth: 0.3, outerWidth: 0.74,
  /** Clear interior width: the 300 mm slot run centred, with room beside it for bookends. */
  innerWidth: 0.56, slotMargin: 0.13,
}

export const DEFAULT_BOOKCASE_ID = 'main-bookcase'
/** Compass direction the open shelves look toward; north is −Z, toward the window. */
export type BookcaseFacing = 'west' | 'east' | 'north' | 'south'
export const bookcaseFacings: readonly BookcaseFacing[] = ['west', 'north', 'east', 'south']
/** One loaded bookcase. `x` and `z` mark the middle of its back, in metres. */
export type Bookcase = { id: string; name: string; x: number; z: number; facing: BookcaseFacing }
export type BookcasePose = Pick<Bookcase, 'x' | 'z' | 'facing'>

export const defaultBookcase: Bookcase = {
  id: DEFAULT_BOOKCASE_ID, name: 'Walnut bookcase', x: bookcase.x, z: bookcase.z, facing: 'west',
}
const defaultBookcases = [defaultBookcase]

/** Furnished bookcases. A library that never moved one stores nothing; an empty list means none stand here. */
export function activeBookcases(bookcases?: Bookcase[]): Bookcase[] {
  return bookcases ?? defaultBookcases
}

export function facingYaw(facing: BookcaseFacing) {
  return { west: -Math.PI / 2, east: Math.PI / 2, north: Math.PI, south: 0 }[facing]
}

/** Unit vector pointing out of the open shelves. */
export function facingNormal(facing: BookcaseFacing): Point {
  const yaw = facingYaw(facing)
  return { x: Math.round(Math.sin(yaw)), z: Math.round(Math.cos(yaw)) }
}

const mm = (metres: number) => Math.round(metres * 1000) / 1000

/** Plinth from 35 mm behind the back (clear of the chair rail) to 335 mm in front, 800 mm wide. */
const plinth = { back: 0.035, front: 0.335, half: 0.4 }

/** Rectangle reaching `front` metres ahead of the back and `back` metres behind it. */
function extent({ x, z, facing }: BookcasePose, front: number, back: number, half: number): Rect {
  const n = facingNormal(facing)
  const along = Math.abs(n.x)
  const across = Math.abs(n.z)
  return {
    minX: mm(x - half * across - (n.x < 0 ? front : back) * along),
    maxX: mm(x + half * across + (n.x > 0 ? front : back) * along),
    minZ: mm(z - half * along - (n.z < 0 ? front : back) * across),
    maxZ: mm(z + half * along + (n.z > 0 ? front : back) * across),
  }
}

export function bookcaseFootprint(pose: BookcasePose): Rect {
  return extent(pose, plinth.front, plinth.back, plinth.half)
}

/** Clear floor needed to stand at the shelves and draw out a book. */
export function bookcaseAccess(pose: BookcasePose): Rect {
  return extent(pose, plinth.front + 0.55, -plinth.front, 0.32)
}

export function overlaps(a: Rect, b: Rect) {
  return a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ
}

/** Support the outermost copy on the side with more free shelf space. */
export function bookend(placed: Placement[], shelf: number) {
  const row = placed.filter(p => p.shelf === shelf)
  if (!row.length) return
  const start = bookcase.slotMargin - bookcase.innerWidth / 2
  const left = start + Math.min(...row.map(p => p.offset)) / 1000
  const right = start + Math.max(...row.map(p => p.offset + occupiedWidth(p))) / 1000
  return left + right > 0 ? { x: left, side: -1 } : { x: right, side: 1 }
}

/** Furnishings and architecture that stay where they are. */
export const fixedObstacles: (Rect & { name: string })[] = [
  // Turned toward the room (rotated footprint, enclosed).
  { name: 'armchair', minX: -2.04, maxX: -0.66, minZ: -3.19, maxZ: -1.81 },
  // Tripod table with the brass lamp standing on it.
  { name: 'tea table', minX: teaTable.x - 0.37, maxX: teaTable.x + 0.37, minZ: teaTable.z - 0.38, maxZ: teaTable.z + 0.38 },
  // Stone seat projecting from the bay.
  { name: 'window seat', minX: -1.95, maxX: 0.65, minZ: -4.95, maxZ: -4.14 },
]

/** Pilaster plinths standing proud of the panelling (see `buildRoom`). */
export const pilasters: Rect[] = [
  ...[[-4.2, -3.86], [-0.42, -0.08]].flatMap(([minZ, maxZ]) => [
    { minX: -2.4, maxX: -2.23, minZ, maxZ }, { minX: 2.23, maxX: 2.4, minZ, maxZ },
  ]),
  { minX: -2.4, maxX: -2.06, minZ: -4.2, maxZ: -4.03 },
  { minX: 0.82, maxX: 1.18, minZ: -4.2, maxZ: -4.03 },
  { minX: -2.4, maxX: -2.08, minZ: 1.03, maxZ: 1.2 },
  { minX: 2.08, maxX: 2.4, minZ: 1.03, maxZ: 1.2 },
]

/** Floor kept clear so each door can open, and where a reader stands to use it. */
export const doorways = {
  entrance: { clearance: { minX: -0.92, maxX: 0.32, minZ: 0.25, maxZ: 1.2 } as Rect, approach: { x: 0, z: 0.93 } as Point },
  inner: { clearance: { minX: 1.15, maxX: 2.25, minZ: -4.2, maxZ: -3.25 } as Rect, approach: { x: 1.7, z: -3.55 } as Point },
}

/** Physical footprints without a walking radius, for the bookcases as they stand. */
export function roomObstacles(bookcases?: Bookcase[]): Rect[] {
  return [...fixedObstacles, ...activeBookcases(bookcases).map(bookcaseFootprint)]
}

/** Footprints of the original arrangement. */
export const obstacles: Rect[] = roomObstacles()

/** Radius the reader keeps from any footprint. */
export const readerClearance = 0.18

/** Whether a reader fits at a point, given physical footprints. */
export function standable({ x, z }: Point, footprints: Rect[], clearance = readerClearance) {
  return x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ &&
    !footprints.some(o => x >= o.minX - clearance && x <= o.maxX + clearance &&
      z >= o.minZ - clearance && z <= o.maxZ + clearance)
}

/**
 * Where a reader stands to use a bookcase: 1.015 m from its back, or nearer or farther when
 * something is in the way. Undefined when its shelves are obstructed or nowhere is clear.
 */
export function bookcaseApproach(pose: BookcasePose, footprints: Rect[]): Point | undefined {
  const access = bookcaseAccess(pose)
  if (access.minX < room.minX || access.maxX > room.maxX || access.minZ < room.minZ || access.maxZ > room.maxZ ||
      footprints.some(o => overlaps(access, o))) return undefined
  const n = facingNormal(pose.facing)
  return [1.015, 0.9, 0.8, 0.7, 0.6, 1.15, 1.3]
    .map(reach => ({ x: mm(pose.x + n.x * reach), z: mm(pose.z + n.z * reach) }))
    .find(point => standable(point, footprints))
}

export type RoomStop = { name: string; point: Point; caseId?: string }

/** Movement stops: the three fixed ones, then one in front of every reachable bookcase. */
export function roomStops(bookcases?: Bookcase[]): RoomStop[] {
  const footprints = roomObstacles(bookcases)
  return [
    ...(['Entrance', 'Armchair', 'Window'] as const).map(name => ({ name, point: zones[name] })),
    ...activeBookcases(bookcases).flatMap((entry, i) => {
      const point = bookcaseApproach(entry, footprints)
      return point ? [{ name: i ? `Case ${i + 1}` : 'Bookcase', point, caseId: entry.id }] : []
    }),
  ]
}

export function roomZones(bookcases?: Bookcase[]): Record<string, Point> {
  return Object.fromEntries(roomStops(bookcases).map(stop => [stop.name, stop.point]))
}

export const zones: Record<ZoneName, Point> = {
  Entrance: { x: 0, z: 0.93 },
  Armchair: { x: -0.26, z: -1.34 },
  Window: { x: -0.65, z: -3.55 },
  Bookcase: { x: 1.35, z: bookcase.z },
}

/** Poses that keep both doors and every route clear in an otherwise unchanged room. */
export const bookcasePresets: (BookcasePose & { id: string; label: string })[] = [
  { id: 'right-center', label: 'Right wall · center', x: bookcase.x, z: bookcase.z, facing: 'west' },
  { id: 'right-window', label: 'Right wall · near window', x: 2.365, z: -2.75, facing: 'west' },
  { id: 'right-front', label: 'Right wall · front', x: 2.365, z: 0.45, facing: 'west' },
  { id: 'front-right', label: 'Front wall · right of entrance', x: 1.25, z: 1.165, facing: 'north' },
  { id: 'front-left', label: 'Front wall · left of entrance', x: -1.55, z: 1.165, facing: 'north' },
  { id: 'left-front', label: 'Left wall · front', x: -2.365, z: 0.45, facing: 'east' },
]

/** Where a bookcase stands in words, such as `Right wall · facing West`. */
export function bookcaseLocation({ x, z, facing }: BookcasePose) {
  const wall = facing === 'west' && x > 2.3 ? 'Right wall'
    : facing === 'east' && x < -2.3 ? 'Left wall'
    : facing === 'north' && z > 1.1 ? 'Front wall'
    : facing === 'south' && z < -4.1 ? 'Back wall'
    : 'Open floor'
  return `${wall} · facing ${facing[0].toUpperCase()}${facing.slice(1)}`
}

export const eyeHeight = 1.23
/** Radians; negative looks down. */
export const initialPitch = -0.085
/** Radians about +Y (Three.js rotation.y); zero looks toward −Z, negative turns right. */
export const initialYaw = -0.008
/** Vertical field of view in degrees for desktop aspect ratios. */
export const fov = 60
