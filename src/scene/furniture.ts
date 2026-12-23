// Furnishings: the oxblood club chair with its tartan throw, the tripod tea table with tea,
// berries and brass lamp, the carved walnut bookcase, sconce, candles and rug.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { drapeThrow } from './cloth'
import { Batch, cuspedLancet, lathe, m4, pointedArch } from './geometry'
import { bookcaseMaterials, type Materials } from './materials'
import {
  activeBookcases, armchair, bookcase, bookcaseDimensions3D, bookend, defaultBookcase, DIVIDER_THICKNESS,
  facingNormal, facingYaw, resolveBookcaseConfig, teaTable, type Bookcase, type BookcasePose,
} from './layout'
import { placementCaseId, type Placement } from '../nook'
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

const pillowFrame = () => m4(-0.088, 0.627, -0.031, -0.54, 0.29, 0.15)
const pillowSize = 0.38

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

  // Subdivide across the back so its centre recedes behind the upholstery.
  // Without these steps the extruder spans the two forward-curving ends with a flat face.
  const back = new THREE.ExtrudeGeometry(backProfile(), { depth: 0.92, steps: 10, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 4, curveSegments: 16 })
  back.rotateY(Math.PI / 2)
  back.translate(-0.46, 0, 0)
  const bp = back.getAttribute('position')
  for (let i = 0; i < bp.count; i++) bp.setZ(i, bp.getZ(i) + wrap(bp.getX(i)))
  back.computeVertexNormals()
  add(back, mat.leather, new THREE.Matrix4())

  // The texture has alternating rows of buttons at the intersections of a 5 × 4 grid.
  // Puff each diamond away from its two diagonal seams and sink the button wells.
  const cols = 60, rows = 40, pw = 0.81, y0 = 0.49, y1 = 1.025
  const face = (x: number, y: number) => -0.205 - (y - 0.5) * 0.125 + wrap(x)
  const tuft = new THREE.PlaneGeometry(1, 1, cols, rows)
  const tp = tuft.getAttribute('position')
  for (let i = 0; i < tp.count; i++) {
    const u = tp.getX(i) + 0.5, v = tp.getY(i) + 0.5
    const x = (u - 0.5) * pw, y = y0 + v * (y1 - y0)
    const a = Math.abs(Math.sin((5 * u + 4 * v) * Math.PI / 2))
    const b = Math.abs(Math.sin((5 * u - 4 * v) * Math.PI / 2))
    const seam = THREE.MathUtils.smoothstep(Math.min(u, v, 1 - u, 1 - v), 0, 0.085)
    const loft = 0.027 * Math.sqrt(a * b) + 0.017 * Math.min(1, a + b)
    tp.setXYZ(i, x, y, face(x, y) - 0.019 + seam * (0.026 + loft))
  }
  tuft.computeVertexNormals()
  add(tuft, mat.tufted, new THREE.Matrix4(), 'keep')
  const button = new THREE.SphereGeometry(0.013, 10, 6)
  for (let r = 0; r <= 4; r++) for (let k = 0; k <= 5; k++) {
    const u = k / 5, v = r / 4
    if ((r + k) % 2) continue
    if (u <= 0 || u >= 1 || v <= 0 || v >= 1) continue
    const x = (u - 0.5) * pw, y = y0 + v * (y1 - y0)
    batch.add(button, mat.leather, C.clone().multiply(m4(x, y, face(x, y) + 0.019, 0, 0, 0, 1, 1, 0.65)))
  }
  button.dispose()

  // Embroidered cushion in the left corner.
  add(pillow(pillowSize), mat.linen, pillowFrame(), 'keep')

  // Tight shadow under the cushion and a longer one under the folds on the seat.
  for (const [x, z, w, d, angle] of [[-0.08, 0.039, 0.47, 0.24, 0.29], [0.108, 0.22, 0.39, 0.46, 0]]) {
    const p = new THREE.Vector3(x, 0.509, z).applyMatrix4(C)
    shadows.push({ x: p.x, y: p.y, z: p.z, w, d, ry: armchair.yaw + angle, round: true, opacity: 0.85 })
  }

  // Tartan throw over the back, gathered into the seat and over the leading edge.
  const throwGeo = drapeThrow()
  batch.add(throwGeo, mat.tartan, C, { uv: 'keep' })
  throwGeo.dispose()

  shadows.push({ x: armchair.x, y: 0.0135, z: armchair.z, w: 1.45, d: 1.42, ry: armchair.yaw, round: false, opacity: 0.9 })
}

/** A soft lumbar cushion with a dipped top seam and gathers near each corner. */
function pillow(size: number) {
  const n = 18
  const positions: number[] = [], uvs: number[] = [], index: number[] = []
  for (const face of [1, -1]) {
    const base = positions.length / 3
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const u = i / n * 2 - 1, v = j / n * 2 - 1
      const loft = Math.sqrt(Math.max(0, (1 - u ** 4) * (1 - v ** 4)))
      const gathers = 0.018 * Math.sin(u * 13 + v * 4) * v ** 4
      const x = u * size / 2 * (1 - 0.085 * (1 - v * v))
      const y = v * size * 0.36 * (1 - 0.14 * (1 - u * u)) - 0.012 * Math.sin(3 * u + 0.6)
      const z = face * loft * (0.088 + gathers) + 0.028 * u * u
      positions.push(x, y, z)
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

const tableTop = teaTable.surface

// A pair of translucent curls share one tiny texture. Pivot at the tea surface
// so a sway of the upper plume never pulls its base away from the cup.
function teaSteam(origin: THREE.Vector3, extras: THREE.Object3D[]) {
  const canvas = document.createElement('canvas')
  canvas.width = 96
  canvas.height = 192
  const c = canvas.getContext('2d')!
  const fade = c.createLinearGradient(0, 0, 0, 192)
  fade.addColorStop(0, 'transparent')
  fade.addColorStop(0.56, '#fff4dc')
  fade.addColorStop(0.91, '#fff4dc')
  fade.addColorStop(1, 'transparent')
  c.strokeStyle = fade
  c.beginPath()
  c.moveTo(48, 192)
  c.bezierCurveTo(67, 145, 3, 148, 52, 94)
  c.bezierCurveTo(101, 40, 16, 43, 38, 0)
  for (let i = 1; i <= 10; i++) {
    c.lineWidth = 3 * i
    c.globalAlpha = 0.12
    c.stroke()
  }
  const map = new THREE.CanvasTexture(canvas)
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  for (const direction of [-1, 1]) {
    const steam = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthWrite: false, opacity: 0.42, toneMapped: false }))
    steam.center.set(0.5, 0)
    steam.position.copy(origin)
    steam.scale.set(0.082, 0.166 + direction * 0.023, 1)
    steam.material.rotation = direction * 0.12
    steam.renderOrder = 4
    if (!still) steam.onBeforeRender = () => {
      const t = performance.now() * 0.0016 + direction * 1.6
      steam.material.rotation = direction * 0.12 + Math.sin(t) * 0.12
      steam.material.opacity = 0.38 + Math.cos(t) * 0.16
    }
    extras.push(steam)
  }
}

function buildTable(batch: Batch, mat: Materials, rng: Rng, shadows: Shadow[], extras: THREE.Object3D[]) {
  const yaw = teaTable.yaw
  const T = m4(teaTable.x, 0, teaTable.z, 0, yaw)
  const add = adder(batch, T)
  const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(T)

  // Quarter-sawn veneer. Keep the flat top separate from the rolled edge so
  // interpolated normals on the rim cannot distort the reflection across it.
  const veneer = mat.walnut.clone()
  veneer.name = 'tea table veneer'
  veneer.color.set('#dcb697')
  veneer.userData.uv = [1.65, 0.19]
  veneer.normalScale.setScalar(0.065)
  veneer.roughness = 0.38
  add(new THREE.CircleGeometry(0.31, 64), veneer, m4(0, tableTop, 0, -Math.PI / 2))
  add(lathe([[0, 0.635], [0.265, 0.635], [0.274, 0.607], [0.295, 0.607], [0.3, 0.612], [0.304, 0.635], [0.322, 0.64], [0.332, 0.65], [0.334, 0.656], [0.327, 0.662], [0.31, tableTop]], 64), veneer, m4())
  for (const r of [0.294, 0.301]) add(new THREE.RingGeometry(r, r + 0.0016, 64), mat.agedBrass, m4(0, tableTop + 0.00035, 0, -Math.PI / 2))
  for (const [r, y] of [[0.055, 0.24], [0.037, 0.298], [0.033, 0.53], [0.034, 0.578]]) {
    add(new THREE.TorusGeometry(r, 0.006, 6, 24), veneer, m4(0, y, 0, Math.PI / 2))
  }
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
    add(new THREE.CylinderGeometry(0.02, 0.02, 0.05, 16), mat.agedBrass, m4(0, 0, 0, 0, a).multiply(m4(0.358, 0.02, 0, Math.PI / 2)))
    add(new THREE.SphereGeometry(0.008, 8, 6), mat.brass, m4(0, 0, 0, 0, a).multiply(m4(0.358, 0.02, 0, 0, 0, 0, 1, 1, 3.5)))
    const toe = at(Math.cos(a) * 0.35, 0, -Math.sin(a) * 0.35)
    shadows.push({ x: toe.x, y: 0.002, z: toe.z, w: 0.16, d: 0.11, ry: yaw + a, round: true, opacity: 1 })
    const legShadow = at(Math.cos(a) * 0.26, 0, -Math.sin(a) * 0.26)
    shadows.push({ x: legShadow.x, y: 0.002, z: legShadow.z, w: 0.48, d: 0.23, ry: yaw + a, round: true, opacity: 0.76 })
  }
  shadows.push({ x: teaTable.x, y: 0.002, z: teaTable.z, w: 1.15, d: 1.15, ry: 0, round: true, opacity: 0.55 })

  // Teacup on its saucer.
  const cup = m4(0.12, tableTop, 0.17)
  add(lathe([[0, 0.001], [0.05, 0.001], [0.074, 0.009], [0.08, 0.016], [0.076, 0.017], [0.05, 0.009], [0, 0.009]], 36), mat.porcelain, cup.clone())
  // Repeat a hand-painted sprig around the outside of the china, leaving
  // the inside clear. Lathe V advances by one step for each profile point.
  const china = mat.porcelain.clone()
  const motif = document.createElement('canvas')
  motif.width = 128
  motif.height = 256
  const brush = motif.getContext('2d')!
  brush.fillStyle = '#fff7e4'
  brush.fillRect(0, 0, 128, 256)
  for (const sign of [-1, 1]) {
    brush.strokeStyle = '#856233'
    brush.lineWidth = 3
    brush.beginPath()
    brush.moveTo(64, 184)
    brush.quadraticCurveTo(64 + sign * 28, 182, 64 + sign * 52, 151)
    brush.stroke()
    for (let i = 1; i <= 4; i++) {
      brush.fillStyle = i % 2 ? '#3a4b2b' : '#657341'
      brush.beginPath()
      brush.ellipse(64 + sign * 11 * i, 181 - i * i * 1.2 + (i % 2 ? -7 : 5), 10, 4, sign * (i % 2 ? 1.2 : 0.1), 0, Math.PI * 2)
      brush.fill()
    }
  }
  brush.fillStyle = '#922c20'
  brush.beginPath()
  brush.arc(64, 165, 7, 0, Math.PI * 2)
  brush.fill()
  china.map = new THREE.CanvasTexture(motif)
  china.map.colorSpace = THREE.SRGBColorSpace
  china.map.wrapS = THREE.RepeatWrapping
  china.map.repeat.x = 7
  add(lathe([[0, 0.009], [0.022, 0.009], [0.025, 0.014], [0.034, 0.026], [0.043, 0.046], [0.047, 0.064], [0.045, 0.066], [0.042, 0.048], [0.033, 0.03], [0, 0.024]], 36), china, cup, 'keep')
  for (const [r, y] of [[0.046, 0.0655], [0.024, 0.013], [0.078, 0.016]]) {
    add(new THREE.TorusGeometry(r, 0.0018, 6, 36), mat.brass, cup.clone().multiply(m4(0, y, 0, Math.PI / 2)))
  }
  add(new THREE.TorusGeometry(0.0458, 0.0012, 6, 36), mat.rim, cup.clone().multiply(m4(0, 0.06, 0, Math.PI / 2)))
  add(new THREE.CircleGeometry(0.044, 36), mat.tea, cup.clone().multiply(m4(0, 0.055, 0, -Math.PI / 2)))
  for (const side of [0, Math.PI]) {
    const handle = new THREE.CubicBezierCurve3(new THREE.Vector3(0.043, 0.054, 0), new THREE.Vector3(0.076, 0.09, 0), new THREE.Vector3(0.083, 0.024, 0), new THREE.Vector3(0.029, 0.022, 0))
    add(new THREE.TubeGeometry(handle, 16, 0.0032, 6), mat.brass, cup.clone().multiply(m4(0, 0, 0, 0, side)))
  }
  teaSteam(at(0.12, tableTop + 0.055, 0.17), extras)
  const cp = at(0.12, tableTop, 0.17)
  shadows.push({ x: cp.x, y: tableTop + 0.0006, z: cp.z, w: 0.236, d: 0.236, ry: 0, round: true, opacity: 1 })
  shadows.push({ x: cp.x, y: tableTop + 0.0095, z: cp.z, w: 0.115, d: 0.115, ry: 0, round: true, opacity: 0.88 })
  const cast = at(0.103, tableTop + 0.0006, 0.194)
  shadows.push({ x: cast.x, y: cast.y, z: cast.z, w: 0.214, d: 0.236, ry: yaw, round: true, opacity: 0.86 })

  // Cut-crystal vase with winter berries.
  const vasePos = new THREE.Vector3(-0.17, tableTop, -0.1)
  const cuts = document.createElement('canvas')
  cuts.width = 128
  cuts.height = 256
  const glass = cuts.getContext('2d')!
  glass.fillStyle = 'rgba(215,229,236,.09)'
  glass.fillRect(0, 0, 128, 256)
  // Pale and dark edges of the diamond cuts catch light against both
  // the darker wood behind the vase and the lit tabletop.
  for (let i = -2; i <= 3; i++) {
    for (const sign of [-1, 1]) {
      for (const offset of [0, 4]) {
        glass.strokeStyle = offset ? '#fff9e5' : '#513427'
        glass.lineWidth = offset ? 3 : 5
        glass.beginPath()
        glass.moveTo(i * 128 + offset, 215)
        glass.lineTo((i + sign * 2) * 128 + offset, 72)
        glass.stroke()
      }
    }
  }
  for (const y of [5, 50, 214, 231]) {
    glass.fillStyle = '#fff8e0'
    glass.fillRect(0, y, 128, 4)
  }
  mat.crystal.map = new THREE.CanvasTexture(cuts)
  mat.crystal.map.colorSpace = THREE.SRGBColorSpace
  mat.crystal.map.wrapS = THREE.RepeatWrapping
  mat.crystal.map.repeat.x = 9
  mat.crystal.opacity = 0.78
  mat.crystal.flatShading = true
  mat.crystal.emissive.set('#dbbc97')
  mat.crystal.emissiveIntensity = 0.42
  mat.crystal.emissiveMap = mat.crystal.map
  const vase = new THREE.Mesh(lathe([[0, 0], [0.032, 0], [0.035, 0.009], [0.041, 0.022], [0.046, 0.045], [0.046, 0.069], [0.042, 0.085], [0.034, 0.097], [0.026, 0.106], [0.025, 0.12], [0.032, 0.132], [0.029, 0.133]], 36), mat.crystal)
  const foot = at(vasePos.x, tableTop + 0.0006, vasePos.z)
  shadows.push({ x: foot.x, y: foot.y, z: foot.z, w: 0.155, d: 0.155, ry: 0, round: true, opacity: 0.95 })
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
    const curve = new THREE.CubicBezierCurve3(
      new THREE.Vector3(vasePos.x, tableTop + 0.02, vasePos.z),
      new THREE.Vector3(vasePos.x, tableTop + 0.17, vasePos.z),
      new THREE.Vector3(vasePos.x + Math.cos(a) * lean * 0.26, tableTop + h * 0.69, vasePos.z + Math.sin(a) * lean * 0.26),
      tip,
    )
    add(new THREE.TubeGeometry(curve, 8, 0.0022, 4), mat.twig, new THREE.Matrix4())
    for (let b = 0; b < 5; b++) {
      const p = curve.getPoint(0.72 + b * 0.07)
      const fruit = p.clone().add(new THREE.Vector3((rng() - 0.5) * 0.044, 0.008 + rng() * 0.016, (rng() - 0.5) * 0.044))
      add(new THREE.TubeGeometry(new THREE.LineCurve3(p, fruit), 1, 0.001, 3), mat.twig, m4())
      const size = 0.66 + (s + b) % 3 * 0.13
      batch.add(berry, mat.berry, T.clone().multiply(m4(fruit.x, fruit.y, fruit.z, 0, a, 0, size, size * 1.16, size)))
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
  const top = tableTop + 0.74
  add(new THREE.CylinderGeometry(0.011, 0.011, top - tableTop - 0.05, 12), mat.brass, m4(base.x, (tableTop + 0.05 + top) / 2, base.z))
  for (const y of [tableTop + 0.074, tableTop + 0.26, top - 0.052]) {
    add(lathe([[0.011, -0.03], [0.018, -0.026], [0.014, -0.019], [0.023, -0.005], [0.023, 0.004], [0.015, 0.012], [0.017, 0.018], [0.011, 0.021]], 18), mat.brass, m4(base.x, y, base.z))
    add(new THREE.TorusGeometry(0.018, 0.002, 5, 18), mat.agedBrass, m4(base.x, y - 0.026, base.z, Math.PI / 2))
  }
  const end = new THREE.Vector3(base.x + 0.5, top + 0.06, base.z + 0.02)
  const pivot = new THREE.Vector3(base.x, top, base.z)
  const hinge = end.clone().add(new THREE.Vector3(-0.065, 0.048, 0))
  for (const joint of [pivot, hinge]) {
    add(new THREE.CylinderGeometry(0.028, 0.028, 0.036, 20), mat.agedBrass, m4(joint.x, joint.y, joint.z, Math.PI / 2))
    add(new THREE.CylinderGeometry(0.019, 0.019, 0.043, 20), mat.brass, m4(joint.x, joint.y, joint.z, Math.PI / 2))
    add(new THREE.CylinderGeometry(0.009, 0.009, 0.05, 6), mat.agedBrass, m4(joint.x, joint.y, joint.z, Math.PI / 2))
  }
  for (const [from, to] of [[pivot, hinge], [hinge, end]]) {
    add(new THREE.TubeGeometry(new THREE.LineCurve3(from, to), 1, 0.01, 12), mat.brass, m4())
  }
  add(new THREE.SphereGeometry(0.021, 12, 8), mat.brass, m4(end.x, end.y, end.z))
  // Bell shade, mouth down and tipped toward the chair.
  const shadeLocal = m4(end.x, end.y, end.z, 0, -0.86, 0.46).multiply(m4(0, -0.13, 0))
  const bell: [number, number][] = [[0.018, 0.13], [0.03, 0.127], [0.033, 0.116], [0.06, 0.105], [0.089, 0.084], [0.112, 0.056], [0.128, 0.018], [0.132, 0]]
  // Profile runs top to bottom; reversed so the brass faces outward.
  add(lathe([...bell].reverse(), 40), mat.brass, shadeLocal.clone())
  add(new THREE.TorusGeometry(0.132, 0.004, 6, 40), mat.brass, shadeLocal.clone().multiply(m4(0, 0, 0, Math.PI / 2)))
  const lining = lathe(bell.map(([r, y]) => [r * 0.96, y * 0.96] as [number, number]), 40)
  const points = lining.getAttribute('position')
  const gold = new THREE.Color('#d38836'), glow = new THREE.Color('#ffe9a9')
  const colours = []
  for (let i = 0; i < points.count; i++) {
    colours.push(...gold.clone().lerp(glow, Math.sin(points.getY(i) * 23)).toArray())
  }
  lining.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
  const inner = new THREE.Mesh(lining, mat.shade)
  inner.geometry.applyMatrix4(T.clone().multiply(shadeLocal))
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 12), mat.bulb)
  bulb.geometry.applyMatrix4(T.clone().multiply(shadeLocal).multiply(m4(0, 0.008, 0)))
  extras.push(inner, bulb)
  const lb = at(base.x, base.y, base.z)
  shadows.push({ x: lb.x, y: tableTop + 0.0006, z: lb.z, w: 0.273, d: 0.273, ry: 0, round: true, opacity: 1 })
  return new THREE.Vector3(0, 0.03, 0).applyMatrix4(T.clone().multiply(shadeLocal))
}

// ── Bookcase ───────────────────────────────────────────────────────────────
// A low, broad walnut case on a moulded plinth with bracket feet: panelled base with two
// Gothic arched panels, three open shelves between colonnette pilasters, a pierced arcade
// under the cornice. The slot run sits centred between brass bookends.

/** Case frame to room: the origin is the middle of its back on the floor. */
export const bookcaseFrame = (pose: BookcasePose = defaultBookcase) => m4(pose.x, 0, pose.z, 0, facingYaw(pose.facing))
/** Turn from the approved right-wall case, whose contact shadows are laid out along the room's axes. */
export const bookcaseTurn = (pose: BookcasePose) => facingYaw(pose.facing) - facingYaw(defaultBookcase.facing)

/** Cases are built where the approved one stands, then carried whole to their place. */
function placeCase(batch: Batch, pose: BookcasePose) {
  batch.place = pose.x === defaultBookcase.x && pose.z === defaultBookcase.z && pose.facing === defaultBookcase.facing
    ? undefined : bookcaseFrame(pose).multiply(bookcaseFrame().invert())
}

function buildBookcase(batch: Batch, mat: Materials, entry: Bookcase, shadows: Shadow[]) {
  const B = bookcaseFrame()
  const add = adder(batch, B)
  const wood = bookcaseMaterials(mat, resolveBookcaseConfig(entry).finish)
  const { innerWidth: IW, outerWidth: OW, depth: D, shelfTops, baseTop, openTop, caseTop } = bookcaseDimensions3D(entry.config)
  const side = (OW - IW) / 2
  const sideX = IW / 2 + side / 2, pilX = OW / 2 - 0.03

  // Plinth with ogee bracket feet and a scalloped apron.
  add(new RoundedBoxGeometry(OW + 0.03, 0.08, D + 0.005, 2, 0.008), wood.body, m4(0, 0.06, D / 2))
  const bracket = new THREE.Shape()
  bracket.moveTo(0, 0); bracket.lineTo(0.11, 0)
  bracket.bezierCurveTo(0.08, 0.02, 0.06, 0.05, 0.05, 0.1)
  bracket.lineTo(0, 0.1); bracket.closePath()
  for (const s of [-1, 1]) {
    const g = new THREE.ExtrudeGeometry(bracket, { depth: 0.045, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2, curveSegments: 10 })
    add(g, wood.body, m4(s * (OW / 2 + 0.012), 0, D - 0.04 + (s > 0 ? 0.045 : 0), 0, s > 0 ? Math.PI : 0))
  }
  const apron = new THREE.Shape()
  const aw = OW / 2 - 0.1
  apron.moveTo(-aw, 0.1); apron.lineTo(-aw, 0.04)
  apron.bezierCurveTo(-aw + 0.06, 0.04, -aw + 0.08, 0.07, -aw + 0.14, 0.07)
  apron.lineTo(aw - 0.14, 0.07)
  apron.bezierCurveTo(aw - 0.08, 0.07, aw - 0.06, 0.04, aw, 0.04)
  apron.lineTo(aw, 0.1); apron.closePath()
  add(new THREE.ExtrudeGeometry(apron, { depth: 0.02, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 2, curveSegments: 12 }), wood.body, m4(0, 0, D - 0.02))
  add(new RoundedBoxGeometry(OW + 0.05, 0.025, D + 0.03, 2, 0.008), wood.body, m4(0, 0.112, D / 2 + 0.005))
  const n = facingNormal(entry.facing)
  shadows.push({
    x: entry.x + n.x * (D / 2 + 0.02), y: 0.002, z: entry.z + n.z * (D / 2 + 0.02),
    w: D + 0.44, d: OW + 0.54, ry: bookcaseTurn(entry), round: false, opacity: 0.95,
  })

  // Panelled base: pointed-arch fielded panels, two unless the case is wide, with cusped piercing.
  const bh = baseTop - 0.125
  add(new RoundedBoxGeometry(OW - 0.02, bh, D - 0.01, 2, 0.006), wood.body, m4(0, 0.125 + bh / 2, (D - 0.01) / 2))
  const panels = Math.max(2, Math.round(IW / 0.28)), pitch = IW / panels
  const pw = pitch - 0.06, ph = bh - 0.09
  for (let k = 0; k < panels; k++) {
    const x = (k - (panels - 1) / 2) * pitch
    const panel = new THREE.Shape()
    panel.moveTo(-pw / 2, 0); panel.lineTo(pw / 2, 0); panel.lineTo(pw / 2, ph - pw * 0.55)
    pointedArch(panel, -pw / 2, pw / 2, ph - pw * 0.55, pw * 0.75, true)
    panel.closePath()
    add(new THREE.ExtrudeGeometry(panel, { depth: 0.01, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.005, bevelSegments: 2, curveSegments: 14 }), wood.carved, m4(x, 0.17, D - 0.004), 'boxV')
    const tracery = new THREE.Shape()
    const tw = pw * 0.62
    tracery.moveTo(-tw / 2, 0); tracery.lineTo(tw / 2, 0); tracery.lineTo(tw / 2, 0.09)
    pointedArch(tracery, -tw / 2, tw / 2, 0.09, tw * 0.75, true)
    tracery.closePath()
    tracery.holes.push(cuspedLancet(-tw / 2 + 0.018, -0.006, 0.02, 0.07), cuspedLancet(0.006, tw / 2 - 0.018, 0.02, 0.07))
    add(new THREE.ExtrudeGeometry(tracery, { depth: 0.006, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 1, curveSegments: 10 }), wood.body, m4(x, 0.17 + ph - pw * 0.55 - 0.13, D + 0.012), 'boxV')
  }

  // Open shelving: warm back boards, sides, shelves with moulded lips.
  const sh = openTop - baseTop
  add(new THREE.BoxGeometry(IW, sh, 0.012, 3, 6, 1), wood.back, m4(0, baseTop + sh / 2, 0.012), 'boxV')
  const boards = Math.max(3, Math.round(IW / 0.14))
  for (let k = 1; k < boards; k++) add(new THREE.BoxGeometry(0.004, sh, 0.004), mat.beam, m4(-IW / 2 + k * IW / boards, baseTop + sh / 2, 0.019))
  for (const s of [-1, 1]) {
    add(new RoundedBoxGeometry(side, sh + 0.02, D - 0.01, 2, 0.004), wood.body, m4(s * sideX, baseTop + sh / 2, (D - 0.01) / 2 + 0.005), 'boxV')
  }
  for (const y of shelfTops) {
    add(new THREE.BoxGeometry(IW, 0.022, D - 0.03, 8, 1, 6), wood.body, m4(0, y - 0.011, (D - 0.03) / 2 + 0.012))
    add(new RoundedBoxGeometry(IW, 0.03, 0.018, 2, 0.006), wood.body, m4(0, y - 0.013, D - 0.011))
    // A narrow brass string in the moulding catches the sconce light.
    add(new THREE.BoxGeometry(IW, 0.0018, 0.001), wood.trim, m4(0, y - 0.01, D - 0.0018))
  }

  // Partitions reach the board above. Their moulded edge stops short of the shelf lip and the frieze.
  const { dividers } = resolveBookcaseConfig(entry)
  const thick = DIVIDER_THICKNESS / 1000
  for (const divider of dividers) {
    const y = shelfTops[divider.shelf - 1]
    const h = (divider.shelf > 1 ? shelfTops[divider.shelf - 2] - 0.022 : openTop) - y
    const x = bookcase.slotMargin - IW / 2 + divider.offset / 1000 + thick / 2
    const front = D - 0.026
    add(new THREE.BoxGeometry(thick - 0.001, h, front - 0.026, 1, 6, 6), wood.body, m4(x, y + h / 2, (front + 0.01) / 2), 'boxV')
    add(new RoundedBoxGeometry(thick - 0.0004, h, 0.016, 2, 0.0045), wood.carved, m4(x, y + h / 2, front - 0.008), 'boxV')
  }

  // Pilasters with colonnettes, bases and capitals framing the shelves.
  for (const s of [-1, 1]) {
    const x = s * pilX
    add(new RoundedBoxGeometry(0.06, caseTop - 0.125, 0.05, 2, 0.008), wood.body, m4(x, 0.125 + (caseTop - 0.125) / 2, D - 0.02), 'boxV')
    add(new THREE.CylinderGeometry(0.013, 0.013, sh - 0.1, 10), wood.carved, m4(x, baseTop + sh / 2, D + 0.012), 'boxV')
    for (const y of [baseTop + 0.04, openTop - 0.04]) add(new RoundedBoxGeometry(0.05, 0.026, 0.026, 2, 0.006), wood.carved, m4(x, y, D + 0.012))
    // Carved bracket under the cornice.
    const corbel = new THREE.Shape()
    corbel.moveTo(0, 0); corbel.lineTo(0.03, 0); corbel.quadraticCurveTo(0.03, 0.06, 0.06, 0.07); corbel.lineTo(0, 0.07); corbel.closePath()
    add(new THREE.ExtrudeGeometry(corbel, { depth: 0.05, bevelEnabled: false, curveSegments: 8 }), wood.body, m4(x - 0.025, openTop + 0.01, D + 0.03, 0, Math.PI / 2))
  }

  // Frieze with a pierced arcade, then a stepped cornice.
  const crest = new THREE.Shape()
  crest.moveTo(-IW / 2, 0); crest.lineTo(IW / 2, 0); crest.lineTo(IW / 2, 0.06); crest.lineTo(-IW / 2, 0.06); crest.closePath()
  const arches = Math.max(5, Math.round(IW / 0.062)), aw2 = IW / arches
  for (let k = 0; k < arches; k++) {
    const l = -IW / 2 + k * aw2 + 0.008
    crest.holes.push(cuspedLancet(l, l + aw2 - 0.016, 0.008, 0.026))
  }
  add(new THREE.ExtrudeGeometry(crest, { depth: 0.012, bevelEnabled: false, curveSegments: 8 }), wood.carved, m4(0, openTop - 0.045, D - 0.022), 'box')
  add(new RoundedBoxGeometry(OW, 0.08, D, 2, 0.006), wood.body, m4(0, openTop + 0.04, D / 2))
  add(new RoundedBoxGeometry(OW + 0.035, 0.022, D + 0.025, 2, 0.008), wood.body, m4(0, openTop + 0.091, D / 2 + 0.008))
  add(new RoundedBoxGeometry(OW + 0.06, 0.028, D + 0.045, 2, 0.01), wood.body, m4(0, caseTop - 0.014, D / 2 + 0.015))
}

export function buildBookends(batch: Batch, mat: Materials, bookcases: Bookcase[] | undefined, placed: Placement[]) {
  for (const entry of activeBookcases(bookcases)) {
    placeCase(batch, entry)
    buildCaseBookends(batch, mat, entry, placed.filter(p => placementCaseId(p) === entry.id))
  }
}

function buildCaseBookends(batch: Batch, mat: Materials, { config }: Bookcase, placed: Placement[]) {
  const { shelfTops, spineFront } = bookcaseDimensions3D(config)
  const add = adder(batch, bookcaseFrame())
  // A curved brass support on the open side of each occupied shelf.
  const upright = new THREE.Shape()
  upright.moveTo(0, 0); upright.lineTo(0.12, 0); upright.lineTo(0.12, 0.035)
  upright.quadraticCurveTo(0.11, 0.12, 0.05, 0.15)
  upright.quadraticCurveTo(0.02, 0.168, 0, 0.16)
  upright.closePath()
  shelfTops.forEach((y, i) => {
    const end = bookend(placed, i + 1, config)
    if (!end) return
    const { side, x } = end
    const g = new THREE.ExtrudeGeometry(upright, { depth: 0.004, bevelEnabled: true, bevelSize: 0.0015, bevelThickness: 0.0015, bevelSegments: 1, curveSegments: 10 })
    g.rotateY(-Math.PI / 2)
    add(g, mat.brass, m4(x + 0.002 + side * 0.004, y + 0.003, spineFront - 0.135))
    add(new THREE.BoxGeometry(0.04, 0.003, 0.12), mat.brass, m4(x + side * 0.021, y + 0.0015, spineFront - 0.075))
    const brace = new THREE.Shape()
    brace.moveTo(0, 0); brace.lineTo(side * 0.036, 0)
    brace.quadraticCurveTo(side * 0.008, 0.01, 0, 0.1)
    brace.closePath()
    add(new THREE.ExtrudeGeometry(brace, { depth: 0.007, bevelEnabled: false }), mat.brass, m4(x + side * 0.005, y + 0.003, spineFront - 0.034))
  })
}

// ── Sconce, candles, rug ───────────────────────────────────────────────────

function buildSconce(batch: Batch, mat: Materials, extras: THREE.Object3D[]) {
  // Fixed to the right wall, up and to the window side of where the case first stood.
  const S = m4(2.4, 1.98, -2.39, 0, -Math.PI / 2, 0, 1.16)
  const add = adder(batch, S)
  add(lathe([[0, 0], [0.062, 0], [0.066, 0.008], [0.05, 0.018], [0.02, 0.026], [0, 0.028]], 28), mat.brass, m4(0, 0, 0, Math.PI / 2))
  const arm = new THREE.CubicBezierCurve3(
    new THREE.Vector3(0, 0.02, 0.025), new THREE.Vector3(0, 0.18, 0.065), new THREE.Vector3(0, 0.22, 0.19), new THREE.Vector3(0, 0.13, 0.19),
  )
  add(new THREE.TubeGeometry(arm, 20, 0.007, 8), mat.brass, new THREE.Matrix4())
  add(lathe([[0, 0], [0.012, 0], [0.026, 0.016], [0.028, 0.03], [0, 0.03]], 20), mat.brass, m4(0, 0.13, 0.19, Math.PI))
  const tulip: [number, number][] = [[0.026, 0], [0.04, -0.01], [0.06, -0.04], [0.07, -0.08], [0.074, -0.11], [0.078, -0.12]]
  // Warm light diffuses through fluted opal glass, darker by the brass collar.
  const glass = lathe(tulip, 48)
  const points = glass.getAttribute('position')
  const colours = []
  const amber = new THREE.Color('#b66e35'), cream = new THREE.Color('#fff1c5')
  for (let i = 0; i < points.count; i++) {
    const angle = Math.atan2(points.getX(i), points.getZ(i))
    const glow = Math.sin(-points.getY(i) * 19) * (0.91 + 0.09 * Math.cos(12 * angle))
    colours.push(...amber.clone().lerp(cream, glow).toArray())
  }
  glass.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
  const shade = new THREE.Mesh(glass, mat.shade)
  add(new THREE.TorusGeometry(0.078, 0.003, 6, 40), mat.brass, m4(0, -0.02, 0.19, Math.PI / 2))
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.024, 16, 12), mat.bulb)
  bulb.geometry.applyMatrix4(S.clone().multiply(m4(0, -0.013, 0.19)))
  extras.push(bulb)
  shade.geometry.applyMatrix4(S.clone().multiply(m4(0, 0.1, 0.19)))
  extras.push(shade)
  return new THREE.Vector3(0, 0.04, 0.19).applyMatrix4(S)
}

/** Two brass candlesticks on the crown. Returns the flame positions in the case frame. */
function buildCandles(batch: Batch, mat: Materials, entry: Bookcase, flames: THREE.BufferGeometry[]) {
  const B = bookcaseFrame()
  const { outerWidth, depth, caseTop } = bookcaseDimensions3D(entry.config)
  const spread = outerWidth / bookcase.outerWidth, z = depth / 2
  const candles: THREE.Vector3[] = []
  const flameShape = lathe([[0, 0], [0.0055, 0.008], [0.0065, 0.016], [0.004, 0.03], [0, 0.042]], 10)
  for (const [at, scale, candle] of [[0.12, 1, 0.17], [0.25, 0.8, 0.13]] as const) {
    const x = at * spread
    const C = B.clone().multiply(m4(x, caseTop, z))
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
    if (batch.place) f.applyMatrix4(batch.place)
    flames.push(f)
    candles.push(new THREE.Vector3(x, caseTop + h + candle + 0.02, z).applyMatrix4(bookcaseFrame(entry)))
  }
  flameShape.dispose()
  return candles
}

export type CaseFixtures = {
  shadows: Shadow[]
  /** Candle flames of the first case, which carries the one candle light. */
  candles: THREE.Vector3[]
  flames?: THREE.Mesh
}

/** Every standing bookcase with its candlesticks, sharing one mesh per material. */
export function buildBookcases(batch: Batch, mat: Materials, bookcases: Bookcase[]): CaseFixtures {
  const shadows: Shadow[] = []
  const parts: THREE.BufferGeometry[] = []
  const candles = bookcases.map(entry => {
    placeCase(batch, entry)
    buildBookcase(batch, mat, entry, shadows)
    return buildCandles(batch, mat, entry, parts)
  })
  if (!parts.length) return { shadows, candles: [] }
  const flames = new THREE.Mesh(mergeFlames(parts), mat.flame)
  parts.forEach(f => f.dispose())
  flames.name = 'candle flames'
  return { shadows, candles: candles[0], flames }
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

export const rugArea = { x: -0.05, z: -1.75, w: 2.1, d: 3.72 }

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
  const sconce = buildSconce(batch, mat, extras)
  shadows.push({ x: (-1.95 + 0.65) / 2, y: 0.002, z: -4.12, w: 2.8, d: 0.3, ry: 0, round: false, opacity: 0.45 })
  return { lamp, sconce, shadows, extras }
}
