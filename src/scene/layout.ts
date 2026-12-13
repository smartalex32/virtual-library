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
export const teaTable = { x: -1.95, z: -1.42, radius: 0.33, height: 0.66 }

/**
 * Carved walnut case standing against the right wall and facing −X. Shelf 1 is the top
 * shelf; slot offsets run left to right as seen from the front (toward +Z).
 */
export const bookcase = {
  /** Back of the case, held 35 mm off the panelling to clear the chair rail. */
  x: 2.365, z: -1.6, depth: 0.3, outerWidth: 0.74,
  /** Clear interior width: the 300 mm slot run centred, with room beside it for bookends. */
  innerWidth: 0.56, slotMargin: 0.13,
}

/** Physical footprints of furnishings and fixed architecture, without a walking radius. */
export const obstacles: Rect[] = [
  // Armchair, turned toward the room (rotated footprint, enclosed).
  { minX: -2.04, maxX: -0.66, minZ: -3.19, maxZ: -1.81 },
  // Tripod tea table with the brass lamp standing on it.
  { minX: -2.32, maxX: -1.58, minZ: -1.8, maxZ: -1.04 },
  // Bookcase on its plinth.
  { minX: 2.03, maxX: 2.4, minZ: -1.98, maxZ: -1.22 },
  // Stone window seat projecting from the bay.
  { minX: -1.95, maxX: 0.65, minZ: -4.95, maxZ: -4.14 },
]

export const zones: Record<ZoneName, Point> = {
  Entrance: { x: 0, z: 0.93 },
  Armchair: { x: -0.4, z: -1.5 },
  Window: { x: -0.65, z: -3.55 },
  Bookcase: { x: 1.35, z: -1.6 },
}

export const eyeHeight = 1.23
/** Radians; negative looks down. */
export const initialPitch = -0.085
/** Radians about +Y (Three.js rotation.y); zero looks toward −Z, negative turns right. */
export const initialYaw = -0.04
/** Vertical field of view in degrees for desktop aspect ratios. */
export const fov = 60
