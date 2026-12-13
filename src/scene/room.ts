// Architecture: floor, ceiling and beams, panelled walls, the stone window bay with cusped
// tracery and window seat, pilasters, mouldings, two doors and ivy on the sill.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { Batch, cuspedLancet, foil, m4, moulding, pointedArch, archApex } from './geometry'
import type { Materials } from './materials'
import { room, windowBay } from './layout'
import type { Rng } from './textures'

const { minX, maxX, minZ, maxZ, height } = room
const W = maxX - minX, D = maxZ - minZ
const midZ = (minZ + maxZ) / 2
export const arch = {
  x0: windowBay.minX, x1: windowBay.maxX, spring: windowBay.spring, radius: 1.75,
  get apex() { return archApex(this.x0, this.x1, this.spring, this.radius) },
}
const glassZ = minZ - windowBay.depth + 0.09

type Wall = 'back' | 'front' | 'left' | 'right'
/** Transform whose +X runs along the wall face from `from` and whose +Z points into the room. */
function along(wall: Wall, from: number, y: number) {
  switch (wall) {
    case 'back': return m4(from, y, minZ)
    case 'front': return m4(-from, y, maxZ, 0, Math.PI)
    case 'left': return m4(minX, y, -from, 0, Math.PI / 2)
    case 'right': return m4(maxX, y, from, 0, -Math.PI / 2)
  }
}

const skirting: [number, number][] = [[0, 0], [0.028, 0], [0.028, 0.15], [0.018, 0.17], [0.018, 0.185], [0, 0.2]]
const cornice: [number, number][] = [[0, 0], [0.025, 0], [0.025, 0.05], [0.07, 0.1], [0.09, 0.1], [0.09, 0.17], [0.13, 0.23], [0.15, 0.23], [0.15, 0.3], [0, 0.3]]
const rail: [number, number][] = [[0, 0], [0.02, 0], [0.03, 0.02], [0.03, 0.05], [0.02, 0.07], [0, 0.07]]

function run(batch: Batch, mat: THREE.Material, profile: [number, number][], wall: Wall, from: number, to: number, y: number) {
  const g = moulding(profile, to - from)
  batch.add(g, mat, along(wall, from, y))
  g.dispose()
}

/** Pilaster with base, capital and an engaged colonnette, standing against a wall. */
function pilaster(batch: Batch, mat: Materials, matrix: THREE.Matrix4, width = 0.28) {
  const parts: [THREE.BufferGeometry, THREE.Matrix4][] = [
    [new RoundedBoxGeometry(width, height, 0.1, 2, 0.01), m4(0, height / 2, 0.05)],
    [new RoundedBoxGeometry(width + 0.08, 0.26, 0.15, 2, 0.015), m4(0, 0.13, 0.075)],
    [new RoundedBoxGeometry(width + 0.1, 0.1, 0.17, 2, 0.015), m4(0, 3.32, 0.085)],
    [new RoundedBoxGeometry(width + 0.04, 0.06, 0.14, 2, 0.01), m4(0, 3.24, 0.07)],
    [new THREE.CylinderGeometry(0.035, 0.035, 2.98, 10), m4(0, 0.26 + 1.49, 0.115)],
    [new THREE.TorusGeometry(0.04, 0.012, 6, 12), m4(0, 0.3, 0.115, Math.PI / 2)],
    [new THREE.TorusGeometry(0.04, 0.012, 6, 12), m4(0, 3.18, 0.115, Math.PI / 2)],
  ]
  for (const [g, local] of parts) {
    batch.add(g, mat.walnut, matrix.clone().multiply(local), { uv: 'boxV' })
    g.dispose()
  }
}

/** Panelled oak door with a pointed upper panel pair and a brass ring handle. */
export function door(batch: Batch, mat: Materials, matrix: THREE.Matrix4, w = 0.95, h = 2.3) {
  const add = (g: THREE.BufferGeometry, m: THREE.Material, local: THREE.Matrix4, uv: 'box' | 'boxV' = 'boxV') => {
    batch.add(g, m, matrix.clone().multiply(local), { uv }); g.dispose()
  }
  add(new RoundedBoxGeometry(w, h, 0.05, 2, 0.008), mat.oak, m4(0, h / 2, 0.02))
  for (const s of [-1, 1]) add(new RoundedBoxGeometry(0.12, h + 0.12, 0.07, 2, 0.012), mat.walnut, m4(s * (w / 2 + 0.06), (h + 0.12) / 2, 0.035))
  add(new RoundedBoxGeometry(w + 0.26, 0.16, 0.09, 2, 0.015), mat.walnut, m4(0, h + 0.1, 0.045), 'box')
  const pw = w * 0.34
  for (const s of [-1, 1]) {
    const x = s * w * 0.22
    add(new RoundedBoxGeometry(pw, 0.5, 0.02, 2, 0.006), mat.oak, m4(x, 0.42, 0.05))
    add(new RoundedBoxGeometry(pw, 0.5, 0.02, 2, 0.006), mat.oak, m4(x, 1.05, 0.05))
    const shape = new THREE.Shape()
    shape.moveTo(-pw / 2, 0); shape.lineTo(pw / 2, 0); shape.lineTo(pw / 2, 0.4)
    pointedArch(shape, -pw / 2, pw / 2, 0.4, pw * 0.75, true)
    shape.closePath()
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 1, curveSegments: 12 })
    add(g, mat.oak, m4(x, 1.45, 0.045))
  }
  // Ring handle on an escutcheon.
  const hx = w / 2 - 0.12
  add(new THREE.CylinderGeometry(0.045, 0.045, 0.01, 16), mat.agedBrass, m4(hx, 1.0, 0.05, Math.PI / 2), 'box')
  add(new THREE.TorusGeometry(0.045, 0.007, 8, 20), mat.agedBrass, m4(hx, 0.96, 0.065), 'box')
  add(new THREE.SphereGeometry(0.016, 10, 8), mat.agedBrass, m4(hx, 1.0, 0.06), 'box')
}

export function buildRoom(batch: Batch, mat: Materials, rng: Rng) {
  // Floor and ceiling, tessellated so the baked light has vertices to land on.
  const floor = new THREE.PlaneGeometry(W, D, 24, 27)
  batch.add(floor, mat.floor, m4(0, 0, midZ, -Math.PI / 2))
  batch.add(floor, mat.ceiling, m4(0, height, midZ, Math.PI / 2))
  floor.dispose()
  for (const z of [0.55, -1.5, -3.55]) {
    const beam = new RoundedBoxGeometry(W, 0.28, 0.22, 2, 0.02)
    batch.add(beam, mat.beam, m4(0, height - 0.14, z))
    beam.dispose()
    for (const x of [minX, maxX]) {
      const corbel = new RoundedBoxGeometry(0.16, 0.34, 0.2, 2, 0.02)
      batch.add(corbel, mat.beam, m4(x + Math.sign(-x) * 0.08, height - 0.45, z), { uv: 'boxV' })
      corbel.dispose()
    }
  }

  // Slim ribs and gilt fillets break up the span of ceiling above the entrance.
  const rib = new RoundedBoxGeometry(0.084, 0.12, D, 2, 0.014)
  const fillet = new THREE.BoxGeometry(0.017, 0.006, D)
  for (const x of [-1.7, -0.57, 0.57, 1.7]) {
    batch.add(rib, mat.walnut, m4(x, height - 0.06, midZ))
    batch.add(fillet, mat.agedBrass, m4(x, height - 0.121, midZ))
  }
  rib.dispose()
  fillet.dispose()

  // Panelled side and front walls.
  const side = new THREE.PlaneGeometry(D, height, 18, 14)
  batch.add(side, mat.panel, m4(minX, height / 2, midZ, 0, Math.PI / 2))
  batch.add(side, mat.panel, m4(maxX, height / 2, midZ, 0, -Math.PI / 2))
  side.dispose()
  const front = new THREE.PlaneGeometry(W, height, 16, 14)
  batch.add(front, mat.panel, m4(0, height / 2, maxZ, 0, Math.PI), { offset: [0.3, 0] })
  front.dispose()
  // Panelling beside the window bay, holding the inner door.
  const woodFrom = 1.0
  const rightBack = new THREE.PlaneGeometry(maxX - woodFrom, height, 6, 14)
  batch.add(rightBack, mat.panel, m4((woodFrom + maxX) / 2, height / 2, minZ), { offset: [0.1, 0] })
  rightBack.dispose()

  // Stone wall with the window bay cut through it; the cut's sides form the deep reveal.
  const { x0, x1, spring, radius } = arch
  const wall = new THREE.Shape()
  wall.moveTo(minX, 0); wall.lineTo(x0, 0); wall.lineTo(x0, spring)
  pointedArch(wall, x0, x1, spring, radius)
  wall.lineTo(x1, 0); wall.lineTo(woodFrom, 0); wall.lineTo(woodFrom, height); wall.lineTo(minX, height); wall.closePath()
  const wallGeo = new THREE.ExtrudeGeometry(wall, { depth: windowBay.depth, bevelEnabled: false, curveSegments: 40 })
  batch.add(wallGeo, mat.stone, m4(0, 0, minZ - windowBay.depth))
  wallGeo.dispose()

  // Raised arch moulding framing the bay.
  const t = 0.16
  const ring = new THREE.Shape()
  ring.moveTo(x0 - t, 0); ring.lineTo(x0 - t, spring)
  pointedArch(ring, x0 - t, x1 + t, spring, radius + t)
  ring.lineTo(x1 + t, 0); ring.lineTo(x1, 0); ring.lineTo(x1, spring)
  pointedArch(ring, x0, x1, spring, radius, true)
  ring.lineTo(x0, 0); ring.closePath()
  const ringGeo = new THREE.ExtrudeGeometry(ring, { depth: 0.05, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.03, bevelSegments: 3, curveSegments: 48 })
  batch.add(ringGeo, mat.dressed, m4(0, 0, minZ + 0.005))
  ringGeo.dispose()
  // Inner roll moulding just inside the reveal.
  const roll = new THREE.Shape()
  const ti = 0.05
  roll.moveTo(x0, windowBay.seatHeight); roll.lineTo(x0, spring)
  pointedArch(roll, x0, x1, spring, radius)
  roll.lineTo(x1, windowBay.seatHeight); roll.lineTo(x1 - ti, windowBay.seatHeight); roll.lineTo(x1 - ti, spring)
  pointedArch(roll, x0 + ti, x1 - ti, spring, radius - ti, true)
  roll.lineTo(x0 + ti, windowBay.seatHeight); roll.closePath()
  const rollGeo = new THREE.ExtrudeGeometry(roll, { depth: 0.04, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2, curveSegments: 48 })
  batch.add(rollGeo, mat.dressed, m4(0, 0, glassZ + 0.2))
  rollGeo.dispose()

  // Window seat.
  const seatDepth = windowBay.depth + 0.04
  const seat = new THREE.BoxGeometry(x1 - x0, windowBay.seatHeight - 0.06, seatDepth, 8, 2, 3)
  batch.add(seat, mat.stone, m4((x0 + x1) / 2, (windowBay.seatHeight - 0.06) / 2, minZ - windowBay.depth + seatDepth / 2))
  seat.dispose()
  // Turn the stone grain continuously over the rounded nosing of each sill block.
  const block = (x1 - x0) / 4
  const slab = new RoundedBoxGeometry(block - 0.002, 0.065, seatDepth + 0.05, 3, 0.009)
  const pos = slab.getAttribute('position'), uv = slab.getAttribute('uv')
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (pos.getX(i) + pos.getY(i) * 0.15) / 0.21, (pos.getY(i) - pos.getZ(i)) / 0.21)
  }
  for (let i = 0; i < 4; i++) {
    batch.add(slab, mat.dressed, m4(x0 + block * (i + 0.5), windowBay.seatHeight - 0.03, minZ - windowBay.depth + (seatDepth + 0.05) / 2), { uv: 'keep' })
  }
  slab.dispose()

  // Tracery: four slender cusped lights, paired under foiled heads, with a great quatrefoil
  // and a small trefoil in the arch. Thin bars so the court reads through the glass.
  const xc = (x0 + x1) / 2
  const frame = 0.07, mullion = 0.07
  const tracery = new THREE.Shape()
  tracery.moveTo(x0, windowBay.seatHeight); tracery.lineTo(x0, spring)
  pointedArch(tracery, x0, x1, spring, radius)
  tracery.lineTo(x1, windowBay.seatHeight); tracery.closePath()
  const lw = (x1 - x0 - frame * 2 - mullion * 3) / 4
  const lightLeft = (i: number) => x0 + frame + i * (lw + mullion)
  for (let i = 0; i < 4; i++) {
    tracery.holes.push(cuspedLancet(lightLeft(i), lightLeft(i) + lw, windowBay.seatHeight + 0.05, spring + 0.45))
  }
  for (const i of [1, 3]) tracery.holes.push(foil(lightLeft(i) - mullion / 2, 3.2, 4, 0.11, 0.12, Math.PI / 4))
  tracery.holes.push(foil(xc, 3.5, 4, 0.13, 0.14, Math.PI / 2))
  tracery.holes.push(foil(xc, 3.06, 3, 0.06, 0.07, -Math.PI / 2))
  const traceryGeo = new THREE.ExtrudeGeometry(tracery, { depth: 0.09, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2, curveSegments: 20 })
  batch.add(traceryGeo, mat.dressed, m4(0, 0, glassZ - 0.045), { offset: [0.2, 0.4] })
  traceryGeo.dispose()
  // Sill drip with a stone lip in front of the glass.
  const lip = new RoundedBoxGeometry(x1 - x0, 0.04, 0.12, 2, 0.01)
  batch.add(lip, mat.dressed, m4(xc, windowBay.seatHeight + 0.02, glassZ + 0.1))
  lip.dispose()

  // Pilasters at the bay and wall corners.
  pilaster(batch, mat, m4(minX + 0.16, 0, minZ))
  pilaster(batch, mat, m4(woodFrom, 0, minZ))
  for (const z of [minZ + 0.17, -0.25]) {
    pilaster(batch, mat, m4(minX, 0, z, 0, Math.PI / 2), 0.24)
    pilaster(batch, mat, m4(maxX, 0, z, 0, -Math.PI / 2), 0.24)
  }
  for (const x of [minX + 0.14, maxX - 0.14]) pilaster(batch, mat, m4(x, 0, maxZ, 0, Math.PI), 0.24)

  // Skirting, chair rail and cornice.
  const runs: [Wall, number, number][] = [
    ['left', -maxZ, -minZ], ['right', minZ, maxZ],
    ['back', minX, x0 - t - 0.02],
    ['front', -maxX, -0.33], ['front', 0.93, -minX],
  ]
  for (const [w, a, b] of runs) run(batch, mat.walnut, skirting, w, a, b, 0)
  for (const [w, a, b] of runs) if (w !== 'back' || a > 0) run(batch, mat.walnut, rail, w, a, b, 0.92)
  for (const [w, a, b] of [['left', -maxZ, -minZ], ['right', minZ, maxZ], ['back', minX, maxX], ['front', -maxX, -minX]] as const) {
    run(batch, mat.walnut, cornice, w, a, b, height - 0.3)
  }

  // Doors: one beside the bay and the entrance behind the reader.
  door(batch, mat, m4(1.7, 0, minZ), 0.86)
  door(batch, mat, m4(-0.3, 0, maxZ, 0, Math.PI), 1.0, 2.35)

  ivy(batch, mat, rng)
}

/** Window glass with leaded quarries; unbatched because it is transparent. */
export function windowGlass(mat: Materials) {
  const { x0, x1, apex } = arch
  const h = apex - windowBay.seatHeight
  mat.glass.map!.repeat.set((x1 - x0) / 0.32, h / 0.42)
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, h), mat.glass)
  glass.position.set((x0 + x1) / 2, windowBay.seatHeight + h / 2, glassZ)
  glass.renderOrder = 2
  return glass
}

/** Ivy trailing from the right of the sill down the seat front and up the jamb. */
function ivy(batch: Batch, mat: Materials, rng: Rng) {
  const leaf = new THREE.PlaneGeometry(1, 1)
  leaf.translate(0, 0.45, 0)
  const sill = windowBay.seatHeight
  const front = minZ + 0.09
  const strands: THREE.Vector3[][] = []
  for (let s = 0; s < 6; s++) {
    const x = 0.12 + rng() * 0.43
    const hang = 0.06 + rng() * 0.21
    strands.push([
      new THREE.Vector3(x - 0.1, sill + 0.01, minZ - 0.55 + rng() * 0.2),
      new THREE.Vector3(x, sill + 0.05, minZ - 0.1),
      new THREE.Vector3(x, sill + 0.026, front),
      new THREE.Vector3(x + (rng() - 0.5) * 0.1, sill - 0.04, front + 0.02),
      new THREE.Vector3(x + (rng() - 0.5) * 0.15, sill - hang, front + 0.03),
      new THREE.Vector3(x + (rng() - 0.5) * 0.2, Math.max(0.05, sill - hang * 1.6), front + 0.04),
    ])
  }
  // Branches fan out from the corner, resting on the ledge before turning up.
  for (let s = 0; s < 13; s++) {
    const z = minZ - 0.47 + rng() * 0.45
    const reach = rng() * 0.65
    strands.push([
      new THREE.Vector3(0.54, sill + 0.02, minZ - 0.32),
      new THREE.Vector3(0.49 - reach / 2, sill + 0.08, z),
      new THREE.Vector3(0.52 - reach, sill + (0.12 + rng() * 0.23) * (1 - reach), z + 0.05),
    ])
  }
  for (let s = 0; s < 3; s++) {
    const z = minZ - 0.6 + rng() * 0.4
    strands.push([
      new THREE.Vector3(windowBay.maxX - 0.02, sill + 0.01, z),
      new THREE.Vector3(windowBay.maxX - 0.03, sill + 0.16 + rng() * 0.14, z + 0.05),
      new THREE.Vector3(windowBay.maxX - 0.02, sill + 0.35 + rng() * 0.21, z + (rng() - 0.5) * 0.2),
    ])
  }
  for (const pts of strands) {
    const curve = new THREE.CatmullRomCurve3(pts)
    const stem = new THREE.TubeGeometry(curve, 20, 0.004, 4)
    batch.add(stem, mat.twig, new THREE.Matrix4())
    stem.dispose()
    const count = Math.ceil(curve.getLength() / 0.035)
    for (let i = 0; i < count; i++) {
      const t = (i + rng() * 0.5) / count
      const p = curve.getPointAt(Math.min(1, t))
      const size = 0.073 + rng() * 0.051
      const tilt = p.y < sill ? Math.PI : 0
      const m = m4(p.x, p.y, p.z, -0.8 + rng() * 1.4, (rng() - 0.5) * 2.6, tilt + (i % 2 ? 1 : -1) * (0.3 + rng()), size)
      batch.add(leaf, mat.ivy, m, { uv: 'keep' })
    }
  }
  leaf.dispose()
}
