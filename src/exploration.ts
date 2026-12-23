import * as THREE from 'three'
import { resolveBinding } from './binding'
import { shelfTops } from './scene/furniture'
import type { GuestLibrary } from './catalog'
import { distance, route, walk } from './navigation'
import {
  armchair, bookcase, buildNook, deskBook, eyeHeight, fov, initialPitch, initialYaw,
  room, windowBay, zones, type Point, type ZoneName,
} from './scene'

type Callbacks = {
  location: (zone?: ZoneName) => void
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
  let destination: ZoneName | undefined
  let current: ZoneName | undefined = 'Entrance'
  const keys = new Set<string>()
  let joystick = { forward: 0, right: 0 }
  let bindings = ['w', 'a', 's', 'd']
  let pointer: { id: number, x: number, y: number, dragged: boolean } | undefined
  const portrait = () => canvas.clientWidth < canvas.clientHeight
  let yaw = 0, pitch = 0
  let framing: ZoneName | undefined
  // Explicitly facing the shelf brings the reader level with the middle row.
  const shelfHeight = shelfTops[1] + .11
  const mobile = matchMedia('(pointer: coarse)').matches
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let nook: ReturnType<typeof buildNook>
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
    if (framing === 'Bookcase') camera.fov = portrait() ? 78 : 72
    if (framing === 'Armchair') camera.fov = THREE.MathUtils.clamp(roomView, 68, 105)
    if (framing === 'Window') camera.fov = Math.min(roomView, 100)
    camera.updateProjectionMatrix()
  }

  function look(horizontal: number, vertical: number) {
    yaw -= horizontal / camera.zoom
    pitch = THREE.MathUtils.clamp(pitch - vertical / camera.zoom, -1.52, 1.52)
  }

  function face(zone: ZoneName) {
    framing = zone
    resize()
    const directions = {
      Entrance: [initialYaw, initialPitch],
      Armchair: [portrait() ? 1.06 : .99, -.35],
      Window: [0, .03],
      Bookcase: [-Math.PI / 2, portrait() ? 0 : -.08],
    }
    yaw = directions[zone][0]
    pitch = directions[zone][1]
  }

  function setLocation(zone?: ZoneName) {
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
  function travel(zone: ZoneName) {
    const steps = route(position, zone)
    if (!steps.length) return
    events.select()
    destination = zone
    path = instant || reduced.matches || distance(position, zones[zone]) === 0 ? [] : steps
    if (!path.length) position = zones[zone]
    setLocation(path.length ? undefined : zone)
  }

  function update(dt: number) {
    const down = (key: string) => Number(keys.has(key))
    look((down('arrowright') - down('arrowleft')) * dt * 1.7, (down('arrowdown') - down('arrowup')) * dt * 1.4)
    const [w, a, s, d] = bindings.map(down)
    const forward = w - s + joystick.forward, right = d - a + joystick.right
    if (forward || right) {
      path = []
      position = walk(position, yaw, forward, right, dt * 1.55)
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
    camera.position.set(position.x, framing === 'Bookcase' ? shelfHeight : eyeHeight, position.z)
    camera.rotation.set(pitch, yaw, 0, 'YXZ')
    renderer.render(scene, camera)
  }

  function animate(now: number) {
    try {
      update(previous ? Math.min(.1, (now - previous) / 1000) : 0)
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
    face('Entrance')
    update(0)
    syncBitmaps(library)
  } catch (error) {
    dispose()
    throw error
  }

  // A visible furnishing or a patch of floor is also a movement target.
  // Use the first surface, so a tap cannot pass through the chair or bookcase.
  function target(): ZoneName | undefined {
    const hit = ray.intersectObjects(scene.children).find(({ object }) => object instanceof THREE.Mesh)
    if (!hit) return
    const { point } = hit
    if (point.y < .05) {
      return (Object.keys(zones) as ZoneName[]).find(zone => distance(zones[zone], point) < .55)
    }
    if (point.z <= room.minZ + .08 && point.x >= windowBay.minX && point.x <= windowBay.maxX) return 'Window'
    if (point.y < 1.4 && distance(point, armchair) < .9) return 'Armchair'
    if (point.x >= bookcase.x - bookcase.depth - .1 && point.y < 2 &&
      Math.abs(point.z - bookcase.z) <= bookcase.outerWidth / 2) return 'Bookcase'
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
        update(0)
      } catch {
        events.failed()
      }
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
