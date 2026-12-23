import * as THREE from 'three'
import { resolveBinding } from './binding'
import { sameBookcases, samePose } from './bookcases'
import { buildGhost, type GhostPreview } from './scene/ghost'
import type { GuestLibrary } from './catalog'
import { canStand, distance, route, routeToPoint, walk } from './navigation'
import {
  activeBookcases, armchair, bookcaseDimensions3D, buildNook, deskBook, eyeHeight, facingNormal, facingYaw, fov, initialPitch,
  initialYaw, room, roomStops, windowBay, zones, type Bookcase, type Point,
} from './scene'

/** Live rendering cost, for measuring the scene against its budget (ADR 0022). */
export type RenderMetrics = {
  triangles: number; calls: number; textures: number; geometries: number
  /** Milliseconds between recent frames, and spent issuing each one. */
  frames: number[]; work: number[]
}

type Callbacks = {
  location: (zone?: string) => void
  select: (id?: string) => void
  failed: () => void
}

function release(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
  const textures = new Set<THREE.Texture>()
  if (scene.environment) textures.add(scene.environment)
  const materials = new Set<THREE.Material>()
  scene.traverse(object => {
    if (object instanceof THREE.SpotLight) object.shadow.dispose()
    if (object instanceof THREE.InstancedMesh) object.dispose()
    if (object instanceof THREE.Mesh || object instanceof THREE.Points || object instanceof THREE.Sprite) {
      object.geometry.dispose()
      for (const mat of [object.material].flat()) materials.add(mat)
    }
  })
  for (const mat of materials) {
    for (const value of Object.values(mat)) if (value instanceof THREE.Texture) textures.add(value)
    mat.dispose()
  }
  for (const texture of textures) texture.dispose()
  renderer.dispose()
  renderer.forceContextLoss()
}

export function explore(canvas: HTMLCanvasElement, library: GuestLibrary, events: Callbacks) {
  const scene = new THREE.Scene()
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  const camera = new THREE.PerspectiveCamera(fov, 1, .035, 100)
  const ray = new THREE.Raycaster()
  const abort = new AbortController()
  const options = { signal: abort.signal }
  let paused = false
  let frame = 0
  let previous = 0
  let position = zones.Entrance
  let path: Point[] = []
  let destination: string | undefined
  let current: string | undefined = 'Entrance'
  // The bookcases as they stand decide where the reader can walk and stop.
  let bookcases = activeBookcases(library.bookcases)
  let stops = roomStops(bookcases)
  const stop = (name?: string) => stops.find(s => s.name === name)
  const caseAt = (name?: string) => bookcases.find(entry => entry.id === stop(name)?.caseId)
  const keys = new Set<string>()
  let joystick = { forward: 0, right: 0 }
  let bindings = ['w', 'a', 's', 'd']
  let pointer: { id: number, x: number, y: number, dragged: boolean } | undefined
  const portrait = () => canvas.clientWidth < canvas.clientHeight
  let yaw = 0, pitch = 0
  let framing: string | undefined
  /** Explicitly facing a case brings the reader level with the middle of its shelves, however tall it is. */
  function shelfView(entry: Bookcase) {
    const { shelfTops, openTop, spineFront } = bookcaseDimensions3D(entry.config)
    const foot = shelfTops[shelfTops.length - 1]
    const n = facingNormal(entry.facing)
    const reach = Math.max(.3, (position.x - entry.x) * n.x + (position.z - entry.z) * n.z - spineFront)
    // Landscape looks down by .08, so leave that much above the top shelf too.
    const span = 2 * (Math.atan(((openTop - foot) / 2 + .04) / reach) + (portrait() ? 0 : .08)) * 180 / Math.PI
    return { eye: (foot + openTop) / 2 - .025, span: Math.min(100, span) }
  }
  const mobile = matchMedia('(pointer: coarse)').matches
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let nook: ReturnType<typeof buildNook>
  let ghost: ReturnType<typeof buildGhost>
  const frames: number[] = [], work: number[] = []
  const record = (list: number[], value: number) => { if (list.push(value) > 240) list.shift() }
  const bitmaps = new Map<Blob, ImageBitmap>()
  let activeLibrary = library
  let disposed = false

  function bindingBlobs(saved: GuestLibrary): Set<Blob> {
    const placedIds = new Set(saved.placements.map(p => p.bookId))
    const blobs = new Set<Blob>()
    for (const book of saved.books) {
      if (!placedIds.has(book.id)) continue
      const resolved = resolveBinding(book)
      if (resolved.coverImage) blobs.add(resolved.coverImage)
      if (resolved.spineImage) blobs.add(resolved.spineImage)
      if (resolved.series?.panoramaImage) blobs.add(resolved.series.panoramaImage)
    }
    return blobs
  }

  function syncBitmaps(saved: GuestLibrary) {
    const needed = bindingBlobs(saved)
    for (const [blob, bitmap] of bitmaps.entries()) {
      if (!needed.has(blob)) {
        bitmap.close()
        bitmaps.delete(blob)
      }
    }
    const missing = [...needed].filter(blob => !bitmaps.has(blob))
    if (!missing.length || typeof createImageBitmap !== 'function') return
    void Promise.all(
      missing.map(async blob => {
        try {
          const decoded = await createImageBitmap(blob)
          return [blob, decoded] as const
        } catch {
          return undefined
        }
      }),
    ).then(results => {
      if (disposed) {
        for (const entry of results) entry?.[1].close()
        return
      }
      let added = false
      const currentNeeded = bindingBlobs(activeLibrary)
      for (const entry of results) {
        if (!entry) continue
        const [blob, decoded] = entry
        // A later decode of the same blob may already be cached.
        if (!currentNeeded.has(blob) || bitmaps.has(blob)) {
          decoded.close()
          continue
        }
        bitmaps.set(blob, decoded)
        added = true
      }
      if (added) {
        try {
          nook.refresh(activeLibrary, bitmaps)
          update(0)
        } catch {
          events.failed()
        }
      }
    })
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = canvas
    if (!width || !height) return
    renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 2 : 1.5, Math.sqrt(2_000_000 / (width * height))))
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    // Preserve the room at the entrance. Tighten the portrait close-ups when
    // explicitly facing a furnishing, then restore the walking lens on departure.
    const roomView = Math.min(113, Math.max(fov, 2 * Math.atan(1 / camera.aspect) * 180 / Math.PI))
    camera.fov = roomView
    const shelves = caseAt(framing)
    if (shelves) camera.fov = Math.max(portrait() ? 78 : 72, shelves.config ? shelfView(shelves).span : 0)
    if (framing === 'Armchair') camera.fov = THREE.MathUtils.clamp(roomView, 68, 105)
    if (framing === 'Window') camera.fov = Math.min(roomView, 100)
    camera.updateProjectionMatrix()
  }

  function look(horizontal: number, vertical: number) {
    yaw -= horizontal / camera.zoom
    pitch = THREE.MathUtils.clamp(pitch - vertical / camera.zoom, -1.52, 1.52)
  }

  function face(zone: string) {
    framing = zone
    resize()
    const directions: Record<string, [number, number]> = {
      Entrance: [initialYaw, initialPitch],
      Armchair: [portrait() ? 1.06 : .99, -.35],
      Window: [0, .03],
    }
    // Looking back along the shelves' own direction.
    const entry = caseAt(zone)
    const direction = entry ? [facingYaw(entry.facing), portrait() ? 0 : -.08] : directions[zone]
    if (direction) [yaw, pitch] = direction
  }

  function setLocation(zone?: string) {
    if (framing && zone !== framing) {
      framing = undefined
      resize()
    }
    if (zone !== current) {
      current = zone
      events.location(zone)
    }
  }

  let instant = false
  function travel(zone: string) {
    const steps = route(position, zone, bookcases)
    const point = stop(zone)?.point
    if (!point || !steps.length) return
    events.select()
    destination = zone
    path = instant || reduced.matches || distance(position, point) === 0 ? [] : steps
    if (!path.length) position = point
    setLocation(path.length ? undefined : zone)
  }

  function update(dt: number) {
    const down = (key: string) => Number(keys.has(key))
    look((down('arrowright') - down('arrowleft')) * dt * 1.7, (down('arrowdown') - down('arrowup')) * dt * 1.4)
    const [w, a, s, d] = bindings.map(down)
    const forward = w - s + joystick.forward, right = d - a + joystick.right
    if (forward || right) {
      path = []
      position = walk(position, yaw, forward, right, dt * 1.55, bookcases)
      setLocation(undefined)
    } else if (path.length) {
      const to = path[0]
      const remaining = distance(position, to)
      const ratio = remaining ? dt * 1.65 / remaining : 1
      if (ratio >= 1) {
        position = path.shift()!
        if (!path.length) setLocation(destination)
      } else {
        position = { x: position.x + (to.x - position.x) * ratio, z: position.z + (to.z - position.z) * ratio }
      }
    }
    const shelves = caseAt(framing)
    camera.position.set(position.x, shelves ? shelfView(shelves).eye : eyeHeight, position.z)
    camera.rotation.set(pitch, yaw, 0, 'YXZ')
    renderer.render(scene, camera)
  }

  function animate(now: number) {
    try {
      const began = performance.now()
      update(previous ? Math.min(.1, (now - previous) / 1000) : 0)
      if (previous) {
        record(frames, now - previous)
        record(work, performance.now() - began)
      }
      previous = now
      frame = requestAnimationFrame(animate)
    } catch {
      events.failed()
    }
  }

  const observer = new ResizeObserver(resize)
  function dispose() {
    disposed = true
    for (const bitmap of bitmaps.values()) bitmap.close()
    bitmaps.clear()
    abort.abort()
    cancelAnimationFrame(frame)
    observer.disconnect()
    if (document.pointerLockElement === canvas) document.exitPointerLock()
    release(scene, renderer)
  }

  try {
    nook = buildNook(scene, library, { detail: mobile ? 'low' : 'high', bitmaps })
    ghost = buildGhost(scene)
    Object.defineProperty(canvas, 'renderMetrics', {
      configurable: true,
      get: (): RenderMetrics => ({
        triangles: renderer.info.render.triangles, calls: renderer.info.render.calls,
        textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries,
        frames: [...frames], work: [...work],
      }),
    })
    face('Entrance')
    update(0)
    syncBitmaps(library)
  } catch (error) {
    dispose()
    throw error
  }

  // A visible furnishing or a patch of floor is also a movement target.
  // Use the first surface, so a tap cannot pass through the chair or bookcase.
  function target(): string | undefined {
    const hit = ray.intersectObjects(scene.children).find(({ object }) => object instanceof THREE.Mesh)
    if (!hit) return
    const { point } = hit
    if (point.y < .05) {
      return stops.find(s => distance(s.point, point) < .55)?.name
    }
    const entry = bookcases.find(({ x, z, facing, config }) => {
      const { caseTop, depth, outerWidth } = bookcaseDimensions3D(config)
      const n = facingNormal(facing)
      const deep = (point.x - x) * n.x + (point.z - z) * n.z
      const across = (point.x - x) * n.z - (point.z - z) * n.x
      return point.y < caseTop + .5 && deep >= -.05 && deep <= depth + .1 && Math.abs(across) <= outerWidth / 2
    })
    if (entry) return stops.find(s => s.caseId === entry.id)?.name
    if (point.z <= room.minZ + .08 && point.x >= windowBay.minX && point.x <= windowBay.maxX) return 'Window'
    if (point.y < 1.4 && distance(point, armchair) < .9) return 'Armchair'
  }

  function pick(x: number, y: number) {
    const rect = canvas.getBoundingClientRect()
    const pointer = new THREE.Vector2((x - rect.left) / rect.width * 2 - 1, 1 - (y - rect.top) / rect.height * 2)
    if (document.pointerLockElement === canvas) pointer.set(0, 0)
    ray.setFromCamera(pointer, camera)
    const copy = nook.pick(ray)
    events.select(copy)
    if (copy) {
      if (document.pointerLockElement === canvas) document.exitPointerLock()
      return
    }
    const zone = target()
    if (zone && zone !== current) travel(zone)
  }

  canvas.addEventListener('pointerdown', e => {
    // The joystick may already own the primary touch on the same screen.
    if (pointer || e.button !== 0) return
    canvas.focus()
    if (document.pointerLockElement === canvas) return
    canvas.setPointerCapture(e.pointerId)
    pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, dragged: false }
  }, options)
  canvas.addEventListener('pointermove', e => {
    if (!pointer || pointer.id !== e.pointerId) return
    const dx = e.clientX - pointer.x, dy = e.clientY - pointer.y
    if (!pointer.dragged && Math.hypot(dx, dy) < 6) return
    pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, dragged: true }
    const speed = Math.PI / Math.max(400, canvas.clientWidth)
    look(dx * speed, dy * speed)
  }, options)
  canvas.addEventListener('pointerup', e => {
    if (pointer && pointer.id !== e.pointerId) return
    if (document.pointerLockElement === canvas && e.button === 0) pick(e.clientX, e.clientY)
    else if (pointer?.id === e.pointerId && !pointer.dragged && Math.hypot(e.clientX - pointer.x, e.clientY - pointer.y) < 6) {
      pick(e.clientX, e.clientY)
    }
    pointer = undefined
  }, options)
  canvas.addEventListener('lostpointercapture', e => {
    if (pointer?.id === e.pointerId) pointer = undefined
  }, options)
  document.addEventListener('mousemove', e => {
    if (document.pointerLockElement === canvas) look(e.movementX * .0025, e.movementY * .0025)
  }, options)
  canvas.addEventListener('keydown', e => {
    if (e.altKey || e.metaKey || e.ctrlKey) return
    const key = e.key.toLowerCase()
    if (key === 'escape' && document.pointerLockElement === canvas) {
      e.preventDefault()
      document.exitPointerLock()
    } else if (key === 'enter') {
      const rect = canvas.getBoundingClientRect()
      pick(rect.left + rect.width / 2, rect.top + rect.height / 2)
    } else if (bindings.includes(key) || key.startsWith('arrow')) {
      e.preventDefault()
      keys.add(key)
    }
  }, options)
  window.addEventListener('keyup', e => keys.delete(e.key.toLowerCase()), options)
  canvas.addEventListener('blur', () => keys.clear(), options)
  window.addEventListener('blur', () => {
    keys.clear()
    pointer = undefined
    joystick = { forward: 0, right: 0 }
  }, options)
  /** After bookcases move, keep the reader somewhere they could have walked to. */
  function resettle(saved: GuestLibrary) {
    const next = activeBookcases(saved.bookcases)
    if (sameBookcases(bookcases, next)) return
    // A case rebuilt where it stands keeps the reader at its shelves, still facing them.
    const before = caseAt(current)
    const kept = next.find(entry => before && entry.id === before.id && samePose(entry, before))
    bookcases = next
    stops = roomStops(bookcases)
    path = []
    const front = kept && stops.find(s => s.caseId === kept.id)
    if (front) position = front.point
    if (!canStand(position, bookcases) || !routeToPoint(zones.Entrance, position, bookcases).length) {
      const reachable = stops.filter(s => routeToPoint(zones.Entrance, s.point, bookcases).length)
      const nearest = reachable.sort((a, b) => distance(position, a.point) - distance(position, b.point))[0]
      position = nearest?.point ?? zones.Entrance
    }
    const at = position
    setLocation(stops.find(s => distance(s.point, at) < .01)?.name)
    if (!front || caseAt(framing)?.id !== kept.id) framing = undefined
    resize()
  }

  /** Turn toward a proposed place only when it would otherwise be out of sight. */
  function glance({ entry, unchanged }: GhostPreview) {
    if (unchanged) return
    const n = facingNormal(entry.facing)
    const { depth } = bookcaseDimensions3D(entry.config)
    const centre = { x: entry.x + n.x * depth / 2, z: entry.z + n.z * depth / 2 }
    const across = distance(position, centre)
    const aim = Math.atan2(position.x - centre.x, position.z - centre.z)
    const turn = Math.atan2(Math.sin(aim - yaw), Math.cos(aim - yaw))
    const half = Math.atan(Math.tan(camera.fov * Math.PI / 360) * camera.aspect)
    if (Math.abs(turn) <= half * .55) return
    framing = undefined
    resize()
    yaw = aim
    pitch = THREE.MathUtils.clamp(Math.atan2(.7 - eyeHeight, across), -.6, initialPitch)
  }

  function schedule() {
    cancelAnimationFrame(frame)
    previous = 0
    if (!paused && !document.hidden) frame = requestAnimationFrame(animate)
  }
  document.addEventListener('visibilitychange', schedule, options)
  canvas.addEventListener('webglcontextlost', events.failed, options)
  observer.observe(canvas)
  frame = requestAnimationFrame(animate)
  return {
    dispose, travel, look, face,
    // Keep camera, route, key bindings and WebGL context across an accepted move.
    refresh(saved: GuestLibrary) {
      activeLibrary = saved
      syncBitmaps(saved)
      try {
        nook.refresh(saved, bitmaps)
        resettle(saved)
        update(0)
      } catch {
        events.failed()
      }
    },
    /** Show where a bookcase would stand. Nothing moves until it is confirmed. */
    setPreview(preview: GhostPreview | null) {
      ghost(preview)
      if (preview) glance(preview)
    },
    faceDesk() {
      face('Armchair')
      yaw = Math.atan2(position.x - deskBook.x, position.z - deskBook.z)
      pitch = Math.atan2(deskBook.y + deskBook.limit.thickness / 1000 - eyeHeight, distance(position, deskBook))
      camera.zoom = portrait() ? 5 : 3
      camera.updateProjectionMatrix()
    },
    pause(value: boolean) {
      paused = value
      // A trip interrupted by Shelf Focus must not resume behind the reader.
      path = []
      keys.clear()
      pointer = undefined
      joystick = { forward: 0, right: 0 }
      schedule()
    },
    magnify(enabled: boolean) {
      camera.zoom = enabled ? 2 : 1
      camera.updateProjectionMatrix()
    },
    teleport: (enabled: boolean) => { instant = enabled },
    remap: (keys: string[]) => { bindings = keys },
    steer: (forward: number, right: number) => { joystick = { forward, right } },
  }
}
