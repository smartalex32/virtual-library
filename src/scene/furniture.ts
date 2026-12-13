// Furnishings: the oxblood club chair with its tartan throw, the tripod tea table with tea,
// berries and brass lamp, the carved walnut bookcase, sconce, candles and rug.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { capsule, drape, roundedBox, transformed, union, type Sdf } from './cloth'
import { Batch, cuspedLancet, lathe, m4, pointedArch } from './geometry'
import type { Materials } from './materials'
import { armchair, bookcase, teaTable } from './layout'
import type { Rng } from './textures'

type Add = (g: THREE.BufferGeometry, m: THREE.Material, local: THREE.Matrix4, uv?: 'box' | 'boxV' | 'keep') => void

function adder(batch: Batch, parent: THREE.Matrix4): Add {
  return (g, m, local, uv = 'box') => {
    batch.add(g, m, parent.clone().multiply(local), { uv })
    g.dispose()
  }
}

/** Extrudes a plan shape (x, −z) upward from y0. */
function upward(shape: THREE.Shape, y0: number, depth: number, bevel: number, bevelSize = bevel, curveSegments = 28) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth, curveSegments, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize, bevelSegments: 4,
  })
  g.rotateX(-Math.PI / 2)
  g.translate(0, y0, 0)
  return g
}

export type Fixtures = {
  lamp: THREE.Vector3
  sconce: THREE.Vector3
  candles: THREE.Vector3[]
  shadows: Shadow[]
  extras: THREE.Object3D[]
}
export type Shadow = { x: number; y: number; z: number; w: number; d: number; ry: number; round: boolean; opacity: number }

// ── Armchair ────────────────────────────────────────────────────────────────
// Chesterfield club chair in aged oxblood leather: rolled scroll arms edged in nailheads,
// a deep-buttoned back with a rolled top, a domed seat cushion and turned walnut feet.
// Local frame: +Z faces the room, the footprint stays within ±0.49 m.

const armTop = 0.7

/** Cross-section of the right arm (x, y): inner wall, a scroll rolling outward, outer panel. */
function armProfile(s: 1 | -1) {
  const shape = new THREE.Shape()
  const m = (x: number, y: number) => shape.moveTo(s * x, y)
  const l = (x: number, y: number) => shape.lineTo(s * x, y)
  const b = (a: number, b2: number, c: number, d: number, e: number, f: number) => shape.bezierCurveTo(s * a, b2, s * c, d, s * e, f)
  m(0.305, 0.14); l(0.445, 0.14); l(0.445, 0.5)
  b(0.47, 0.55, 0.475, 0.64, 0.44, armTop - 0.015)
  b(0.4, armTop + 0.02, 0.33, armTop + 0.01, 0.31, armTop - 0.05)
  b(0.3, armTop - 0.08, 0.305, armTop - 0.12, 0.305, 0.56)
  shape.closePath()
  return shape
}

/** Side profile of the back (−z, y): a raked inner face rising to a rolled top. */
function backProfile() {
  const shape = new THREE.Shape()
  shape.moveTo(0.225, 0.14)
  shape.lineTo(0.225, 0.5)
  shape.lineTo(0.28, 0.94)
  shape.bezierCurveTo(0.29, 1.02, 0.34, 1.07, 0.39, 1.065)
  shape.bezierCurveTo(0.45, 1.06, 0.47, 1.0, 0.455, 0.93)
  shape.lineTo(0.445, 0.14)
  shape.closePath()
  return shape
}

/** How far the back's sides wrap forward around the sitter. */
const wrap = (x: number) => 0.07 * (x / 0.48) ** 2

const pillowFrame = () => m4(-0.1, 0.7, -0.115, -0.42, 0.32, 0.08)
const pillowSize = 0.38

/** The chair's shape for the throw to rest on, in the chair frame. */
function chairCollider(): Sdf {
  const parts: Sdf[] = [
    // Solid to the floor so nothing escapes underneath.
    roundedBox([0, 0.17, 0.01], [0.46, 0.2, 0.43], 0.04),
    roundedBox([0, 0.445, 0.1], [0.3, 0.075, 0.33], 0.05),
    roundedBox([0, 0.6, -0.325], [0.48, 0.46, 0.14], 0.05),
    capsule([-0.4, 0.99, -0.39], [0.4, 0.99, -0.39], 0.106),
    transformed(roundedBox([0, 0, 0], [pillowSize / 2, pillowSize / 2, 0.06], 0.04), pillowFrame()),
  ]
  for (const s of [-1, 1]) {
    parts.push(roundedBox([s * 0.38, 0.4, 0.07], [0.097, 0.28, 0.41], 0.03))
    parts.push(capsule([s * 0.39, armTop - 0.065, -0.33], [s * 0.39, armTop - 0.065, 0.46], 0.092))
  }
  const all = union(...parts)
  // The back's sides wrap forward; bend space to match.
  return (x, y, z) => all(x, y, z - (z < -0.15 ? wrap(x) : 0))
}

function buildArmchair(batch: Batch, mat: Materials, shadows: Shadow[]) {
  const C = m4(armchair.x, 0, armchair.z, 0, armchair.yaw)
  const add = adder(batch, C)

  // Turned feet with brass castor cups.
  const foot = lathe([[0, 0.015], [0.028, 0.015], [0.034, 0.03], [0.042, 0.06], [0.044, 0.085], [0.036, 0.11], [0.04, 0.14], [0, 0.14]], 18)
  const castor = lathe([[0, 0], [0.026, 0], [0.032, 0.008], [0.032, 0.02], [0, 0.02]], 16)
  for (const [x, z] of [[-0.38, -0.36], [0.38, -0.36], [-0.38, 0.36], [0.38, 0.36]]) {
    batch.add(foot, mat.walnut, C.clone().multiply(m4(x, 0, z)), { uv: 'boxV' })
    batch.add(castor, mat.agedBrass, C.clone().multiply(m4(x, 0, z)))
    const p = new THREE.Vector3(x, 0, z).applyMatrix4(C)
    shadows.push({ x: p.x, y: 0.0135, z: p.z, w: 0.22, d: 0.22, ry: 0, round: true, opacity: 0.85 })
  }
  foot.dispose(); castor.dispose()

  // Seat base and domed cushion.
  add(new RoundedBoxGeometry(0.92, 0.25, 0.86, 3, 0.04), mat.leather, m4(0, 0.255, 0.01))
  const cushion = new RoundedBoxGeometry(0.6, 0.13, 0.66, 4, 0.05)
  const cp = cushion.getAttribute('position')
  for (let i = 0; i < cp.count; i++) {
    const x = cp.getX(i), y = cp.getY(i), z = cp.getZ(i)
    if (y > 0) cp.setY(i, y + 0.022 * (1 - (x / 0.3) ** 2) * (1 - (z / 0.33) ** 2))
  }
  cushion.computeVertexNormals()
  add(cushion, mat.leather, m4(0, 0.44, 0.1))
  // Piping along the cushion's front edge.
  add(new THREE.CapsuleGeometry(0.008, 0.56, 2, 6), mat.leather, m4(0, 0.5, 0.43, 0, 0, Math.PI / 2))

  // Rolled arms with proud scroll panels outlined in nailheads.
  const nail = new THREE.SphereGeometry(0.006, 6, 4)
  for (const s of [-1, 1] as const) {
    const arm = new THREE.ExtrudeGeometry(armProfile(s), { depth: 0.74, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.02, bevelSegments: 4, curveSegments: 14 })
    add(arm, mat.leather, m4(0, 0, -0.3))
    const outline = armProfile(s).getSpacedPoints(44)
    const cx = s * 0.375, cy = 0.42
    const panel = new THREE.Shape(outline.map(p => new THREE.Vector2(cx + (p.x - cx) * 0.9, cy + (p.y - cy) * 0.94)))
    add(new THREE.ExtrudeGeometry(panel, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2, curveSegments: 14 }), mat.leather, m4(0, 0, 0.47))
    for (const p of outline) {
      if (p.y < 0.16) continue
      batch.add(nail, mat.brass, C.clone().multiply(m4(cx + (p.x - cx) * 0.98, cy + (p.y - cy) * 0.985, 0.474)))
    }
    for (let z = 0.42; z > -0.3; z -= 0.026) batch.add(nail, mat.brass, C.clone().multiply(m4(s * 0.468, 0.17, z)))
  }
  for (let x = -0.44; x <= 0.441; x += 0.026) {
    batch.add(nail, mat.brass, C.clone().multiply(m4(x, 0.17, 0.444)))
  }
  nail.dispose()

  // Back, wrapping forward at the sides.
  const back = new THREE.ExtrudeGeometry(backProfile(), { depth: 0.92, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 4, curveSegments: 16 })
  back.rotateY(Math.PI / 2)
  back.translate(-0.46, 0, 0)
  const bp = back.getAttribute('position')
  for (let i = 0; i < bp.count; i++) bp.setZ(i, bp.getZ(i) + wrap(bp.getX(i)))
  add(back, mat.leather, new THREE.Matrix4())

  // Deep-buttoned panel on the inside of the back, puffed between the buttons.
  const cols = 28, rows = 20, pw = 0.6, y0 = 0.52, y1 = 0.95
  const tuft = new THREE.PlaneGeometry(1, 1, cols, rows)
  const tp = tuft.getAttribute('position')
  for (let i = 0; i < tp.count; i++) {
    const u = tp.getX(i) + 0.5, v = tp.getY(i) + 0.5
    const x = (u - 0.5) * pw, y = y0 + v * (y1 - y0)
    const face = -0.205 - (y - 0.5) / 0.44 * 0.055 + wrap(x)
    const puff = 0.014 * Math.abs(Math.sin(u * Math.PI * 5)) * Math.abs(Math.sin(v * Math.PI * 4)) * Math.sin(Math.PI * Math.min(1, u * 8, (1 - u) * 8)) ** 0.3
    tp.setXYZ(i, x, y, face + 0.01 + puff)
  }
  tuft.computeVertexNormals()
  add(tuft, mat.tufted, new THREE.Matrix4(), 'keep')
  const button = new THREE.SphereGeometry(0.009, 8, 6)
  for (let r = 0; r <= 4; r++) for (let k = 0; k <= 5; k++) {
    const u = k / 5, v = r / 4
    if ((r + k) % 2) continue
    if (u <= 0 || u >= 1 || v <= 0 || v >= 1) continue
    const x = (u - 0.5) * pw, y = y0 + v * (y1 - y0)
    batch.add(button, mat.leather, C.clone().multiply(m4(x, y, -0.205 - (y - 0.5) / 0.44 * 0.055 + wrap(x) + 0.01)))
  }
  button.dispose()

  // Embroidered cushion in the left corner.
  add(pillow(pillowSize), mat.linen, pillowFrame(), 'keep')

  // Tartan throw draped over the back and down the right arm.
  const throwGeo = drapeThrow()
  batch.add(throwGeo, mat.tartan, C, { uv: 'keep' })
  throwGeo.dispose()

  shadows.push({ x: armchair.x, y: 0.0135, z: armchair.z, w: 1.45, d: 1.42, ry: armchair.yaw, round: false, opacity: 0.9 })
}

/** The throw, simulated onto the chair in the chair's frame. */
function drapeThrow() {
  return drape({
    path: [
      [0.28, 0.8, -0.58], [0.28, 1.12, -0.5], [0.29, 1.15, -0.36], [0.31, 1.0, -0.2],
      [0.36, 0.84, -0.02], [0.39, 0.8, 0.2], [0.4, 0.76, 0.42], [0.41, 0.62, 0.56],
      [0.42, 0.36, 0.6],
    ].map(([x, y, z]) => new THREE.Vector3(x, y, z)),
    across: new THREE.Vector3(1, 0, 0),
    width: 0.56, spacing: 0.027, collider: chairCollider(), thickness: 0.014,
  })
}

/** A square feather cushion: two puffed faces meeting at a seam, corners pinched in. */
function pillow(size: number) {
  const n = 18
  const positions: number[] = [], uvs: number[] = [], index: number[] = []
  for (const face of [1, -1]) {
    const base = positions.length / 3
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const u = i / n * 2 - 1, v = j / n * 2 - 1
      const t = 0.09 * Math.sqrt(Math.max(0, (1 - u ** 4) * (1 - v ** 4)))
      positions.push(u * size / 2 * (1 - 0.07 * v * v), v * size / 2 * (1 - 0.07 * u * u), face * t)
      uvs.push(face > 0 ? i / n : 1 - i / n, j / n)
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = base + j * (n + 1) + i, b = a + n + 1
      if (face > 0) index.push(a, a + 1, b, b, a + 1, b + 1)
      else index.push(a, b, a + 1, b, b + 1, a + 1)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

// ── Tea table, tea, berries and lamp ────────────────────────────────

const tableTop = 0.665

function buildTable(batch: Batch, mat: Materials, rng: Rng, shadows: Shadow[], extras: THREE.Object3D[]) {
  const yaw = 1.06
  const T = m4(teaTable.x, 0, teaTable.z, 0, yaw)
  const add = adder(batch, T)
  const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(T)

  add(lathe([[0, 0.635], [0.3, 0.635], [0.322, 0.64], [0.332, 0.65], [0.334, 0.656], [0.327, 0.662], [0.31, tableTop], [0, tableTop]], 56), mat.walnut, new THREE.Matrix4())
  add(lathe([[0, 0.2], [0.05, 0.2], [0.056, 0.24], [0.036, 0.3], [0.03, 0.34], [0.06, 0.4], [0.068, 0.44], [0.05, 0.48], [0.032, 0.53], [0.03, 0.57], [0.046, 0.6], [0.072, 0.62], [0.095, 0.635], [0, 0.635]], 24), mat.walnut, new THREE.Matrix4(), 'boxV')
  const leg = new THREE.Shape()
  leg.moveTo(0.03, 0.31)
  leg.bezierCurveTo(0.14, 0.3, 0.2, 0.07, 0.36, 0.045)
  leg.quadraticCurveTo(0.385, 0.03, 0.37, 0)
  leg.lineTo(0.315, 0)
  leg.bezierCurveTo(0.2, 0.02, 0.12, 0.2, 0.03, 0.205)
  leg.closePath()
  for (let k = 0; k < 3; k++) {
    const g = new THREE.ExtrudeGeometry(leg, { depth: 0.034, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2, curveSegments: 16 })
    g.translate(0, 0, -0.017)
    const a = k * Math.PI * 2 / 3 + 0.5
    add(g, mat.walnut, m4(0, 0, 0, 0, a))
    add(new THREE.SphereGeometry(0.016, 10, 8), mat.agedBrass, m4(0, 0, 0, 0, a).multiply(m4(0.352, 0.016, 0)))
    const toe = at(Math.cos(a) * 0.35, 0, -Math.sin(a) * 0.35)
    shadows.push({ x: toe.x, y: 0.002, z: toe.z, w: 0.22, d: 0.22, ry: 0, round: true, opacity: 0.7 })
  }
  shadows.push({ x: teaTable.x, y: 0.002, z: teaTable.z, w: 1.15, d: 1.15, ry: 0, round: true, opacity: 0.55 })

  // Teacup on its saucer.
  const cup = m4(0.12, tableTop, 0.17)
  add(lathe([[0, 0.001], [0.05, 0.001], [0.074, 0.009], [0.08, 0.016], [0.076, 0.017], [0.05, 0.009], [0, 0.009]], 36), mat.porcelain, cup.clone())
  add(lathe([[0, 0.009], [0.022, 0.009], [0.025, 0.014], [0.034, 0.026], [0.043, 0.046], [0.047, 0.064], [0.045, 0.066], [0.042, 0.048], [0.033, 0.03], [0, 0.024]], 36), mat.porcelain, cup.clone())
  add(new THREE.TorusGeometry(0.046, 0.0016, 6, 36), mat.rim, cup.clone().multiply(m4(0, 0.0655, 0, Math.PI / 2)))
  add(new THREE.CircleGeometry(0.041, 24), mat.tea, cup.clone().multiply(m4(0, 0.055, 0, -Math.PI / 2)))
  add(new THREE.TorusGeometry(0.017, 0.0042, 8, 14, Math.PI * 1.3), mat.porcelain, cup.clone().multiply(m4(0.05, 0.042, 0, 0, 0, -Math.PI * 0.65)))
  const cp = at(0.12, tableTop, 0.17)
  shadows.push({ x: cp.x, y: tableTop + 0.001, z: cp.z, w: 0.19, d: 0.19, ry: 0, round: true, opacity: 0.55 })

  // Cut-crystal vase with winter berries.
  const vasePos = new THREE.Vector3(-0.17, tableTop, -0.1)
  const vase = new THREE.Mesh(lathe([[0.001, 0], [0.032, 0], [0.036, 0.02], [0.046, 0.055], [0.042, 0.095], [0.03, 0.118], [0.036, 0.13]], 12), mat.crystal)
  vase.geometry.applyMatrix4(T.clone().multiply(m4(vasePos.x, vasePos.y, vasePos.z)))
  vase.geometry.computeVertexNormals()
  vase.renderOrder = 3
  extras.push(vase)
  const leafPlane = new THREE.PlaneGeometry(1, 1)
  leafPlane.translate(0, 0.45, 0)
  const berry = new THREE.SphereGeometry(0.0085, 8, 6)
  for (let s = 0; s < 9; s++) {
    const a = rng() * Math.PI * 2, lean = 0.05 + rng() * 0.12, h = 0.2 + rng() * 0.17
    const tip = new THREE.Vector3(vasePos.x + Math.cos(a) * lean, tableTop + h, vasePos.z + Math.sin(a) * lean)
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(vasePos.x, tableTop + 0.02, vasePos.z),
      new THREE.Vector3(vasePos.x + Math.cos(a) * lean * 0.2, tableTop + h * 0.6, vasePos.z + Math.sin(a) * lean * 0.2),
      tip,
    )
    add(new THREE.TubeGeometry(curve, 8, 0.0022, 4), mat.twig, new THREE.Matrix4())
    for (let b = 0; b < 5; b++) {
      batch.add(berry, mat.berry, T.clone().multiply(m4(tip.x + (rng() - 0.5) * 0.03, tip.y + (rng() - 0.5) * 0.025, tip.z + (rng() - 0.5) * 0.03)))
    }
    for (let l = 0; l < 3; l++) {
      const p = curve.getPoint(0.55 + l * 0.15)
      batch.add(leafPlane, mat.ivy, T.clone().multiply(m4(p.x, p.y, p.z, rng() * 1.2 - 0.6, rng() * 6.3, rng() * 1.4 - 0.7, 0.035 + rng() * 0.015)), { uv: 'keep' })
    }
  }
  berry.dispose(); leafPlane.dispose()

  // Brass reading lamp arching toward the chair.
  const base = new THREE.Vector3(-0.17, tableTop, 0.06)
  add(lathe([[0, 0], [0.072, 0], [0.078, 0.006], [0.07, 0.016], [0.04, 0.024], [0.02, 0.034], [0.014, 0.05], [0, 0.05]], 32), mat.brass, m4(base.x, base.y, base.z))
  const top = tableTop + 0.69
  add(new THREE.CylinderGeometry(0.011, 0.011, top - tableTop - 0.05, 12), mat.brass, m4(base.x, (tableTop + 0.05 + top) / 2, base.z))
  for (const y of [tableTop + 0.06, tableTop + 0.4, top - 0.02]) add(new THREE.CylinderGeometry(0.014, 0.014, 0.012, 14), mat.brass, m4(base.x, y, base.z))
  add(new THREE.SphereGeometry(0.018, 14, 10), mat.brass, m4(base.x, top, base.z))
  const end = new THREE.Vector3(base.x + 0.5, top + 0.06, base.z + 0.02)
  const arm = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(base.x, top, base.z),
    new THREE.Vector3(base.x + 0.22, top + 0.16, base.z + 0.01),
    end,
  )
  add(new THREE.TubeGeometry(arm, 24, 0.0105, 10), mat.brass, new THREE.Matrix4())
  add(new THREE.SphereGeometry(0.016, 12, 8), mat.brass, m4(end.x, end.y, end.z))
  // Bell shade, mouth down and tipped toward the chair.
  const shadeLocal = m4(end.x + 0.04, end.y - 0.12, end.z, 0, 0, 0.42)
  const bell: [number, number][] = [[0.018, 0.13], [0.03, 0.127], [0.05, 0.11], [0.08, 0.075], [0.11, 0.035], [0.128, 0.008], [0.132, 0]]
  // Profile runs top to bottom; reversed so the brass faces outward.
  add(lathe([...bell].reverse(), 40), mat.brass, shadeLocal.clone())
  add(new THREE.TorusGeometry(0.132, 0.004, 6, 40), mat.brass, shadeLocal.clone().multiply(m4(0, 0, 0, Math.PI / 2)))
  const inner = new THREE.Mesh(lathe(bell.map(([r, y]) => [r * 0.96, y * 0.96] as [number, number]), 40), mat.shade)
  inner.geometry.applyMatrix4(T.clone().multiply(shadeLocal))
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 12), mat.flame)
  bulb.geometry.applyMatrix4(T.clone().multiply(shadeLocal).multiply(m4(0, 0.008, 0)))
  extras.push(inner, bulb)
  const lb = at(base.x, base.y, base.z)
  shadows.push({ x: lb.x, y: tableTop + 0.001, z: lb.z, w: 0.2, d: 0.2, ry: 0, round: true, opacity: 0.6 })
  return new THREE.Vector3(0, 0.03, 0).applyMatrix4(T.clone().multiply(shadeLocal))
}

// ── Bookcase ───────────────────────────────────────────────────────────────
// A low, broad walnut case on a moulded plinth with bracket feet: panelled base with two
// Gothic arched panels, three open shelves between colonnette pilasters, a pierced arcade
// under the cornice. The slot run sits centred between brass bookends.

/** Surface heights of shelves 1 (top) to 3, in the case's local frame. */
export const shelfTops = [1.1, 0.81, 0.52]
export const bookcaseFrame = () => m4(bookcase.x, 0, bookcase.z, 0, -Math.PI / 2)
/** Z of the spines' front faces in the case frame (local +Z faces the room). */
export const spineFront = 0.282
/** Height of the case top, where the candlesticks stand. */
const caseTop = 1.5

function buildBookcase(batch: Batch, mat: Materials, shadows: Shadow[]) {
  const B = bookcaseFrame()
  const add = adder(batch, B)
  const IW = bookcase.innerWidth, D = bookcase.depth
  const OW = bookcase.outerWidth, side = (OW - IW) / 2
  const sideX = IW / 2 + side / 2, pilX = OW / 2 - 0.03

  // Plinth with ogee bracket feet and a scalloped apron.
  add(new RoundedBoxGeometry(OW + 0.03, 0.08, D + 0.005, 2, 0.008), mat.walnut, m4(0, 0.06, D / 2))
  const bracket = new THREE.Shape()
  bracket.moveTo(0, 0); bracket.lineTo(0.11, 0)
  bracket.bezierCurveTo(0.08, 0.02, 0.06, 0.05, 0.05, 0.1)
  bracket.lineTo(0, 0.1); bracket.closePath()
  for (const s of [-1, 1]) {
    const g = new THREE.ExtrudeGeometry(bracket, { depth: 0.045, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2, curveSegments: 10 })
    add(g, mat.walnut, m4(s * (OW / 2 + 0.012), 0, D - 0.04 + (s > 0 ? 0.045 : 0), 0, s > 0 ? Math.PI : 0))
  }
  const apron = new THREE.Shape()
  const aw = OW / 2 - 0.1
  apron.moveTo(-aw, 0.1); apron.lineTo(-aw, 0.04)
  apron.bezierCurveTo(-aw + 0.06, 0.04, -aw + 0.08, 0.07, -aw + 0.14, 0.07)
  apron.lineTo(aw - 0.14, 0.07)
  apron.bezierCurveTo(aw - 0.08, 0.07, aw - 0.06, 0.04, aw, 0.04)
  apron.lineTo(aw, 0.1); apron.closePath()
  add(new THREE.ExtrudeGeometry(apron, { depth: 0.02, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 2, curveSegments: 12 }), mat.walnut, m4(0, 0, D - 0.02))
  add(new RoundedBoxGeometry(OW + 0.05, 0.025, D + 0.03, 2, 0.008), mat.walnut, m4(0, 0.112, D / 2 + 0.005))
  shadows.push({ x: bookcase.x - D / 2 - 0.02, y: 0.002, z: bookcase.z, w: D + 0.44, d: OW + 0.54, ry: 0, round: false, opacity: 0.95 })

  // Panelled base: two pointed-arch fielded panels with cusped piercing.
  const baseTop = shelfTops[2] - 0.022
  const bh = baseTop - 0.125
  add(new RoundedBoxGeometry(OW - 0.02, bh, D - 0.01, 2, 0.006), mat.walnut, m4(0, 0.125 + bh / 2, (D - 0.01) / 2))
  const pw = IW / 2 - 0.06, ph = bh - 0.09
  for (const s of [-1, 1]) {
    const panel = new THREE.Shape()
    panel.moveTo(-pw / 2, 0); panel.lineTo(pw / 2, 0); panel.lineTo(pw / 2, ph - pw * 0.55)
    pointedArch(panel, -pw / 2, pw / 2, ph - pw * 0.55, pw * 0.75, true)
    panel.closePath()
    add(new THREE.ExtrudeGeometry(panel, { depth: 0.01, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.005, bevelSegments: 2, curveSegments: 14 }), mat.oak, m4(s * (pw / 2 + 0.03), 0.17, D - 0.004), 'boxV')
    const tracery = new THREE.Shape()
    const tw = pw * 0.62
    tracery.moveTo(-tw / 2, 0); tracery.lineTo(tw / 2, 0); tracery.lineTo(tw / 2, 0.09)
    pointedArch(tracery, -tw / 2, tw / 2, 0.09, tw * 0.75, true)
    tracery.closePath()
    tracery.holes.push(cuspedLancet(-tw / 2 + 0.018, -0.006, 0.02, 0.07), cuspedLancet(0.006, tw / 2 - 0.018, 0.02, 0.07))
    add(new THREE.ExtrudeGeometry(tracery, { depth: 0.006, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 1, curveSegments: 10 }), mat.walnut, m4(s * (pw / 2 + 0.03), 0.17 + ph - pw * 0.55 - 0.13, D + 0.012), 'boxV')
  }

  // Open shelving: warm back boards, sides, shelves with moulded lips.
  const openTop = caseTop - 0.13, sh = openTop - baseTop
  add(new THREE.BoxGeometry(IW, sh, 0.012, 3, 6, 1), mat.caseBack, m4(0, baseTop + sh / 2, 0.012), 'boxV')
  for (let k = 1; k < 4; k++) add(new THREE.BoxGeometry(0.004, sh, 0.004), mat.beam, m4(-IW / 2 + k * IW / 4, baseTop + sh / 2, 0.019))
  for (const s of [-1, 1]) {
    add(new RoundedBoxGeometry(side, sh + 0.02, D - 0.01, 2, 0.004), mat.walnut, m4(s * sideX, baseTop + sh / 2, (D - 0.01) / 2 + 0.005), 'boxV')
  }
  for (const y of shelfTops) {
    add(new THREE.BoxGeometry(IW, 0.022, D - 0.03, 8, 1, 6), mat.walnut, m4(0, y - 0.011, (D - 0.03) / 2 + 0.012))
    add(new RoundedBoxGeometry(IW, 0.03, 0.018, 2, 0.006), mat.walnut, m4(0, y - 0.013, D - 0.011))
    // A narrow brass string in the moulding catches the sconce light.
    add(new THREE.BoxGeometry(IW, 0.0018, 0.001), mat.agedBrass, m4(0, y - 0.01, D - 0.0018))
  }

  // Pilasters with colonnettes, bases and capitals framing the shelves.
  for (const s of [-1, 1]) {
    const x = s * pilX
    add(new RoundedBoxGeometry(0.06, caseTop - 0.125, 0.05, 2, 0.008), mat.walnut, m4(x, 0.125 + (caseTop - 0.125) / 2, D - 0.02), 'boxV')
    add(new THREE.CylinderGeometry(0.013, 0.013, sh - 0.1, 10), mat.oak, m4(x, baseTop + sh / 2, D + 0.012), 'boxV')
    for (const y of [baseTop + 0.04, openTop - 0.04]) add(new RoundedBoxGeometry(0.05, 0.026, 0.026, 2, 0.006), mat.oak, m4(x, y, D + 0.012))
    // Carved bracket under the cornice.
    const corbel = new THREE.Shape()
    corbel.moveTo(0, 0); corbel.lineTo(0.03, 0); corbel.quadraticCurveTo(0.03, 0.06, 0.06, 0.07); corbel.lineTo(0, 0.07); corbel.closePath()
    add(new THREE.ExtrudeGeometry(corbel, { depth: 0.05, bevelEnabled: false, curveSegments: 8 }), mat.walnut, m4(x - 0.025, openTop + 0.01, D + 0.03, 0, Math.PI / 2))
  }

  // Frieze with a pierced arcade, then a stepped cornice.
  const crest = new THREE.Shape()
  crest.moveTo(-IW / 2, 0); crest.lineTo(IW / 2, 0); crest.lineTo(IW / 2, 0.06); crest.lineTo(-IW / 2, 0.06); crest.closePath()
  const arches = 9, aw2 = IW / arches
  for (let k = 0; k < arches; k++) {
    const l = -IW / 2 + k * aw2 + 0.008
    crest.holes.push(cuspedLancet(l, l + aw2 - 0.016, 0.008, 0.026))
  }
  add(new THREE.ExtrudeGeometry(crest, { depth: 0.012, bevelEnabled: false, curveSegments: 8 }), mat.oak, m4(0, openTop - 0.045, D - 0.022), 'box')
  add(new RoundedBoxGeometry(OW, 0.08, D, 2, 0.006), mat.walnut, m4(0, openTop + 0.04, D / 2))
  add(new RoundedBoxGeometry(OW + 0.035, 0.022, D + 0.025, 2, 0.008), mat.walnut, m4(0, openTop + 0.091, D / 2 + 0.008))
  add(new RoundedBoxGeometry(OW + 0.06, 0.028, D + 0.045, 2, 0.01), mat.walnut, m4(0, caseTop - 0.014, D / 2 + 0.015))

  // Brass bookends just outside the slot run.
  const upright = new THREE.Shape()
  upright.moveTo(0, 0); upright.lineTo(0.12, 0); upright.lineTo(0.12, 0.035)
  upright.quadraticCurveTo(0.11, 0.12, 0.05, 0.15)
  upright.quadraticCurveTo(0.02, 0.168, 0, 0.16)
  upright.closePath()
  for (const y of shelfTops) {
    for (const s of [-1, 1]) {
      const x = s * (IW / 2 - bookcase.slotMargin + 0.004)
      const g = new THREE.ExtrudeGeometry(upright, { depth: 0.004, bevelEnabled: true, bevelSize: 0.0015, bevelThickness: 0.0015, bevelSegments: 1, curveSegments: 10 })
      g.rotateY(-Math.PI / 2)
      g.translate(s < 0 ? 0 : 0.004, 0, 0)
      add(g, mat.brass, m4(x, y, spineFront - 0.135))
      add(new THREE.BoxGeometry(0.035, 0.003, 0.12), mat.brass, m4(x + s * 0.02, y + 0.0015, spineFront - 0.075))
    }
  }
}

// ── Sconce, candles, rug ───────────────────────────────────────────────────

function buildLights(batch: Batch, mat: Materials, extras: THREE.Object3D[]) {
  const B = bookcaseFrame()
  // Wall sconce up and to the window side of the case.
  const S = B.clone().multiply(m4(-bookcase.outerWidth / 2 - 0.22, 1.98, -(2.4 - bookcase.x)))
  const add = adder(batch, S)
  add(lathe([[0, 0], [0.062, 0], [0.066, 0.008], [0.05, 0.018], [0.02, 0.026], [0, 0.028]], 28), mat.brass, m4(0, 0, 0, Math.PI / 2))
  const arm = new THREE.CubicBezierCurve3(
    new THREE.Vector3(0, -0.02, 0.025), new THREE.Vector3(0, -0.09, 0.12), new THREE.Vector3(0, 0.02, 0.2), new THREE.Vector3(0, 0.07, 0.19),
  )
  add(new THREE.TubeGeometry(arm, 20, 0.007, 8), mat.brass, new THREE.Matrix4())
  add(lathe([[0, 0], [0.012, 0], [0.026, 0.016], [0.028, 0.03], [0, 0.03]], 20), mat.brass, m4(0, 0.07, 0.19))
  const tulip: [number, number][] = [[0.026, 0], [0.04, -0.01], [0.06, -0.04], [0.07, -0.08], [0.074, -0.11], [0.078, -0.12]]
  const shade = new THREE.Mesh(lathe(tulip, 32), mat.shade)
  shade.geometry.applyMatrix4(S.clone().multiply(m4(0, 0.1, 0.19)))
  extras.push(shade)
  const sconce = new THREE.Vector3(0, 0.04, 0.19).applyMatrix4(S)

  // Two brass candlesticks on the crown.
  const candles: THREE.Vector3[] = []
  const flames: THREE.BufferGeometry[] = []
  const flameShape = lathe([[0, 0], [0.0055, 0.008], [0.0065, 0.016], [0.004, 0.03], [0, 0.042]], 10)
  for (const [x, scale, candle] of [[0.12, 1, 0.17], [0.25, 0.8, 0.13]] as const) {
    const C = B.clone().multiply(m4(x, caseTop, 0.15))
    const stick = lathe([[0, 0], [0.04, 0], [0.042, 0.008], [0.02, 0.022], [0.012, 0.05], [0.018, 0.07], [0.01, 0.09], [0.012, 0.12], [0.03, 0.13], [0.03, 0.136], [0.012, 0.14], [0, 0.14]], 20)
    stick.scale(1, scale, 1)
    batch.add(stick, mat.brass, C); stick.dispose()
    const h = 0.14 * scale
    const wax = new THREE.CylinderGeometry(0.0115, 0.012, candle, 16)
    batch.add(wax, mat.wax, C.clone().multiply(m4(0, h + candle / 2, 0))); wax.dispose()
    const drip = new THREE.SphereGeometry(0.004, 6, 4)
    for (let d = 0; d < 3; d++) batch.add(drip, mat.wax, C.clone().multiply(m4(Math.cos(d * 2.3) * 0.0115, h + candle - 0.01 - d * 0.012, Math.sin(d * 2.3) * 0.0115, 0, 0, 0, 1, 2.5, 1)))
    drip.dispose()
    const wick = new THREE.CylinderGeometry(0.0012, 0.0012, 0.01, 4)
    batch.add(wick, mat.twig, C.clone().multiply(m4(0, h + candle + 0.005, 0))); wick.dispose()
    const f = flameShape.clone()
    f.applyMatrix4(C.clone().multiply(m4(0, h + candle + 0.006, 0)))
    flames.push(f)
    candles.push(new THREE.Vector3(0, h + candle + 0.02, 0).applyMatrix4(C))
  }
  flameShape.dispose()
  const flameMesh = new THREE.Mesh(mergeFlames(flames), mat.flame)
  flames.forEach(f => f.dispose())
  flameMesh.name = 'candle flames'
  extras.push(flameMesh)
  return { sconce, candles, flameMesh }
}

function mergeFlames(parts: THREE.BufferGeometry[]) {
  const flat = parts.map(p => p.toNonIndexed())
  const count = flat.reduce((n, g) => n + g.getAttribute('position').count, 0)
  const pos = new Float32Array(count * 3)
  let o = 0
  for (const g of flat) { pos.set(g.getAttribute('position').array as Float32Array, o); o += g.getAttribute('position').array.length; g.dispose() }
  const merged = new THREE.BufferGeometry()
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  merged.computeVertexNormals()
  return merged
}

export const rugArea = { x: -0.05, z: -1.95, w: 2.0, d: 3.2 }

function buildRug(batch: Batch, mat: Materials) {
  const { x, z, w, d } = rugArea
  batch.add(new THREE.BoxGeometry(w, 0.012, d, 1, 1, 1), mat.rug, m4(x, 0.006, z), { uv: 'keep' })
  mat.fringe.map!.repeat.set(10, 1)
  const fringe = new THREE.PlaneGeometry(w - 0.04, 0.07)
  for (const s of [-1, 1]) batch.add(fringe, mat.fringe, m4(x, 0.004, z + s * (d / 2 + 0.035), -Math.PI / 2, s < 0 ? Math.PI : 0), { uv: 'keep' })
  fringe.dispose()
}

export function buildFurniture(batch: Batch, mat: Materials, rng: Rng): Fixtures {
  const shadows: Shadow[] = []
  const extras: THREE.Object3D[] = []
  buildRug(batch, mat)
  buildArmchair(batch, mat, shadows)
  const lamp = buildTable(batch, mat, rng, shadows, extras)
  buildBookcase(batch, mat, shadows)
  const { sconce, candles } = buildLights(batch, mat, extras)
  shadows.push({ x: (-1.95 + 0.65) / 2, y: 0.002, z: -4.12, w: 2.8, d: 0.3, ry: 0, round: false, opacity: 0.45 })
  return { lamp, sconce, candles, shadows, extras }
}
