import { expect, test } from 'vitest'
import { canStand, route, walk } from './navigation'
import { bounds, zones, type ZoneName } from './scene/layout'

test('every movement zone is reachable around the furniture, including from behind the chair', () => {
  for (const name of Object.keys(zones) as ZoneName[]) {
    for (let x = bounds.minX; x <= bounds.maxX; x += .25) {
      for (let z = bounds.minZ; z <= bounds.maxZ; z += .25) {
        let p = { x, z }
        if (!canStand(p)) continue
        const path = route(p, name)
        expect(path.at(-1)).toEqual(zones[name])
        for (const end of path) {
          const safe = Array.from({ length: 101 }, (_, i) => ({
            x: p.x + (end.x - p.x) * i / 100, z: p.z + (end.z - p.z) * i / 100,
          })).every(canStand)
          expect(safe).toBe(true)
          p = end
        }
      }
    }
  }
})

test('walk and strafe follow the view and cannot tunnel through furniture or walls', () => {
  const start = zones.Entrance
  expect(walk(start, -Math.PI / 2, 1, 0, 1).x).toBeCloseTo(start.x + 1)
  expect(walk(start, Math.PI / 2, 0, 1, 1).z).toBeCloseTo(start.z - 1)
  expect(walk(start, 0, -1, 0, 1)).toEqual(start)
  const beforeChair = { x: -1.2, z: -1 }
  expect(walk(beforeChair, 0, 1, 0, 2.6)).toEqual(beforeChair)
  expect(walk(zones.Bookcase, 0, 0, 1, .75)).toEqual(zones.Bookcase)
})
