import { bounds, obstacles, zones, type Point, type ZoneName } from './scene/layout'

const clearance = 0.18
const barriers = obstacles.map(o => ({
  minX: o.minX - clearance, maxX: o.maxX + clearance,
  minZ: o.minZ - clearance, maxZ: o.maxZ + clearance,
}))

export function canStand({ x, z }: Point) {
  return x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ &&
    !barriers.some(b => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ)
}

// Intersect the segment's parameter interval with both slabs of each obstacle.
// Testing the full segment prevents cutting a corner even during a slow frame.
function clear(a: Point, b: Point) {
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

const corners = barriers.flatMap(b =>
  [b.minX - 0.005, b.maxX + 0.005].flatMap(x =>
    [b.minZ - 0.005, b.maxZ + 0.005].map(z => ({ x, z }))),
).filter(canStand)

export function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.z - b.z)
}

// Shortest visible path around the fixed furnishings, from any walkable position.
export function route(from: Point, zone: ZoneName): Point[] {
  const goal = zones[zone]
  if (!canStand(from) || !canStand(goal)) return []
  if (clear(from, goal)) return [goal]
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
      if (length < cost(next) && clear(current, next)) {
        costs.set(next, length)
        previous.set(next, current)
      }
    }
  }
  return []
}

export function walk(from: Point, yaw: number, forward: number, right: number, metres: number) {
  const step = metres / Math.max(1, Math.hypot(forward, right))
  const x = from.x + (right * Math.cos(yaw) - forward * Math.sin(yaw)) * step
  const z = from.z - (forward * Math.cos(yaw) + right * Math.sin(yaw)) * step
  // Slide along walls without ever passing through a blocked diagonal.
  for (const to of [{ x, z }, { x, z: from.z }, { x: from.x, z }]) {
    if (canStand(to) && clear(from, to)) return to
  }
  return from
}
