// A small position-based cloth solver used once at build time to drape the throw over the
// armchair. The chair is described by a signed distance field so the cloth rests on its
// surfaces instead of passing through them. Deterministic: same input, same drape.
import * as THREE from 'three'

export type Sdf = (x: number, y: number, z: number) => number

/** Signed distance to a rounded box centred at c with half extents h. */
export function roundedBox(c: [number, number, number], h: [number, number, number], r: number): Sdf {
  return (x, y, z) => {
    const qx = Math.abs(x - c[0]) - h[0] + r, qy = Math.abs(y - c[1]) - h[1] + r, qz = Math.abs(z - c[2]) - h[2] + r
    const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0)
    const outside = Math.sqrt(ox * ox + oy * oy + oz * oz)
    return outside + Math.min(Math.max(qx, qy, qz), 0) - r
  }
}

/** Capsule between two points. */
export function capsule(a: [number, number, number], b: [number, number, number], r: number): Sdf {
  const bax = b[0] - a[0], bay = b[1] - a[1], baz = b[2] - a[2]
  const len2 = bax * bax + bay * bay + baz * baz
  return (x, y, z) => {
    const pax = x - a[0], pay = y - a[1], paz = z - a[2]
    const t = Math.max(0, Math.min(1, (pax * bax + pay * bay + paz * baz) / len2))
    const dx = pax - bax * t, dy = pay - bay * t, dz = paz - baz * t
    return Math.sqrt(dx * dx + dy * dy + dz * dz) - r
  }
}

/** An SDF evaluated in another frame: `inverse` maps chair space into the shape's space. */
export function transformed(sdf: Sdf, matrix: THREE.Matrix4): Sdf {
  const inv = matrix.clone().invert().elements
  return (x, y, z) => sdf(
    inv[0] * x + inv[4] * y + inv[8] * z + inv[12],
    inv[1] * x + inv[5] * y + inv[9] * z + inv[13],
    inv[2] * x + inv[6] * y + inv[10] * z + inv[14],
  )
}

export const union = (...parts: Sdf[]): Sdf => (x, y, z) => {
  let d = Infinity
  for (const f of parts) d = Math.min(d, f(x, y, z))
  return d
}

type DrapeOptions = {
  /** Centre line the cloth starts on, laid slightly above the surfaces. */
  path: THREE.Vector3[]
  /** Direction across the cloth's width at the start. */
  across: THREE.Vector3
  width: number
  spacing: number
  collider: Sdf
  thickness?: number
  steps?: number
  floor?: number
  /** Share of tangential sliding removed on contact, 0–1. */
  friction?: number
}

/**
 * Drapes a rectangular cloth laid along `path` under gravity onto `collider`. Returns an
 * indexed geometry with UV u across and v along the path.
 */
export function drape(o: DrapeOptions) {
  const curve = new THREE.CatmullRomCurve3(o.path, false, 'centripetal')
  const length = curve.getLength()
  const nx = Math.max(2, Math.round(o.width / o.spacing) + 1)
  const ny = Math.max(2, Math.round(length / o.spacing) + 1)
  const n = nx * ny
  const pos = new Float32Array(n * 3), prev = new Float32Array(n * 3), start = new Float32Array(n * 3)
  const side = new THREE.Vector3(), tangent = new THREE.Vector3(), p = new THREE.Vector3()
  for (let j = 0; j < ny; j++) {
    const t = j / (ny - 1)
    curve.getPointAt(t, p)
    curve.getTangentAt(t, tangent)
    side.copy(o.across).addScaledVector(tangent, -o.across.dot(tangent)).normalize()
    for (let i = 0; i < nx; i++) {
      const k = (j * nx + i) * 3, u = (i / (nx - 1) - 0.5) * o.width
      pos[k] = p.x + side.x * u; pos[k + 1] = p.y + side.y * u; pos[k + 2] = p.z + side.z * u
    }
  }
  prev.set(pos)

  // Distance constraints: structural, shear and a softer bend.
  const cons: number[] = [], rest: number[] = [], stiff: number[] = []
  const link = (a: number, b: number, s: number) => {
    cons.push(a, b)
    rest.push(Math.hypot(pos[a * 3] - pos[b * 3], pos[a * 3 + 1] - pos[b * 3 + 1], pos[a * 3 + 2] - pos[b * 3 + 2]))
    stiff.push(s)
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const a = j * nx + i
    if (i + 1 < nx) link(a, a + 1, 1)
    if (j + 1 < ny) link(a, a + nx, 1)
    if (i + 1 < nx && j + 1 < ny) { link(a, a + nx + 1, 0.6); link(a + 1, a + nx, 0.6) }
    if (i + 2 < nx) link(a, a + 2, 0.12)
    if (j + 2 < ny) link(a, a + nx * 2, 0.12)
  }

  const thickness = o.thickness ?? 0.012
  const floor = o.floor ?? 0.006
  const steps = o.steps ?? 180
  const dt2 = (1 / 60) ** 2
  const f = o.collider, e = 0.0015, friction = o.friction ?? 0.9
  for (let s = 0; s < steps; s++) {
    start.set(pos)
    for (let v = 0; v < n; v++) {
      const k = v * 3
      for (let a = 0; a < 3; a++) {
        const x = pos[k + a], vel = (x - prev[k + a]) * 0.97
        prev[k + a] = x
        pos[k + a] = x + vel + (a === 1 ? -9.8 * dt2 : 0)
      }
    }
    for (let it = 0; it < 5; it++) {
      for (let c = 0; c < rest.length; c++) {
        const a = cons[c * 2] * 3, b = cons[c * 2 + 1] * 3
        const dx = pos[b] - pos[a], dy = pos[b + 1] - pos[a + 1], dz = pos[b + 2] - pos[a + 2]
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9
        // Cloth resists stretching far more than compression.
        const diff = (d - rest[c]) / d * 0.5 * stiff[c] * (d < rest[c] ? 0.3 : 1)
        pos[a] += dx * diff; pos[a + 1] += dy * diff; pos[a + 2] += dz * diff
        pos[b] -= dx * diff; pos[b + 1] -= dy * diff; pos[b + 2] -= dz * diff
      }
      for (let v = 0; v < n; v++) {
        const k = v * 3
        const x = pos[k], y = pos[k + 1], z = pos[k + 2]
        const d = f(x, y, z)
        if (d < thickness) {
          let gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e)
          const gl = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1
          gx /= gl; gy /= gl; gz /= gl
          const push = thickness - d
          pos[k] += gx * push; pos[k + 1] += gy * push; pos[k + 2] += gz * push
          // Static friction: wool clings to leather, so undo most sliding along the surface
          // made during this step, then drop the velocity.
          const dx = pos[k] - start[k], dy = pos[k + 1] - start[k + 1], dz = pos[k + 2] - start[k + 2]
          const dn = dx * gx + dy * gy + dz * gz
          pos[k] -= (dx - dn * gx) * friction; pos[k + 1] -= (dy - dn * gy) * friction; pos[k + 2] -= (dz - dn * gz) * friction
          prev[k] = pos[k]; prev[k + 1] = pos[k + 1]; prev[k + 2] = pos[k + 2]
        }
        if (pos[k + 1] < floor) {
          pos[k + 1] = floor
          prev[k] += (pos[k] - prev[k]) * 0.9; prev[k + 2] += (pos[k + 2] - prev[k + 2]) * 0.9
        }
      }
    }
  }

  const uv = new Float32Array(n * 2)
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const v = j * nx + i
    uv[v * 2] = i / (nx - 1); uv[v * 2 + 1] = j / (ny - 1)
  }
  const index: number[] = []
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + nx
    index.push(a, b, a + 1, b, b + 1, a + 1)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}
