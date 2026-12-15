// Saved copies on the bookcase. Each copy gets a stable generated binding in one shared
// atlas; all copies merge into a single mesh and triangle ranges map hits back to copyIds.
import * as THREE from 'three'
import type { GuestLibrary } from '../catalog'
import { angledYawDeg, footprint, isShelved, leanAngleDeg, type Placement } from '../nook'
import { bookcase } from './layout'
import { bookcaseFrame, shelfTops, spineFront, type Shadow } from './furniture'
import { hashString, makeCanvas, seeded } from './textures'

/** Binding colours shared with the 2D organizer (src/nook.css: pine, oxblood, slate). */
export const bindingPalette = ['#184e40', '#812e25', '#2d475a'] as const

/** Same rule as the organizer's `data-binding`: first hex digit of the book id, mod 3. */
export function bindingColour(bookId: string) {
  return bindingPalette[parseInt(bookId[0], 16) % 3] ?? bindingPalette[0]
}

const gold = '#efce87'
const lettering = '#fff5d8'
const COLS = 15

type Cell = { spine: [number, number, number, number]; cover: [number, number, number, number]; pages: [number, number, number, number] }

export function fitTitle(ctx: CanvasRenderingContext2D, title: string, length: number, maxSize: number, minSize: number) {
  let size = maxSize
  const font = (s: number) => `600 ${s}px Georgia, 'Times New Roman', serif`
  ctx.font = font(size)
  while (size > minSize && ctx.measureText(title).width > length) {
    size -= 1
    ctx.font = font(size)
  }
  let text = title
  if (ctx.measureText(text).width > length) {
    // Measure a bounded prefix even if a pasted title is very long.
    const letters = Array.from(title.slice(0, 256))
    let low = 0, high = letters.length
    while (low < high) {
      const mid = Math.ceil((low + high) / 2)
      if (ctx.measureText(letters.slice(0, mid).join('') + '…').width <= length) low = mid
      else high = mid - 1
    }
    text = letters.slice(0, low).join('').trimEnd() + '…'
  }
  return { text, size }
}

function drawBinding(
  c: CanvasRenderingContext2D, rm: CanvasRenderingContext2D, k: number,
  ox: number, oy: number, title: string, colour: string, seed: number,
): Cell {
  const rng = seeded(seed)
  const cw = 136 * k, ch = 512 * k, pad = 4 * k
  const sx = ox + pad, sy = oy + pad, sw = 72 * k, sh = ch - pad * 2
  const cx = ox + 82 * k, cwid = 30 * k
  const px = ox + 118 * k, pwid = 14 * k

  // Spine cloth with the organizer's shading.
  c.fillStyle = colour
  c.fillRect(sx - pad, oy, sw + pad * 2, ch)
  const shade = c.createLinearGradient(sx, 0, sx + sw, 0)
  shade.addColorStop(0, 'rgba(0,0,0,.3)'); shade.addColorStop(0.14, 'rgba(0,0,0,0)')
  shade.addColorStop(0.3, 'rgba(255,255,255,.08)'); shade.addColorStop(0.8, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(0,0,0,.3)')
  c.fillStyle = shade
  c.fillRect(sx - pad, oy, sw + pad * 2, ch)
  for (let i = 0; i < 40; i++) {
    c.fillStyle = `rgba(${rng() < 0.5 ? '0,0,0' : '255,240,220'},${0.03 + rng() * 0.04})`
    c.fillRect(sx, sy + rng() * sh, sw, 1 + rng() * 2 * k)
  }
  rm.fillStyle = 'rgb(0,165,0)'
  rm.fillRect(sx - pad, oy, sw + pad * 2, ch)

  // Gilt double rules and raised bands at head and tail, as in the organizer's double border.
  const gild = (y: number, h: number) => {
    c.fillStyle = gold; c.fillRect(sx, y, sw, h)
    rm.fillStyle = 'rgb(0,70,255)'; rm.fillRect(sx, y, sw, h)
  }
  for (const [y, flip] of [[sy, 1], [sy + sh, -1]] as const) {
    gild(y + flip * 16 * k - (flip < 0 ? 5 * k : 0), 5 * k)
    gild(y + flip * 25 * k - (flip < 0 ? 2.5 * k : 0), 2.5 * k)
    const band = y + flip * 40 * k
    c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(sx, band, sw, 2 * k)
    c.fillStyle = 'rgba(255,240,210,.18)'; c.fillRect(sx, band + 2 * k, sw, 2 * k)
  }
  // Fleuron near the tail.
  const fx = sx + sw / 2, fy = sy + sh - 72 * k
  c.save(); rm.save()
  for (const ctx of [c, rm]) {
    ctx.translate(fx, fy)
    ctx.fillStyle = ctx === c ? gold : 'rgb(0,70,255)'
    ctx.beginPath(); ctx.moveTo(0, -12 * k); ctx.lineTo(7 * k, 0); ctx.lineTo(0, 12 * k); ctx.lineTo(-7 * k, 0); ctx.closePath(); ctx.fill()
    for (const [dx, dy] of [[-12, 0], [12, 0], [0, -18], [0, 18]]) {
      ctx.beginPath(); ctx.arc(dx * k, dy * k, 2.4 * k, 0, Math.PI * 2); ctx.fill()
    }
  }
  c.restore(); rm.restore()

  // Title, reading top to bottom like the organizer's vertical writing mode.
  const top = sy + 52 * k, bottom = sy + sh - 100 * k
  const { text, size } = fitTitle(c, title, bottom - top, Math.round(34 * k), Math.round(17 * k))
  c.save()
  c.translate(sx + sw / 2, (top + bottom) / 2)
  c.rotate(Math.PI / 2)
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.font = `600 ${size}px Georgia, 'Times New Roman', serif`
  c.fillStyle = 'rgba(0,0,0,.5)'
  c.fillText(text, 1.2 * k, 1.2 * k)
  c.fillStyle = lettering
  c.fillText(text, 0, 0)
  c.restore()

  // Board cloth.
  c.fillStyle = colour; c.fillRect(cx - pad, oy, cwid + pad * 2, ch)
  c.fillStyle = 'rgba(0,0,0,.18)'; c.fillRect(cx - pad, oy, cwid + pad * 2, ch)
  rm.fillStyle = 'rgb(0,175,0)'; rm.fillRect(cx - pad, oy, cwid + pad * 2, ch)
  // Page edges.
  c.fillStyle = '#eadcb9'; c.fillRect(px - pad, oy, pwid + pad * 2, ch)
  for (let x = px - pad; x < px + pwid + pad; x += 1.5 * k) {
    c.fillStyle = `rgba(110,85,50,${0.08 + rng() * 0.18})`; c.fillRect(x, oy, 0.7 * k, ch)
  }
  rm.fillStyle = 'rgb(0,230,0)'; rm.fillRect(px - pad, oy, pwid + pad * 2, ch)

  return {
    spine: [sx, sy, sx + sw, sy + sh],
    cover: [cx, sy, cx + cwid, sy + sh],
    pages: [px, sy, px + pwid, sy + sh],
  }
}

const COVER_W = 340

/** Wrap a title onto at most `maxLines` lines, shrinking the type before truncating. */
function wrapTitle(ctx: CanvasRenderingContext2D, title: string, width: number, maxSize: number, minSize: number, maxLines: number) {
  const words = title.slice(0, 256).split(/\s+/).filter(Boolean)
  for (let size = maxSize; ; size -= 1) {
    ctx.font = `600 ${size}px Georgia, 'Times New Roman', serif`
    const lines: string[] = []
    let line = ''
    for (const word of words) {
      const next = line ? line + ' ' + word : word
      if (!line || ctx.measureText(next).width <= width) line = next
      else { lines.push(line); line = word }
    }
    if (line) lines.push(line)
    const fits = lines.length <= maxLines && lines.every(l => ctx.measureText(l).width <= width)
    if (fits || size <= minSize) {
      const kept = lines.slice(0, maxLines)
      if (lines.length > maxLines) kept[maxLines - 1] = kept[maxLines - 1] + '…'
      return { lines: kept.map(l => fitTitle(ctx, l, width, size, size).text), size }
    }
  }
}

/** A front-cover tile in the organizer's cloth: gilt double border, wrapped title, fleuron and author. */
function drawCover(
  c: CanvasRenderingContext2D, rm: CanvasRenderingContext2D, k: number,
  ox: number, oy: number, title: string, author: string, colour: string, seed: number,
) {
  const rng = seeded(seed ^ 0x2c1b3c6d)
  const w = COVER_W * k, h = 512 * k
  c.fillStyle = colour; c.fillRect(ox, oy, w, h)
  const shade = c.createLinearGradient(ox, 0, ox + w, 0)
  shade.addColorStop(0, 'rgba(0,0,0,.34)'); shade.addColorStop(0.05, 'rgba(255,255,255,.1)')
  shade.addColorStop(0.1, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(0,0,0,.2)')
  c.fillStyle = shade; c.fillRect(ox, oy, w, h)
  for (let i = 0; i < 70; i++) {
    c.fillStyle = `rgba(${rng() < 0.5 ? '0,0,0' : '255,240,220'},${0.03 + rng() * 0.04})`
    c.fillRect(ox, oy + rng() * h, w, 1 + rng() * 2 * k)
  }
  rm.fillStyle = 'rgb(0,175,0)'; rm.fillRect(ox, oy, w, h)
  for (const [inset, line] of [[26 * k, 5 * k], [42 * k, 2.5 * k]] as const) {
    for (const ctx of [c, rm]) {
      ctx.strokeStyle = ctx === c ? gold : 'rgb(0,70,255)'
      ctx.lineWidth = line
      ctx.strokeRect(ox + inset, oy + inset, w - inset * 2, h - inset * 2)
    }
  }
  const mid = ox + w / 2
  c.textAlign = 'center'; c.textBaseline = 'middle'
  const { lines, size } = wrapTitle(c, title, w - 130 * k, Math.round(46 * k), Math.round(20 * k), 5)
  c.font = `600 ${size}px Georgia, 'Times New Roman', serif`
  const lead = size * 1.25
  const top = oy + h * 0.33 - (lines.length - 1) * lead / 2
  lines.forEach((text, i) => {
    c.fillStyle = 'rgba(0,0,0,.5)'; c.fillText(text, mid + 1.2 * k, top + i * lead + 1.2 * k)
    c.fillStyle = lettering; c.fillText(text, mid, top + i * lead)
  })
  const fy = oy + h * 0.62
  for (const ctx of [c, rm]) {
    ctx.save()
    ctx.translate(mid, fy)
    ctx.fillStyle = ctx === c ? gold : 'rgb(0,70,255)'
    ctx.beginPath(); ctx.moveTo(0, -14 * k); ctx.lineTo(8 * k, 0); ctx.lineTo(0, 14 * k); ctx.lineTo(-8 * k, 0); ctx.closePath(); ctx.fill()
    for (const dx of [-26, 26]) { ctx.beginPath(); ctx.arc(dx * k, 0, 3 * k, 0, Math.PI * 2); ctx.fill() }
    ctx.restore()
  }
  const name = fitTitle(c, author, w - 130 * k, Math.round(26 * k), Math.round(14 * k))
  c.font = `600 ${name.size}px Georgia, 'Times New Roman', serif`
  c.fillStyle = 'rgba(0,0,0,.5)'; c.fillText(name.text, mid + 1 * k, oy + h * 0.78 + 1 * k)
  c.fillStyle = gold; c.fillText(name.text, mid, oy + h * 0.78)
}

/** Remaps a part's 0–1 UVs into an atlas rectangle given in canvas pixels. */
function remap(
  g: THREE.BufferGeometry, rect: [number, number, number, number], W: number, H: number,
  from = 0, to = g.getAttribute('uv').count,
) {
  const uv = g.getAttribute('uv')
  const [x0, y0, x1, y1] = rect
  for (let i = from; i < to; i++) {
    const u = uv.getX(i), v = uv.getY(i)
    uv.setXY(i, (x0 + (x1 - x0) * u) / W, 1 - (y1 - (y1 - y0) * v) / H)
  }
}

/** Spine, boards and page block of one upright copy; spine front at z = 0, base at y = 0. */
function bookParts(t: number, h: number, d: number) {
  const board = 0.0025
  // The outer face of the +X board is the front cover; a box lists +X first, six vertices a face.
  const parts: { g: THREE.BufferGeometry; region: keyof Cell; front?: true }[] = []
  for (const s of [-1, 1]) {
    const g = new THREE.BoxGeometry(board, h, d - 0.004)
    g.translate(s * (t / 2 - board / 2), h / 2, -(d - 0.004) / 2 - 0.002)
    parts.push({ g, region: 'cover', ...(s > 0 ? { front: true as const } : {}) })
  }
  const pages = new THREE.BoxGeometry(t - board * 2, h - 0.008, d - 0.01)
  pages.translate(0, h / 2, -(d - 0.01) / 2 - 0.004)
  parts.push({ g: pages, region: 'pages' })
  // Rounded spine.
  const seg = 8
  const spine = new THREE.PlaneGeometry(1, 1, seg, 1)
  const pos = spine.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) + 0.5, v = pos.getY(i) + 0.5
    pos.setXYZ(i, -t / 2 + u * t, v * h, Math.sin(u * Math.PI) * 0.0035 - 0.0012)
  }
  spine.computeVertexNormals()
  parts.push({ g: spine, region: 'spine' })
  return parts
}

export type BookShelf = { placed: Placement[]; mesh: THREE.Mesh; copyAt(faceIndex: number): string | undefined }

export function buildBooks(library: GuestLibrary, q: number, shadows: Shadow[]): BookShelf | undefined {
  const titles = new Map(library.books.map(b => [b.id, b]))
  const placed = library.placements
    .filter(isShelved)
    .filter(p => titles.has(p.bookId) && p.shelf >= 1 && p.shelf <= shelfTops.length)
    .sort((a, b) => a.shelf - b.shelf || a.offset - b.offset || (a.elevation ?? 0) - (b.elevation ?? 0))
  if (!placed.length) return undefined

  const k = q >= 1 ? 1 : 0.5
  const rows = Math.ceil(placed.length / COLS)
  // Front-cover tiles take extra rows only when a copy faces out or turns at an angle.
  const faced = placed.filter(p => p.orientation === 'face-out' || p.orientation === 'angled')
  const coverW = Math.round(COVER_W * k)
  const perRow = Math.floor(Math.round(2048 * k) / coverW)
  const coverRows = Math.ceil(faced.length / perRow)
  const W = Math.round(2048 * k), H = Math.round((rows + coverRows) * 512 * k)
  const atlas = makeCanvas(W, H), rmCanvas = makeCanvas(W, H)
  const c = atlas.getContext('2d')!, rm = rmCanvas.getContext('2d')!
  rm.fillStyle = 'rgb(0,200,0)'; rm.fillRect(0, 0, W, H)

  const B = bookcaseFrame()
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], colours: number[] = []
  const ranges: { end: number; copyId: string }[] = []
  const x0 = -bookcase.innerWidth / 2 + bookcase.slotMargin
  const lean = leanAngleDeg * Math.PI / 180, yaw = angledYawDeg * Math.PI / 180
  let triangles = 0
  placed.forEach((copy, i) => {
    const book = titles.get(copy.bookId)!
    const cell = drawBinding(c, rm, k, (i % COLS) * 136 * k, Math.floor(i / COLS) * 512 * k,
      book.title, bindingColour(copy.bookId), hashString(copy.copyId))
    const t = copy.dimensions.thickness / 1000, h = copy.dimensions.height / 1000, d = copy.dimensions.depth / 1000
    const fp = footprint(copy.dimensions, copy.orientation)
    const y0 = shelfTops[copy.shelf - 1]
    const rest = y0 + (copy.elevation ?? 0) / 1000
    const cx = x0 + (copy.offset + fp.width / 2) / 1000
    const at = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z)
    // Each copy's pose in the bookcase frame; the copy itself is upright with its spine front at z = 0.
    let L: THREE.Matrix4
    let zCentre = spineFront - fp.depth / 1000 / 2
    switch (copy.orientation) {
      case 'leaning':
        // Foot on the shelf, top toward the left neighbour.
        L = at(cx + h / 2 * Math.sin(lean), y0 + t / 2 * Math.sin(lean), spineFront).multiply(new THREE.Matrix4().makeRotationZ(lean))
        break
      case 'face-out':
        // Front cover toward the room, spine to the left, just inside the shelf edge.
        L = at(cx - d / 2, y0, spineFront - 0.01 - t / 2).multiply(new THREE.Matrix4().makeRotationY(-Math.PI / 2))
        zCentre = spineFront - 0.01 - t / 2
        break
      case 'angled':
        // Three-quarter view: spine and front cover both show, front corner at the shelf edge.
        L = at(cx - d / 2 * Math.sin(yaw), y0, spineFront - t / 2 * Math.sin(yaw)).multiply(new THREE.Matrix4().makeRotationY(-yaw))
        break
      case 'stacked':
        // On its side, spine toward the room, reading left to right.
        L = at(cx + h / 2, rest + t / 2, spineFront).multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2))
        break
      default:
        L = at(cx, y0, spineFront)
    }
    // A copy resting on others casts no shadow on the shelf.
    if (!copy.elevation) {
      const base = new THREE.Vector3(cx, y0 + 0.001, zCentre).applyMatrix4(B)
      shadows.push({
        x: base.x, y: base.y, z: base.z, w: fp.depth / 1000 + 0.06, d: fp.width / 1000 + 0.045,
        ry: 0, round: false, opacity: 0.78,
      })
    }
    let tile: [number, number, number, number] | undefined
    if (copy.orientation === 'face-out' || copy.orientation === 'angled') {
      const n = faced.indexOf(copy)
      const tx = (n % perRow) * coverW, ty = (rows + Math.floor(n / perRow)) * 512 * k
      drawCover(c, rm, k, tx, ty, book.title, book.author, bindingColour(copy.bookId), hashString(copy.copyId))
      tile = [tx, ty, tx + coverW, ty + 512 * k]
    }
    for (const { g, region, front } of bookParts(t, h, d)) {
      const flat = g.index ? g.toNonIndexed() : g
      if (front && tile) {
        remap(flat, cell[region], W, H, 6)
        remap(flat, tile, W, H, 0, 6)
      } else remap(flat, cell[region], W, H)
      flat.applyMatrix4(L)
      // Soft occlusion in bookcase space: darker toward the shelf and the back of the case.
      const p = flat.getAttribute('position')
      for (let v = 0; v < p.count; v++) {
        const ao = (0.72 + 0.28 * THREE.MathUtils.smoothstep(p.getY(v) - rest, 0, h * 0.6)) *
          (0.65 + 0.35 * THREE.MathUtils.smoothstep(p.getZ(v) - spineFront, -d, 0))
        colours.push(ao, ao, ao)
      }
      flat.applyMatrix4(B)
      positions.push(...(flat.getAttribute('position').array as Float32Array))
      normals.push(...(flat.getAttribute('normal').array as Float32Array))
      uvs.push(...(flat.getAttribute('uv').array as Float32Array))
      triangles += p.count / 3
      if (flat !== g) flat.dispose()
      g.dispose()
    }
    ranges.push({ end: triangles, copyId: copy.copyId })
  })

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
  geometry.computeBoundingSphere()
  geometry.computeBoundingBox()

  const map = new THREE.CanvasTexture(atlas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  const surface = new THREE.CanvasTexture(rmCanvas)
  surface.colorSpace = THREE.NoColorSpace
  const material = new THREE.MeshStandardMaterial({
    name: 'bindings', map, roughnessMap: surface, metalnessMap: surface,
    roughness: 1, metalness: 1, vertexColors: true,
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.name = 'saved copies'
  mesh.matrixAutoUpdate = false

  return {
    placed, mesh,
    copyAt(faceIndex) {
      let lo = 0, hi = ranges.length - 1
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (faceIndex < ranges[mid].end) hi = mid; else lo = mid + 1
      }
      return faceIndex < ranges[lo].end ? ranges[lo].copyId : undefined
    },
  }
}
