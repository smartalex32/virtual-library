import * as THREE from 'three'

// Cross-sections of the throw in chair coordinates. Follow the rolled back, bunch the
// right edge over the arm, then let the fabric pool in the seat and fall over the front.
// Each column follows the same lengthwise stripe in the plaid.
const sections = [
  [[-0.05, 0.81, -0.49], [0.11, 0.78, -0.49], [0.27, 0.82, -0.47], [0.42, 0.86, -0.44]],
  [[-0.04, 1.03, -0.48], [0.11, 1.04, -0.49], [0.27, 1.04, -0.46], [0.42, 1.01, -0.43]],
  [[-0.04, 1.09, -0.38], [0.12, 1.098, -0.37], [0.27, 1.09, -0.35], [0.41, 1.095, -0.32]],
  [[-0.02, 1.035, -0.246], [0.13, 1.05, -0.246], [0.28, 1.039, -0.22], [0.42, 1.04, -0.19]],
  [[0.015, 0.91, -0.19], [0.15, 0.92, -0.18], [0.29, 0.91, -0.14], [0.43, 0.92, -0.12]],
  [[0.05, 0.77, -0.143], [0.17, 0.78, -0.135], [0.31, 0.795, -0.093], [0.44, 0.8, -0.078]],
  [[0.11, 0.643, -0.067], [0.18, 0.644, -0.047], [0.29, 0.734, -0.02], [0.442, 0.745, 0.018]],
  [[0.107, 0.555, 0.043], [0.185, 0.55, 0.052], [0.266, 0.697, 0.087], [0.42, 0.746, 0.125]],
  [[0.047, 0.519, 0.145], [0.145, 0.545, 0.146], [0.247, 0.613, 0.173], [0.344, 0.742, 0.23]],
  [[-0.045, 0.529, 0.252], [0.086, 0.517, 0.247], [0.185, 0.551, 0.257], [0.257, 0.665, 0.299]],
  [[-0.08, 0.514, 0.359], [0.042, 0.526, 0.359], [0.168, 0.513, 0.361], [0.251, 0.571, 0.381]],
  [[-0.1, 0.498, 0.439], [0.021, 0.503, 0.441], [0.155, 0.502, 0.445], [0.253, 0.498, 0.46]],
  [[-0.105, 0.41, 0.46], [0.015, 0.406, 0.461], [0.15, 0.408, 0.466], [0.259, 0.399, 0.494]],
  [[-0.113, 0.261, 0.47], [0.021, 0.24, 0.463], [0.149, 0.235, 0.482], [0.265, 0.23, 0.505]],
  [[-0.126, 0.145, 0.477], [0.012, 0.094, 0.465], [0.153, 0.068, 0.489], [0.275, 0.041, 0.519]],
]

export function drapeThrow() {
  const across = 36, along = 84
  const cloth = new THREE.PlaneGeometry(1, 1, across, along)
  const pos = cloth.getAttribute('position')
  const ribs = sections.map(row => new THREE.CatmullRomCurve3(row.map(([x, y, z]) => new THREE.Vector3(x, y, z))))
  const point = new THREE.Vector3(), normal = new THREE.Vector3()
  for (let i = 0; i <= across; i++) {
    const u = i / across
    const stripe = new THREE.CatmullRomCurve3(ribs.map(rib => rib.getPoint(u)))
    for (let j = 0; j <= along; j++) {
      const t = j / along
      stripe.getPoint(t, point)
      stripe.getTangent(t, normal)
      normal.set(0, normal.z, -normal.y).normalize()
      // Broad folds wander across the warp, pinching into finer creases at the seat.
      const gather = Math.exp(-((t - 0.52) ** 2) / 0.012)
      const phase = 22 * u + 1.6 * Math.sin(9 * t + 3 * u) + 0.56 * Math.sin(13 * u - 5 * t)
      const wave = Math.sin(phase) + 0.28 * Math.sin(1.94 * phase + t * 5)
      const depth = 0.012 + 0.009 * gather + 0.01 * THREE.MathUtils.smoothstep(t, 0.74, 1)
      point.addScaledVector(normal, depth * (1.2 + wave))
      point.y += 0.011 * Math.sin(16 * u + 0.6) * THREE.MathUtils.smoothstep(t, 0.8, 1)
      pos.setXYZ(j * (across + 1) + i, point.x, point.y, point.z)
    }
  }
  cloth.computeVertexNormals()
  return cloth
}
