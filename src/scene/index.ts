// Reading Nook × Dark Academia, Concept 1. Builds the furnished room into a scene and
// returns a picker that maps an unobstructed ray hit on a saved copy, shelved or on the
// reading desk, to its copyId.
import * as THREE from 'three'
import { sameBookcases } from '../bookcases'
import type { GuestLibrary } from '../catalog'
import { buildBooks } from './books'
import { buildDeskCopy } from './desk'
import { bookcaseFrame, buildBookcases, buildBookends, buildFurniture, type Shadow } from './furniture'
import { Batch, type Bake } from './geometry'
import {
  activeBookcases, bookcase, bookcaseDimensions3D, facingNormal, room, roomObstacles, windowBay, type Bookcase,
} from './layout'
import { makeMaterials } from './materials'
import { buildOutside } from './outside'
import { buildRoom, windowGlass } from './room'
import { contactShadow, environment, seeded } from './textures'

export * from './layout'

export type NookOptions = {
  /** 'low' halves texture resolution for phones and low-power mode. */
  detail?: 'high' | 'low'
  bitmaps?: Map<Blob, ImageBitmap>
}

/** Light levels in one place for tuning against reference renders. */
const lighting = {
  hemisphere: { sky: '#c9dcff', ground: '#d3a183', intensity: 0.82 },
  lamp: { color: '#ffcb89', intensity: 4.5 },
  sconce: { color: '#ffbf72', intensity: 3.2 },
  candles: { color: '#ffb460', intensity: 1.1 },
  window: { color: '#88b3ff', intensity: 68 },
  environment: 1.15,
}

// Approximate fixture positions for the baked bounce light (vertex colours).
const fixedSources = [
  { p: new THREE.Vector3(-1.7, 1.48, -1.7), r: 1.3, k: 1 },
  { p: new THREE.Vector3(2.2, 2.16, -2.1), r: 1.2, k: 0.8 },
]
/** Candle glow above the first bookcase, in its own frame. */
function candleSource({ config }: Bookcase) {
  const { caseTop, deltaD, outerWidth } = bookcaseDimensions3D(config)
  return new THREE.Vector3(0.33 * outerWidth / bookcase.outerWidth, caseTop + 0.5, 0.125 + deltaD / 2)
}
const windowCentre = new THREE.Vector3((windowBay.minX + windowBay.maxX) / 2, 1.8, room.minZ - 0.4)

const smooth = THREE.MathUtils.smoothstep
const tmp = new THREE.Vector3()

function roomBake(bookcases: Bookcase[]): Bake {
  const obstacles = roomObstacles(bookcases)
  const cases = bookcases.map(({ x, z, facing, config }) => {
    const { depth, innerWidth } = bookcaseDimensions3D(config)
    return { x, z, n: facingNormal(facing), depth, innerWidth }
  })
  const warmSources = [...fixedSources, ...bookcases.slice(0, 1).map(entry => (
    { p: candleSource(entry).applyMatrix4(bookcaseFrame(entry)), r: 0.7, k: 0.4 }))]
  return (p, n) => {
    let ao = 1
    // Corners: darken near any room plane the surface meets at an angle.
    const planes: [number, number][] = [
      [p.x - room.minX, Math.abs(n.x)], [room.maxX - p.x, Math.abs(n.x)],
      [room.maxZ - p.z, Math.abs(n.z)], [p.y, Math.abs(n.y)], [room.height - p.y, Math.abs(n.y)],
    ]
    if (p.z >= room.minZ - 0.01) planes.push([p.z - room.minZ, Math.abs(n.z)])
    for (const [d, facing] of planes) if (facing < 0.5) ao *= 1 - 0.24 * Math.exp(-Math.max(0, d) / 0.32)
    // Inside the deep window reveal.
    if (p.z < room.minZ - 0.02) ao *= 0.82
    // Upper room falls into shadow.
    ao *= 1 - 0.38 * smooth(p.y, 2.2, room.height)
    // Floor occlusion beneath and around furnishings.
    if (n.y > 0.7 && p.y < 0.05) {
      for (const o of obstacles) {
        const dx = Math.max(o.minX - p.x, 0, p.x - o.maxX), dz = Math.max(o.minZ - p.z, 0, p.z - o.maxZ)
        ao *= 1 - 0.35 * Math.exp(-Math.hypot(dx, dz) / 0.14)
      }
    }
    // Recessed shelf boards get less bounce light than the carved front.
    for (const c of cases) {
      const deep = (p.x - c.x) * c.n.x + (p.z - c.z) * c.n.z
      const across = (p.x - c.x) * c.n.z - (p.z - c.z) * c.n.x
      if (deep > 0 && deep < c.depth && Math.abs(across) < c.innerWidth / 2 + 0.001) {
        ao *= 0.32 + 0.68 * smooth(deep, 0.015, c.depth)
      }
    }
    let warm = 0
    for (const s of warmSources) {
      tmp.subVectors(s.p, p)
      const d = tmp.length()
      const facing = Math.max(0.25, n.dot(tmp.normalize()))
      warm += s.k * facing / (1 + (d / s.r) ** 2)
    }
    const cool = Math.exp(-p.distanceTo(windowCentre) / 1.4)
    return [
      Math.min(1.25, ao * (1 + 0.3 * warm) * (1 - 0.1 * cool)),
      Math.min(1.2, ao * (1 + 0.13 * warm)),
      Math.min(1.25, ao * (1 - 0.06 * warm) * (1 + 0.16 * cool)),
    ]
  }
}

function contactShadows(list: Shadow[]) {
  const positions: number[] = [], uvs: number[] = [], colours: number[] = []
  const corner = new THREE.Vector3()
  for (const s of list) {
    const cos = Math.cos(s.ry), sin = Math.sin(s.ry)
    const u0 = s.round ? 0 : 0.5
    const quad = [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, -1, 0, 0], [1, 1, 1, 1], [-1, 1, 0, 1]]
    for (const [qx, qz, u, v] of quad) {
      const lx = qx * s.w / 2, lz = qz * s.d / 2
      corner.set(s.x + lx * cos + lz * sin, s.y, s.z - lx * sin + lz * cos)
      positions.push(corner.x, corner.y, corner.z)
      uvs.push(u0 + u * 0.5, 1 - v)
      colours.push(0, 0, 0, s.opacity)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 4))
  g.computeBoundingSphere()
  const material = new THREE.MeshBasicMaterial({
    name: 'contact shadows', color: '#000000', map: contactShadow(), vertexColors: true,
    side: THREE.BackSide, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  })
  const mesh = new THREE.Mesh(g, material)
  mesh.name = 'contact shadows'
  mesh.renderOrder = 1
  return mesh
}

/**
 * Adds the nook to `scene`. The caller owns disposal of everything under the returned
 * group and `scene.environment`, and should render with ACES Filmic tone mapping.
 */
export function buildNook(scene: THREE.Scene, library: GuestLibrary, options: NookOptions = {}) {
  const q = options.detail === 'low' ? 0.5 : 1
  const rng = seeded(0x5eed1e5)
  // The horizon continues beyond the courtyard layers even at steep viewing angles.
  scene.background = new THREE.Color('#17294d')
  const group = new THREE.Group()
  group.name = 'reading nook'

  const mat = makeMaterials(rng, q)
  let standing = activeBookcases(library.bookcases)
  let bake = roomBake(standing)
  const batch = new Batch((p, n) => bake(p, n))
  buildRoom(batch, mat, rng)
  const fixtures = buildFurniture(batch, mat, rng)
  const solids = batch.flush(group)
  group.add(windowGlass(mat), ...fixtures.extras)
  buildOutside(group, rng, q)

  // Bookcases stand apart from the fixed room so they can move without rebuilding it. Their
  // walnut, brass and wax are the room's own materials, and every other finish stays resident
  // too, so rebuilding a case never allocates or frees a texture.
  const shared = new Set<unknown>([...Object.values(mat), ...Object.values(mat.finishes).flatMap(f => Object.values(f))])
  function furnish() {
    const timber = new Batch((p, n) => bake(p, n))
    const { shadows, candles, flames } = buildBookcases(timber, mat, standing)
    const meshes = timber.flush(group)
    for (const mesh of meshes) mesh.castShadow = mesh.receiveShadow = true
    if (flames) group.add(flames)
    return {
      shadows, candles, flames, meshes,
      remove() {
        for (const mesh of flames ? [...meshes, flames] : meshes) {
          mesh.removeFromParent()
          mesh.geometry.dispose()
        }
      },
    }
  }
  let furnishings = furnish()

  // Keep the room and its textures resident when the reader moves a book.
  // Only the bindings, brass supports and contact shadows depend on placement.
  function display(saved: GuestLibrary, bitmaps?: Map<Blob, ImageBitmap>) {
    const shadows = [...fixtures.shadows, ...furnishings.shadows]
    const books = buildBooks(saved, q, shadows, bitmaps)
    const desk = buildDeskCopy(saved, q, shadows, bitmaps)
    const supports = new Batch((p, n) => bake(p, n))
    if (books) buildBookends(supports, mat, saved.bookcases, books.placed)
    const meshes = supports.flush(group)
    if (books) meshes.push(books.mesh)
    if (desk) meshes.push(desk.mesh)
    for (const mesh of meshes) {
      mesh.castShadow = mesh.receiveShadow = true
      if (!mesh.parent) group.add(mesh)
    }
    const contacts = contactShadows(shadows)
    group.add(contacts)
    return {
      books, desk, meshes,
      remove() {
        for (const mesh of [...meshes, contacts]) {
          mesh.removeFromParent()
          mesh.geometry.dispose()
          // Bookends borrow the room's brass. Only the bindings and
          // contact shadows own materials and texture maps.
          if (shared.has(mesh.material)) continue
          const material = mesh.material as THREE.MeshStandardMaterial
          material.map?.dispose()
          material.roughnessMap?.dispose()
          material.dispose()
        }
      },
    }
  }
  let arrangement = display(library, options.bitmaps)

  // Bounded lighting: hemisphere fill, three warm points and the cool window spot. One static shadow map.
  const { hemisphere: h } = lighting
  group.add(new THREE.HemisphereLight(h.sky, h.ground, h.intensity))
  const lamp = new THREE.PointLight(lighting.lamp.color, lighting.lamp.intensity, 9, 2)
  lamp.position.copy(fixtures.lamp).add(new THREE.Vector3(0.08, -0.09, -0.08))
  const sconce = new THREE.PointLight(lighting.sconce.color, lighting.sconce.intensity, 8, 2)
  sconce.position.copy(fixtures.sconce).x -= 0.19
  const candles = new THREE.PointLight(lighting.candles.color, lighting.candles.intensity, 4, 2)
  const sky = new THREE.SpotLight(lighting.window.color, lighting.window.intensity, 0, 0.58, 1, 2)
  sky.position.set(windowCentre.x, 3.6, room.minZ - 2)
  sky.target.position.set(-0.15, 0, -2.75)
  // Diffuse light reflected from the entrance side picks out the binding lettering.
  const bounce = new THREE.DirectionalLight('#ffe5c5', 1.18)
  bounce.position.set(-1, 0.55, 0.75)
  // Only the stationary window light casts shadows. Cache its depth pass.
  sky.castShadow = true
  sky.shadow.mapSize.set(1024 * q, 1024 * q)
  sky.shadow.camera.near = 0.5
  sky.shadow.camera.far = 12
  sky.shadow.normalBias = 0.012
  sky.shadow.radius = 3
  sky.shadow.autoUpdate = false
  sky.shadow.needsUpdate = true
  for (const object of solids) {
    object.receiveShadow = true
    object.castShadow = true
  }
  group.add(lamp, sconce, candles, sky, sky.target, bounce)

  // Halos around the light sources.
  let haloShared = false
  const halo = (p: THREE.Vector3, size: number, opacity = 1) => {
    const s = new THREE.Sprite(haloShared ? mat.halo.clone() : mat.halo)
    haloShared = true
    s.material.opacity = opacity
    s.position.copy(p)
    s.scale.setScalar(size)
    group.add(s)
    return s
  }
  halo(fixtures.lamp.clone().add(new THREE.Vector3(0, -0.04, 0)), 0.22, 0.68)
  halo(fixtures.sconce.clone().add(new THREE.Vector3(0, -0.05, 0)), 0.42, 0.32)
  const flameHalos = [0, 1].map(() => halo(new THREE.Vector3(), 0.16))
  /**
   * One candle light and two halos follow the first bookcase, however many stand here. Without
   * any they go dark but stay in the scene, so no material has to be recompiled.
   */
  function lightCandles() {
    const { candles: wicks, flames } = furnishings
    flameHalos.forEach((s, i) => {
      s.visible = !!wicks[i]
      if (wicks[i]) s.position.copy(wicks[i])
    })
    candles.intensity = wicks.length ? lighting.candles.intensity : 0
    if (!wicks.length || !flames) return
    const n = facingNormal(standing[0].facing)
    candles.position.copy(wicks[0]).add(wicks[1]).multiplyScalar(0.5).add(new THREE.Vector3(n.x * 0.26, 0.09, n.z * 0.26))
    // Candle flicker, driven while the flames are drawn.
    flames.onBeforeRender = () => {
      const t = performance.now() / 1000
      const f = 0.85 + 0.1 * Math.sin(t * 9.1) + 0.05 * Math.sin(t * 23.7 + 1.3)
      candles.intensity = lighting.candles.intensity * f
      flameHalos.forEach((s, i) => s.scale.setScalar(0.16 * (f + 0.04 * Math.sin(t * 13 + i))))
    }
  }
  lightCandles()

  if (!scene.environment) {
    scene.environment = environment()
    scene.environmentIntensity = lighting.environment
  }
  scene.add(group)
  group.updateMatrixWorld(true)

  return {
    refresh(saved: GuestLibrary, bitmaps?: Map<Blob, ImageBitmap>) {
      arrangement.remove()
      const next = activeBookcases(saved.bookcases)
      if (!sameBookcases(standing, next)) {
        standing = next
        bake = roomBake(standing)
        furnishings.remove()
        furnishings = furnish()
        // Floor and wall occlusion follow the furniture; the fixed geometry stays resident.
        for (const mesh of solids) batch.colour(mesh.geometry)
        lightCandles()
      }
      arrangement = display(saved, bitmaps)
      group.updateMatrixWorld(true)
      sky.shadow.needsUpdate = true
    },
    /** The copyId of the saved copy the ray hits first, if nothing stands in front of it. */
    pick(raycaster: THREE.Raycaster): string | undefined {
      const { books, desk, meshes } = arrangement
      if (!books && !desk) return undefined
      const [hit] = raycaster.intersectObjects([...solids, ...furnishings.meshes, ...meshes], false)
      if (desk && hit?.object === desk.mesh) return desk.copyId
      if (!books || hit?.object !== books.mesh || hit.faceIndex == null) return undefined
      return books.copyAt(hit.faceIndex)
    },
  }
}
