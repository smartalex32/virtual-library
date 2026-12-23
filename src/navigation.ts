import {
  activeBookcases, bookcaseFootprint, fixedObstacles, readerClearance, roomZones, standable,
  type Bookcase, type Point, type Rect,
} from './scene/layout'

type Plan = { barriers: Rect[]; corners: Point[] }

const pad = (o: Rect, by: number): Rect => ({ minX: o.minX - by, maxX: o.maxX + by, minZ: o.minZ - by, maxZ: o.maxZ + by })

// Walking asks every frame, so keep one plan per arrangement. `extraClearance` widens the
// berth around the bookcases alone, to tell a comfortable passage from a squeeze.
const plans = new WeakMap<Bookcase[], Map<number, Plan>>()
function planFor(bookcases: Bookcase[] | undefined, extraClearance: number): Plan {
  const active = activeBookcases(bookcases)
  const known = plans.get(active) ?? new Map<number, Plan>()
  plans.set(active, known)
  const saved = known.get(extraClearance)
  if (saved) return saved
  const barriers = [
    ...fixedObstacles.map(o => pad(o, readerClearance)),
    ...active.map(entry => pad(bookcaseFootprint(entry), readerClearance + extraClearance)),
  ]
  const corners = barriers.flatMap(b =>
    [b.minX - 0.005, b.maxX + 0.005].flatMap(x =>
      [b.minZ - 0.005, b.maxZ + 0.005].map(z => ({ x, z }))),
  ).filter(point => standable(point, barriers, 0))
  const plan = { barriers, corners }
  known.set(extraClearance, plan)
  return plan
}

export function canStand(point: Point): boolean
export function canStand(point: Point, bookcases: Bookcase[] | undefined, extraClearance?: number): boolean
export function canStand(point: Point, bookcases?: unknown, extraClearance?: number) {
  // Array callbacks such as `points.every(canStand)` pass an index here instead of bookcases.
  const room = Array.isArray(bookcases) ? bookcases as Bookcase[] : undefined
  const extra = typeof extraClearance === 'number' ? extraClearance : 0
  return standable(point, planFor(room, extra).barriers, 0)
}

// Intersect the segment's parameter interval with both slabs of each obstacle.
// Testing the full segment prevents cutting a corner even during a slow frame.
function clear(a: Point, b: Point, barriers: Rect[]) {
  return !barriers.some(box => {
    let start = 0, end = 1
    function overlaps(from: number, to: number, min: number, max: number) {
      if (to === from) return from >= min && from <= max
      const near = (min - from) / (to - from)
      const far = (max - from) / (to - from)
      start = Math.max(start, Math.min(near, far))
      end = Math.min(end, Math.max(near, far))
      return start <= end
    }
    return overlaps(a.x, b.x, box.minX, box.maxX) && overlaps(a.z, b.z, box.minZ, box.maxZ)
  })
}

export function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.z - b.z)
}

/** Shortest visible path to a named movement stop, from any walkable position. */
export function route(from: Point, zone: string, bookcases?: Bookcase[], extraClearance = 0): Point[] {
  const goal = roomZones(bookcases)[zone]
  return goal ? routeToPoint(from, goal, bookcases, extraClearance) : []
}

/** Shortest visible path around the furnishings, or nothing when no walking route exists. */
export function routeToPoint(from: Point, goal: Point, bookcases?: Bookcase[], extraClearance = 0): Point[] {
  const { barriers, corners } = planFor(bookcases, extraClearance)
  if (!standable(from, barriers, 0) || !standable(goal, barriers, 0)) return []
  if (clear(from, goal, barriers)) return [goal]
  const pending = new Set([from, ...corners, goal])
  const costs = new Map([[from, 0]])
  const previous = new Map<Point, Point>()
  const cost = (p: Point) => costs.get(p) ?? Infinity
  while (pending.size) {
    const current = [...pending].reduce((a, b) => cost(a) < cost(b) ? a : b)
    if (!costs.has(current)) return []
    if (current === goal) {
      const path = []
      for (let p = goal; p !== from; p = previous.get(p)!) path.unshift(p)
      return path
    }
    pending.delete(current)
    for (const next of pending) {
      const length = cost(current) + distance(current, next)
      if (length < cost(next) && clear(current, next, barriers)) {
        costs.set(next, length)
        previous.set(next, current)
      }
    }
  }
  return []
}

export function walk(from: Point, yaw: number, forward: number, right: number, metres: number, bookcases?: Bookcase[]) {
  const step = metres / Math.max(1, Math.hypot(forward, right))
  const x = from.x + (right * Math.cos(yaw) - forward * Math.sin(yaw)) * step
  const z = from.z - (forward * Math.cos(yaw) + right * Math.sin(yaw)) * step
  // Slide along walls without ever passing through a blocked diagonal.
  const { barriers } = planFor(bookcases, 0)
  for (const to of [{ x, z }, { x, z: from.z }, { x: from.x, z }]) {
    if (standable(to, barriers, 0) && clear(from, to, barriers)) return to
  }
  return from
}
