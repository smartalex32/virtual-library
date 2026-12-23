// Geometry helpers: a static batcher that merges parts per material with world-scale UVs
// and baked vertex lighting, plus profiles for lathes, Gothic arches and foils.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export type UVMode = 'box' | 'boxV' | 'keep'
export type Bake = (p: THREE.Vector3, n: THREE.Vector3) => [number, number, number]

type Part = { geometry: THREE.BufferGeometry }

export const m4 = (
  x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx,
) => new THREE.Matrix4().compose(
  new THREE.Vector3(x, y, z),
  new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
  new THREE.Vector3(sx, sy, sz),
)

/**
 * Collects static parts and merges them into one mesh per material. Box UVs are taken from
 * world positions so tiling textures keep a constant scale across differently sized parts;
 * `material.userData.uv = [metresPerTileU, metresPerTileV]` sets that scale.
 */
export class Batch {
  private parts = new Map<THREE.Material, Part[]>()
  private v = new THREE.Vector3()
  private n = new THREE.Vector3()

  /** Carries finished parts to where they stand, after UVs, so timber grain travels with its piece. */
  place?: THREE.Matrix4

  constructor(private bake: Bake) {}

  add(
    geometry: THREE.BufferGeometry, material: THREE.Material, matrix = new THREE.Matrix4(),
    options: { uv?: UVMode; offset?: [number, number] } = {},
  ) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone()
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name)
    }
    g.clearGroups()
    if (!g.getAttribute('normal')) g.computeVertexNormals()
    if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2))
    g.applyMatrix4(matrix)
    const mode = options.uv ?? 'box'
    if (mode !== 'keep') this.boxUV(g, material, mode === 'boxV', options.offset ?? [0, 0])
    if (this.place) g.applyMatrix4(this.place)
    this.colour(g)
    const list = this.parts.get(material) ?? []
    list.push({ geometry: g })
    this.parts.set(material, list)
    return this
  }

  private boxUV(g: THREE.BufferGeometry, material: THREE.Material, swap: boolean, offset: [number, number]) {
    const [tu, tv] = (material.userData.uv as [number, number] | undefined) ?? [1, 1]
    const pos = g.getAttribute('position'), nor = g.getAttribute('normal'), uv = g.getAttribute('uv')
    for (let i = 0; i < pos.count; i += 3) {
      let nx = 0, ny = 0, nz = 0
      for (let k = 0; k < 3; k++) { nx += nor.getX(i + k); ny += nor.getY(i + k); nz += nor.getZ(i + k) }
      const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz)
      for (let k = 0; k < 3; k++) {
        const x = pos.getX(i + k), y = pos.getY(i + k), z = pos.getZ(i + k)
        let u: number, v: number
        if (ax >= ay && ax >= az) { u = z; v = y } else if (ay >= az) { u = x; v = z } else { u = x; v = y }
        if (swap) [u, v] = [v, u]
        uv.setXY(i + k, u / tu + offset[0], v / tv + offset[1])
      }
    }
    uv.needsUpdate = true
  }

  /** Bakes the light each vertex receives; again after furniture moves. */
  colour(g: THREE.BufferGeometry) {
    const pos = g.getAttribute('position'), nor = g.getAttribute('normal')
    const out = new Float32Array(pos.count * 3)
    for (let i = 0; i < pos.count; i++) {
      this.v.fromBufferAttribute(pos, i)
      this.n.fromBufferAttribute(nor, i).normalize()
      out.set(this.bake(this.v, this.n), i * 3)
    }
    const baked = g.getAttribute('color') as THREE.BufferAttribute | undefined
    if (baked) {
      baked.array.set(out)
      baked.needsUpdate = true
    } else g.setAttribute('color', new THREE.BufferAttribute(out, 3))
  }

  /** Merges everything into the scene, one mesh per material. */
  flush(parent: THREE.Object3D) {
    const meshes: THREE.Mesh[] = []
    for (const [material, parts] of this.parts) {
      const merged = mergeGeometries(parts.map(p => p.geometry), false)
      parts.forEach(p => p.geometry.dispose())
      if (!merged) continue
      merged.computeBoundingSphere()
      merged.computeBoundingBox()
      ;(material as THREE.MeshStandardMaterial).vertexColors = true
      const mesh = new THREE.Mesh(merged, material)
      mesh.name = material.name
      mesh.matrixAutoUpdate = false
      parent.add(mesh)
      meshes.push(mesh)
    }
    this.parts.clear()
    return meshes
  }
}

/** Lathe from [radius, height] pairs around +Y. */
export function lathe(profile: [number, number][], segments = 24) {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0001), y)), segments)
}

/**
 * Adds a pointed (two-centred) arch from the left springing point over the apex to the right
 * springing point. `radius` ≥ half the span; larger is more pointed.
 */
export function pointedArch(path: THREE.Path, x0: number, x1: number, spring: number, radius: number, reverse = false) {
  const half = (x1 - x0) / 2
  const a = Math.acos((half - radius) / radius)
  const b = Math.PI - a
  if (!reverse) {
    path.absarc(x0 + radius, spring, radius, Math.PI, a, true)
    path.absarc(x1 - radius, spring, radius, b, 0, true)
  } else {
    path.absarc(x1 - radius, spring, radius, 0, b, false)
    path.absarc(x0 + radius, spring, radius, a, Math.PI, false)
  }
}

export function archApex(x0: number, x1: number, spring: number, radius: number) {
  const half = (x1 - x0) / 2
  return spring + Math.sqrt(radius * radius - (radius - half) * (radius - half))
}

type Circle = { x: number; y: number; r: number }

/** The intersection of two circles farthest from `from`. */
function cusp(a: Circle, b: Circle, from: THREE.Vector2) {
  const dx = b.x - a.x, dy = b.y - a.y
  const d = Math.hypot(dx, dy)
  const l = (a.r * a.r - b.r * b.r + d * d) / (2 * d)
  const h = Math.sqrt(Math.max(0, a.r * a.r - l * l))
  const mx = a.x + dx * l / d, my = a.y + dy * l / d
  const p1 = new THREE.Vector2(mx + dy * h / d, my - dx * h / d)
  const p2 = new THREE.Vector2(mx - dy * h / d, my + dx * h / d)
  return p1.distanceTo(from) > p2.distanceTo(from) ? p1 : p2
}

const angle = (c: Circle, p: THREE.Vector2) => Math.atan2(p.y - c.y, p.x - c.x)

/** Arcs around consecutive lobes, counter-clockwise, meeting at cusps. */
function lobes(path: THREE.Path, circles: Circle[], centre: THREE.Vector2, closed: boolean, startAngle?: number, endAngle?: number) {
  const n = circles.length
  const cusps = circles.map((c, i) => (closed || i < n - 1) ? cusp(c, circles[(i + 1) % n], centre) : undefined)
  for (let i = 0; i < n; i++) {
    const c = circles[i]
    const a0 = i === 0 && !closed ? startAngle! : angle(c, cusps[(i - 1 + n) % n]!)
    let a1 = i === n - 1 && !closed ? endAngle! : angle(c, cusps[i]!)
    while (a1 <= a0) a1 += Math.PI * 2
    if (i === 0 && closed) path.moveTo(c.x + Math.cos(a0) * c.r, c.y + Math.sin(a0) * c.r)
    path.absarc(c.x, c.y, c.r, a0, a1, false)
  }
  if (closed) path.closePath()
}

/** An n-foil opening (trefoil, quatrefoil) centred at x, y. */
export function foil(cx: number, cy: number, n: number, offset: number, radius: number, rotation = Math.PI / 2) {
  const path = new THREE.Path()
  const circles = Array.from({ length: n }, (_, i) => {
    const a = rotation + i * Math.PI * 2 / n
    return { x: cx + Math.cos(a) * offset, y: cy + Math.sin(a) * offset, r: radius }
  })
  lobes(path, circles, new THREE.Vector2(cx, cy), true)
  return path
}

/** A lancet light with a cusped (trefoil) head, as a closed path. */
export function cuspedLancet(x0: number, x1: number, bottom: number, spring: number) {
  const w = x1 - x0, xc = (x0 + x1) / 2
  const side = w * 0.25
  const right = { x: x1 - side, y: spring, r: side }
  const top = { x: xc, y: spring + w * 0.3, r: w * 0.29 }
  const left = { x: x0 + side, y: spring, r: side }
  const path = new THREE.Path()
  path.moveTo(x0, bottom)
  path.lineTo(x1, bottom)
  path.lineTo(x1, spring)
  lobes(path, [right, top, left], new THREE.Vector2(xc, spring), false, 0, Math.PI)
  path.lineTo(x0, bottom)
  return path
}

/** Moulding: a 2D profile (x out from the wall, y up) swept straight along +X for `length`. */
export function moulding(profile: [number, number][], length: number) {
  const shape = new THREE.Shape(profile.map(([x, y]) => new THREE.Vector2(x, y)))
  const g = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false, curveSegments: 6 })
  // Extrusion runs along +Z; turn it to run along +X with the profile's x pointing to +Z.
  g.applyMatrix4(new THREE.Matrix4().makeRotationY(-Math.PI / 2))
  g.translate(length, 0, 0)
  return g
}
