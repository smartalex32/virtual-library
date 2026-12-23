// The reading desk copy: one saved book lying flat, front cover up, on the tea table beside
// the teacup, as the books lie in the approved concept. Its cloth, gilt cover, titled spine
// and page edges share one small atlas; the copy is a single mesh so a hit maps to its copyId.
import * as THREE from 'three'
import { resolveBinding, type ResolvedBinding } from '../binding'
import type { GuestLibrary } from '../catalog'
import type { DeskPlacement } from '../nook'
import { drawPanoramaSlice } from '../series'
import { drawCroppedBitmap, drawFormatEmblem, drawSeriesNumber, fitTitle, paintWearOverlay } from './books'
import type { Shadow } from './furniture'
import { m4 } from './geometry'
import { deskBook } from './layout'
import { hashString, makeCanvas, seeded, type Rng } from './textures'

type Rect = [number, number, number, number]
type Ctx = CanvasRenderingContext2D

/** Atlas regions in canvas pixels at full detail. The spine strip keeps the 220 : 36 mm aspect of its arc. */
const atlas = {
  width: 1024, height: 1184,
  cover: [0, 0, 682, 1000] as Rect,
  cloth: [700, 0, 1024, 240] as Rect,
  gilt: [700, 260, 1024, 500] as Rect,
  pages: [700, 520, 1024, 1000] as Rect,
  spine: [0, 1016, 1024, 1184] as Rect,
}

/** Roughness (G) and metalness (B) of each finish, as in the shelf bindings. */
const finish = { cloth: 'rgb(0,170,0)', label: 'rgb(0,120,0)', gilt: 'rgb(0,70,255)', pages: 'rgb(0,230,0)' }
const serif = (weight: string, size: number) => `${weight} ${size}px Georgia, 'Times New Roman', serif`

function goldFill(c: Ctx, x0: number, y0: number, x1: number, y1: number) {
  const g = c.createLinearGradient(x0, y0, x1, y1)
  g.addColorStop(0, '#f7df9e'); g.addColorStop(0.35, '#d1a456'); g.addColorStop(0.6, '#f3d58f'); g.addColorStop(1, '#b8873f')
  return g
}

/** Draws gilt tooling: a pressed shadow, the leaf itself, and the matching metal in the surface map. */
function gilder(c: Ctx, rm: Ctx, fill: CanvasGradient | string, k: number) {
  return (draw: (ctx: Ctx) => void) => {
    c.save(); c.translate(1.4 * k, 1.6 * k)
    c.fillStyle = c.strokeStyle = 'rgba(12,6,2,.55)'; draw(c)
    c.restore()
    c.save(); c.fillStyle = c.strokeStyle = fill; draw(c); c.restore()
    rm.save(); rm.fillStyle = rm.strokeStyle = finish.gilt; draw(rm); rm.restore()
  }
}

function cloth(c: Ctx, rng: Rng, [x0, y0, x1, y1]: Rect, colour: string, k: number) {
  c.fillStyle = colour
  c.fillRect(x0, y0, x1 - x0, y1 - y0)
  // Fine weave and a few lighter rubs.
  for (let y = y0; y < y1; y += 2 * k) {
    c.fillStyle = `rgba(${rng() < 0.5 ? '0,0,0' : '255,236,210'},${0.03 + rng() * 0.04})`
    c.fillRect(x0, y, x1 - x0, k)
  }
  for (let x = x0; x < x1; x += 2 * k) {
    c.fillStyle = `rgba(0,0,0,${0.02 + rng() * 0.03})`
    c.fillRect(x, y0, k, y1 - y0)
  }
}

/** Breaks a title into at most `maxLines` lines at the largest size that fits `width`. */
function wrapTitle(c: Ctx, title: string, width: number, maxSize: number, minSize: number, maxLines: number) {
  const words = title.slice(0, 256).trim().split(/\s+/)
  const layout = (size: number) => {
    c.font = serif('600', size)
    const lines: string[] = []
    for (const word of words) {
      const last = lines.length - 1
      if (last >= 0 && c.measureText(`${lines[last]} ${word}`).width <= width) lines[last] += ` ${word}`
      else lines.push(word)
    }
    return lines
  }
  for (let size = maxSize; size >= minSize; size -= 2) {
    const lines = layout(size)
    if (lines.length <= maxLines && lines.every(l => c.measureText(l).width <= width)) return { lines, size }
  }
  const lines = layout(minSize)
  const kept = lines.slice(0, maxLines)
  // Truncate whatever still overflows, marking the cut on the last kept line.
  return {
    size: minSize,
    lines: kept.map((line, i) => {
      const cut = i === kept.length - 1 && lines.length > maxLines
      return cut || c.measureText(line).width > width ? fitTitle(c, cut ? `${line}…` : line, width, minSize, minSize).text : line
    }),
  }
}

/** A gilt winter sprig like the stamped stalks on the concept's bindings, centred at (x, y). */
function sprig(ctx: Ctx, x: number, y: number, h: number, k: number) {
  const stem = new Path2D()
  stem.moveTo(x, y + h / 2)
  stem.bezierCurveTo(x - 0.08 * h, y + 0.2 * h, x + 0.08 * h, y - 0.15 * h, x, y - h / 2)
  ctx.lineWidth = 3.2 * k
  ctx.lineCap = 'round'
  ctx.stroke(stem)
  for (let i = 0; i < 6; i++) {
    const t = 0.12 + i * 0.13, side = i % 2 ? 1 : -1
    const ly = y + h / 2 - t * h, size = (1 - t * 0.55) * 0.12 * h
    ctx.beginPath()
    ctx.ellipse(x + side * size * 0.85, ly - size * 0.35, size, size * 0.34, side * -0.62, 0, Math.PI * 2)
    ctx.fill()
  }
  for (const [dx, dy] of [[0, -0.53], [-0.045, -0.47], [0.045, -0.47]]) {
    ctx.beginPath(); ctx.arc(x + dx * h, y + dy * h, 0.028 * h, 0, Math.PI * 2); ctx.fill()
  }
}

function lozenge(ctx: Ctx, x: number, y: number, r: number) {
  ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r * 0.6, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r * 0.6, y); ctx.closePath(); ctx.fill()
}

function drawCover(
  c: Ctx,
  rm: Ctx,
  rng: Rng,
  k: number,
  title: string,
  author: string,
  resolved: ResolvedBinding,
  bitmaps?: Map<Blob, ImageBitmap>,
) {
  const [x0, y0, x1, y1] = atlas.cover.map(v => v * k) as Rect
  const w = x1 - x0, h = y1 - y0
  const colour = resolved.color
  const foil = resolved.foil
  cloth(c, rng, [x0, y0, x1, y1], colour, k)
  // Light falls off toward worn, rounded edges.
  const wear = c.createRadialGradient(x0 + w / 2, y0 + h * 0.45, h * 0.2, x0 + w / 2, y0 + h / 2, h * 0.72)
  wear.addColorStop(0, 'rgba(255,240,215,.06)'); wear.addColorStop(1, 'rgba(0,0,0,.32)')
  c.fillStyle = wear; c.fillRect(x0, y0, w, h)
  rm.fillStyle = resolved.material === 'leather' ? 'rgb(0,130,0)' : resolved.material === 'velvet' ? 'rgb(0,225,0)' : finish.cloth
  rm.fillRect(x0, y0, w, h)

  const coverBitmap = resolved.coverImage ? bitmaps?.get(resolved.coverImage) : undefined
  if (coverBitmap) {
    if (resolved.frameSquareArt) {
      c.fillStyle = resolved.secondary
      c.fillRect(x0, y0, w, h)
      const side = w - 96 * k
      const sx = x0 + (w - side) / 2
      const sy = y0 + (h - side) / 2
      drawCroppedBitmap(c, coverBitmap, sx, sy, side, side)
      c.strokeStyle = foil
      c.lineWidth = 4 * k
      c.strokeRect(sx, sy, side, side)
      rm.strokeStyle = finish.gilt
      rm.lineWidth = 4 * k
      rm.strokeRect(sx, sy, side, side)
    } else {
      drawCroppedBitmap(c, coverBitmap, x0, y0, w, h)
    }
    if (resolved.resolvedFormat) {
      c.fillStyle = c.strokeStyle = foil
      rm.fillStyle = rm.strokeStyle = finish.gilt
      drawFormatEmblem(c, resolved.resolvedFormat, x1 - 56 * k, y1 - 56 * k, 40 * k)
      drawFormatEmblem(rm, resolved.resolvedFormat, x1 - 56 * k, y1 - 56 * k, 40 * k)
    }
    paintWearOverlay(c, rm, rng, resolved.resolvedWear, x0, y0, w, h, k)
    return
  }

  // Hinge groove beside the spine (canvas left).
  c.fillStyle = 'rgba(0,0,0,.42)'; c.fillRect(x0 + 24 * k, y0, 5 * k, h)
  c.fillStyle = 'rgba(255,235,205,.12)'; c.fillRect(x0 + 29 * k, y0, 2 * k, h)

  // Blind-tooled panel: a pressed line with a lit lower lip.
  const left = x0 + 46 * k, inset = 30 * k
  const panel = (i: number, ctx: Ctx) => ctx.strokeRect(left + i, y0 + inset + i, x1 - inset - left - 2 * i, h - 2 * inset - 2 * i)
  c.lineWidth = 2.5 * k
  c.strokeStyle = 'rgba(0,0,0,.4)'; panel(18 * k, c)
  c.strokeStyle = 'rgba(255,235,205,.14)'; c.save(); c.translate(0, 2 * k); panel(18 * k, c); c.restore()

  const gild = gilder(c, rm, resolved.customized ? foil : goldFill(c, x0, y0, x1, y1), k)
  gild(ctx => {
    ctx.lineWidth = resolved.coverStyle === 'minimal' ? 1.5 * k : 3 * k; panel(0, ctx)
    if (resolved.coverStyle !== 'minimal') {
      ctx.lineWidth = 1.2 * k; panel(9 * k, ctx)
    }
    // Corner fleurons inside the frame.
    if (resolved.coverStyle === 'classic' || resolved.coverStyle === 'framed') {
      for (const [cx, cy] of [[left, y0 + inset], [x1 - inset, y0 + inset], [left, y1 - inset], [x1 - inset, y1 - inset]]) {
        const sx = cx === left ? 1 : -1, sy = cy < y0 + h / 2 ? 1 : -1
        lozenge(ctx, cx + sx * 32 * k, cy + sy * 32 * k, 13 * k)
        ctx.beginPath(); ctx.arc(cx + sx * 54 * k, cy + sy * 32 * k, 3.5 * k, 0, Math.PI * 2); ctx.fill()
        ctx.beginPath(); ctx.arc(cx + sx * 32 * k, cy + sy * 54 * k, 3.5 * k, 0, Math.PI * 2); ctx.fill()
      }
    }
  })

  // Title in gilt capitals, up to three lines, then a rule and the author.
  const mid = (left + x1 - inset) / 2, textWidth = x1 - inset - left - 96 * k
  const { lines, size } = wrapTitle(c, title.toLocaleUpperCase(), textWidth, Math.round(62 * k), Math.round(28 * k), 3)
  const lead = size * 1.18
  const top = y0 + h * 0.3 - (lines.length - 1) * lead / 2
  gild(ctx => {
    ctx.font = serif('600', size); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    lines.forEach((line, i) => ctx.fillText(line, mid, top + i * lead))
    const ruleY = top + (lines.length - 1) * lead + size * 0.95
    ctx.fillRect(mid - 92 * k, ruleY - 1.2 * k, 72 * k, 2.4 * k)
    ctx.fillRect(mid + 20 * k, ruleY - 1.2 * k, 72 * k, 2.4 * k)
    lozenge(ctx, mid, ruleY, 9 * k)
    if (author) {
      const { text, size: small } = fitTitle(ctx, author, textWidth, Math.round(30 * k), Math.round(18 * k))
      ctx.font = serif('italic 400', small)
      ctx.fillText(text, mid, ruleY + 44 * k)
    }
    sprig(ctx, mid, y0 + h * 0.7, h * 0.27, k)
  })
  if (resolved.resolvedFormat) {
    c.fillStyle = c.strokeStyle = foil
    rm.fillStyle = rm.strokeStyle = finish.gilt
    drawFormatEmblem(c, resolved.resolvedFormat, x1 - 74 * k, y1 - 74 * k, 38 * k)
    drawFormatEmblem(rm, resolved.resolvedFormat, x1 - 74 * k, y1 - 74 * k, 38 * k)
  }
  paintWearOverlay(c, rm, rng, resolved.resolvedWear, x0, y0, w, h, k)
}

function drawSpine(
  c: Ctx,
  rm: Ctx,
  rng: Rng,
  k: number,
  title: string,
  author: string,
  resolved: ResolvedBinding,
  bitmaps?: Map<Blob, ImageBitmap>,
) {
  const [x0, y0, x1, y1] = atlas.spine.map(v => v * k) as Rect
  const w = x1 - x0, h = y1 - y0
  const colour = resolved.color
  const foil = resolved.foil
  cloth(c, rng, [x0, y0, x1, y1], colour, k)
  rm.fillStyle = finish.cloth; rm.fillRect(x0, y0, w, h)
  // Rounded back: darker where it turns toward the boards.
  const round = c.createLinearGradient(0, y0, 0, y1)
  round.addColorStop(0, 'rgba(0,0,0,.34)'); round.addColorStop(0.3, 'rgba(255,240,220,.05)')
  round.addColorStop(0.7, 'rgba(0,0,0,0)'); round.addColorStop(1, 'rgba(0,0,0,.38)')
  c.fillStyle = round; c.fillRect(x0, y0, w, h)

  const spineBitmap = resolved.spineImage ? bitmaps?.get(resolved.spineImage) : undefined
  if (spineBitmap) {
    drawCroppedBitmap(c, spineBitmap, x0, y0, w, h)
    c.fillStyle = 'rgba(10,6,4,.22)'
    c.fillRect(x0, y0, w, h)
  }

  const panorama = !!resolved.series && resolved.series.panorama !== 'none'
  const numberLabel = resolved.series?.numberLabel
  if (panorama) {
    // The strip runs head to tail, so the upright picture turns a quarter to the left.
    for (const ctx of [c, rm]) { ctx.save(); ctx.translate(x0, y1); ctx.rotate(-Math.PI / 2) }
    drawPanoramaSlice(c, rm, resolved, 0, 0, h, w, k, bitmaps)
    c.restore(); rm.restore()
  }

  const at = (u: number) => x0 + u * w
  // Leather title label across the long middle panel.
  const lx0 = at(spineBands[1]) + 16 * k, lx1 = at(spineBands[2]) - 16 * k, ly0 = y0 + h * 0.2, ly1 = y1 - h * 0.2
  if (panorama) {
    c.fillStyle = 'rgba(14,9,6,.6)'; c.fillRect(lx0, y0 + h * 0.3, lx1 - lx0, h * 0.4)
  } else if (resolved.material !== 'paperback') {
    c.fillStyle = colour === '#812e25' ? '#1d1612' : resolved.customized ? resolved.secondary : '#6a2219'
    c.fillRect(lx0, ly0, lx1 - lx0, ly1 - ly0)
    c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(lx0, ly1 - 3 * k, lx1 - lx0, 3 * k)
    rm.fillStyle = finish.label; rm.fillRect(lx0, ly0, lx1 - lx0, ly1 - ly0)
    // Raised bands catch light on their crowns.
    for (const u of spineBands) {
      const x = at(u)
      const band = c.createLinearGradient(x - 9 * k, 0, x + 9 * k, 0)
      band.addColorStop(0, 'rgba(0,0,0,.45)'); band.addColorStop(0.45, 'rgba(255,238,210,.22)'); band.addColorStop(1, 'rgba(0,0,0,.45)')
      c.fillStyle = band; c.fillRect(x - 9 * k, y0, 18 * k, h)
    }
  }

  const gild = gilder(c, rm, resolved.customized ? foil : goldFill(c, x0, y0, x0, y1), k)
  gild(ctx => {
    if (resolved.material !== 'paperback' && !panorama) {
      for (const u of spineBands) {
        for (const d of [-14, 14]) ctx.fillRect(at(u) + d * k - k, y0, 2 * k, h)
      }
      for (const u of [0.02, 0.98]) ctx.fillRect(at(u) - 2.5 * k, y0, 5 * k, h)
      for (const u of [0.034, 0.966]) ctx.fillRect(at(u) - k, y0, 2 * k, h)
      ctx.fillRect(lx0 + 8 * k, ly0 + 6 * k, lx1 - lx0 - 16 * k, 1.6 * k)
      ctx.fillRect(lx0 + 8 * k, ly1 - 7.6 * k, lx1 - lx0 - 16 * k, 1.6 * k)
    }
    // Format emblem or fleuron in the head panel.
    const fx = (at(spineBands[0]) + at(spineBands[1])) / 2, fy = (y0 + y1) / 2
    if (resolved.resolvedFormat) {
      drawFormatEmblem(ctx, resolved.resolvedFormat, fx, fy, 42 * k)
    } else if (resolved.material !== 'paperback') {
      ctx.save(); ctx.translate(fx, fy); ctx.rotate(Math.PI / 2); lozenge(ctx, 0, 0, 16 * k); ctx.restore()
      for (const d of [-26, 26]) { ctx.beginPath(); ctx.arc(fx + d * k, fy, 4 * k, 0, Math.PI * 2); ctx.fill() }
    }

    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    const { text, size } = fitTitle(ctx, title.toLocaleUpperCase(), lx1 - lx0 - 44 * k, Math.round(h * 0.33), Math.round(h * 0.2))
    ctx.font = serif('600', size)
    ctx.fillText(text, (lx0 + lx1) / 2, (ly0 + ly1) / 2 + size * 0.05)
    // Author's surname in the tail panel.
    const surname = author.trim().split(/\s+/).pop() ?? ''
    if (surname) {
      const ax0 = at(spineBands[2]), ax1 = at(spineBands[3])
      const fitted = fitTitle(ctx, surname.toLocaleUpperCase(), ax1 - ax0 - 30 * k, Math.round(h * 0.19), Math.round(h * 0.12))
      ctx.font = serif('600', fitted.size)
      ctx.fillText(fitted.text, (ax0 + ax1) / 2, (y0 + y1) / 2)
    }
  })
  // Near the tail, past the author, reading along the spine like the title.
  if (numberLabel) drawSeriesNumber(c, rm, numberLabel, at(0.945), (y0 + y1) / 2, w * 0.075, k)
  paintWearOverlay(c, rm, rng, resolved.resolvedWear, x0, y0, w, h, k)
}

function drawEdges(c: Ctx, rm: Ctx, rng: Rng, k: number, resolved: ResolvedBinding) {
  const r = (rect: Rect) => rect.map(v => v * k) as Rect
  const [cx0, cy0, cx1, cy1] = r(atlas.cloth)
  cloth(c, rng, [cx0, cy0, cx1, cy1], resolved.color, k)
  c.fillStyle = 'rgba(0,0,0,.12)'; c.fillRect(cx0, cy0, cx1 - cx0, cy1 - cy0)
  rm.fillStyle = finish.cloth; rm.fillRect(cx0, cy0, cx1 - cx0, cy1 - cy0)
  // Leaves stack along canvas Y, so their lines run along the edges.
  const leaves = (rect: Rect, base: string | CanvasGradient, line: string, surface: string) => {
    const [x0, y0, x1, y1] = r(rect)
    c.fillStyle = base; c.fillRect(x0, y0, x1 - x0, y1 - y0)
    for (let y = y0; y < y1; y += 1.5 * k) {
      c.fillStyle = line.replace('A', (0.08 + rng() * 0.2).toFixed(2)); c.fillRect(x0, y, x1 - x0, 0.7 * k)
    }
    const shade = c.createLinearGradient(0, y0, 0, y1)
    shade.addColorStop(0, 'rgba(60,40,20,.28)'); shade.addColorStop(0.12, 'rgba(0,0,0,0)')
    shade.addColorStop(0.88, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(60,40,20,.28)')
    c.fillStyle = shade; c.fillRect(x0, y0, x1 - x0, y1 - y0)
    rm.fillStyle = surface; rm.fillRect(x0, y0, x1 - x0, y1 - y0)
  }
  const leafColor = resolved.resolvedWear === 'well-loved' ? '#d4bd8c' : resolved.resolvedWear === 'light' ? '#e1cfa5' : '#ebdfbf'
  leaves(atlas.pages, leafColor, 'rgba(112,86,52,A)', finish.pages)
  const [gx0, gy0, gx1, gy1] = r(atlas.gilt)
  leaves(atlas.gilt, goldFill(c, gx0, gy0, gx1, gy1), 'rgba(96,64,24,A)', 'rgb(0,90,235)')
}

/** Long-axis positions of the raised bands, head (0) to tail (1). */
const spineBands = [0.09, 0.21, 0.79, 0.91]

class Mesher {
  positions: number[] = []
  normals: number[] = []
  uvs: number[] = []
  colours: number[] = []
  constructor(private thickness: number) {}

  /** Texture coordinate of an atlas point given in full-detail canvas pixels. */
  uv(px: number, py: number): [number, number] {
    return [px / atlas.width, 1 - py / atlas.height]
  }

  /** Lower faces sit in the book's own shadow. */
  private ao(y: number) {
    return 0.62 + 0.38 * THREE.MathUtils.smoothstep(y, 0, this.thickness)
  }

  vertex(p: THREE.Vector3, n: THREE.Vector3, uv: [number, number]) {
    this.positions.push(p.x, p.y, p.z)
    this.normals.push(n.x, n.y, n.z)
    this.uvs.push(...uv)
    const a = this.ao(p.y)
    this.colours.push(a, a, a)
  }

  /** A flat quad facing `n`, with corners mapped into `rect` by (u, v) in 0–1 (v = 0 at the rect's top). */
  quad(corners: readonly THREE.Vector3[], n: THREE.Vector3, rect: Rect, uv: readonly [number, number][]) {
    const [x0, y0, x1, y1] = rect
    const t = uv.map(([u, v]) => this.uv(x0 + (x1 - x0) * u, y0 + (y1 - y0) * v))
    let order = [0, 1, 2, 0, 2, 3]
    const e1 = corners[1].clone().sub(corners[0]), e2 = corners[2].clone().sub(corners[0])
    if (e1.cross(e2).dot(n) < 0) order = [0, 2, 1, 0, 3, 2]
    for (const i of order) this.vertex(corners[i], n, t[i])
  }

  /** Axis-aligned slab; `faces` maps each face to an atlas rect, faces left out are not drawn. */
  box(min: THREE.Vector3, max: THREE.Vector3, faces: Partial<Record<'px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz', { rect: Rect; uv?: (p: THREE.Vector3) => [number, number] }>>) {
    const size = max.clone().sub(min)
    const norm = (p: THREE.Vector3) => p.clone().sub(min).divide(size)
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
    const sides = {
      px: { n: V(1, 0, 0), c: [V(max.x, min.y, min.z), V(max.x, min.y, max.z), V(max.x, max.y, max.z), V(max.x, max.y, min.z)], f: (q: THREE.Vector3) => [q.z, 1 - q.y] },
      nx: { n: V(-1, 0, 0), c: [V(min.x, min.y, min.z), V(min.x, min.y, max.z), V(min.x, max.y, max.z), V(min.x, max.y, min.z)], f: (q: THREE.Vector3) => [q.z, 1 - q.y] },
      py: { n: V(0, 1, 0), c: [V(min.x, max.y, min.z), V(max.x, max.y, min.z), V(max.x, max.y, max.z), V(min.x, max.y, max.z)], f: (q: THREE.Vector3) => [q.z, q.x] },
      ny: { n: V(0, -1, 0), c: [V(min.x, min.y, min.z), V(max.x, min.y, min.z), V(max.x, min.y, max.z), V(min.x, min.y, max.z)], f: (q: THREE.Vector3) => [q.z, q.x] },
      pz: { n: V(0, 0, 1), c: [V(min.x, min.y, max.z), V(max.x, min.y, max.z), V(max.x, max.y, max.z), V(min.x, max.y, max.z)], f: (q: THREE.Vector3) => [q.x, 1 - q.y] },
      nz: { n: V(0, 0, -1), c: [V(min.x, min.y, min.z), V(max.x, min.y, min.z), V(max.x, max.y, min.z), V(min.x, max.y, min.z)], f: (q: THREE.Vector3) => [q.x, 1 - q.y] },
    } as const
    for (const [key, face] of Object.entries(faces)) {
      const side = sides[key as keyof typeof sides]
      const map = face.uv ?? ((p: THREE.Vector3) => side.f(norm(p)) as [number, number])
      this.quad(side.c, side.n, face.rect, side.c.map(map))
    }
  }

  geometry(matrix: THREE.Matrix4) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colours, 3))
    g.applyMatrix4(matrix)
    g.computeBoundingSphere()
    g.computeBoundingBox()
    return g
  }
}

/**
 * Book frame: long axis X with the head at −X, thickness Y from the table up, the spine at
 * +Z. Seen from +Z the spine title reads left to right, as on a book lying front cover up.
 */
function bookGeometry(L: number, T: number, D: number, matrix: THREE.Matrix4, paperback = false) {
  const m = new Mesher(T)
  const board = Math.min(0.0025, T * 0.18), square = 0.003, round = paperback ? 0.002 : 0.006
  const back = D / 2 - round
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
  const { cover, cloth, pages, gilt, spine } = atlas

  // Front board: cover art on top with its left edge at the spine and its head at −X.
  m.box(V(-L / 2, T - board, -D / 2), V(L / 2, T, back), {
    py: { rect: cover, uv: p => [(back - p.z) / (back + D / 2), (p.x + L / 2) / L] },
    px: { rect: cloth }, nx: { rect: cloth }, nz: { rect: cloth }, ny: { rect: cloth },
  })
  m.box(V(-L / 2, 0, -D / 2), V(L / 2, board, back), {
    py: { rect: cloth }, px: { rect: cloth }, nx: { rect: cloth }, nz: { rect: cloth }, ny: { rect: cloth },
  })
  // Text block: gilt head, plain fore-edge and tail.
  m.box(V(-L / 2 + square, board, -D / 2 + square), V(L / 2 - square, T - board, back), {
    nz: { rect: pages }, px: { rect: pages }, nx: { rect: gilt },
  })

  // Rounded spine with raised bands, parametrised by arc length so lettering keeps its shape.
  const arc = 16, along = 72
  const profile: { y: number; z: number; ny: number; nz: number; s: number }[] = []
  for (let i = 0; i <= arc; i++) {
    const a = Math.PI / 2 - (i / arc) * Math.PI
    const y = T / 2 + (T / 2) * Math.sin(a), z = back + round * Math.cos(a)
    const n = new THREE.Vector2(round * Math.sin(a), (T / 2) * Math.cos(a)).normalize()
    const s = i ? profile[i - 1].s + Math.hypot(y - profile[i - 1].y, z - profile[i - 1].z) : 0
    profile.push({ y, z, ny: n.x, nz: n.y, s })
  }
  const total = profile[arc].s
  const ridge = (u: number) => paperback ? 0 : Math.max(0, ...spineBands.map(b => 1 - ((u - b) / 0.022) ** 2))
  const grid: THREE.Vector3[][] = [], normals: THREE.Vector3[][] = [], uv: [number, number][][] = []
  const [sx0, sy0, sx1, sy1] = spine
  for (let j = 0; j <= along; j++) {
    // Bands stand proud of the back only, fading out where it meets the boards.
    const u = j / along, x = -L / 2 + u * L, lift = 0.0016 * ridge(u)
    grid.push([]); normals.push([]); uv.push([])
    for (const p of profile) {
      grid[j].push(V(x, p.y + p.ny * p.nz * lift, p.z + p.nz * p.nz * lift))
      normals[j].push(V(0, p.ny, p.nz))
      uv[j].push(m.uv(sx0 + (sx1 - sx0) * u, sy0 + (sy1 - sy0) * (p.s / total)))
    }
  }
  // Tilt normals on the flanks of each band.
  for (let j = 0; j <= along; j++) {
    const du = ridge(Math.min(1, (j + 1) / along)) - ridge(Math.max(0, (j - 1) / along))
    normals[j].forEach((n, i) => n.setX(-du * 0.35 * profile[i].nz).normalize())
  }
  for (let j = 0; j < along; j++) {
    for (let i = 0; i < arc; i++) {
      // Viewed from +Z: +X runs right and the arc runs downward, so (j,i), (j,i+1), (j+1,i+1) is counter-clockwise.
      for (const [a, b] of [[j, i], [j, i + 1], [j + 1, i + 1], [j, i], [j + 1, i + 1], [j + 1, i]]) {
        m.vertex(grid[a][b], normals[a][b], uv[a][b])
      }
    }
  }
  // Headcap and tailcap close the rounded back between the boards.
  const [cx0, cy0, cx1, cy1] = cloth
  const capUV = m.uv((cx0 + cx1) / 2, (cy0 + cy1) / 2)
  for (const [j, sign] of [[0, -1], [along, 1]] as const) {
    const n = V(sign, 0, 0), centre = V(grid[j][0].x, T / 2, back)
    for (let i = 0; i < arc; i++) {
      const tri = [centre, grid[j][i], grid[j][i + 1]]
      const e = tri[1].clone().sub(tri[0]).cross(tri[2].clone().sub(tri[0]))
      if (e.dot(n) < 0) tri.reverse()
      for (const p of tri) m.vertex(p, n, capUV)
    }
  }
  return m.geometry(matrix)
}

export type DeskCopy = { copyId: string; mesh: THREE.Mesh }

/** The saved copy on the reading desk, if one lies there. */
export function buildDeskCopy(
  library: GuestLibrary,
  q: number,
  shadows: Shadow[],
  bitmaps?: Map<Blob, ImageBitmap>,
): DeskCopy | undefined {
  const copy = library.placements.find((p): p is DeskPlacement => p.orientation === 'flat' && p.surface === 'desk')
  const book = copy && library.books.find(b => b.id === copy.bookId)
  if (!copy || !book) return undefined

  const k = q >= 1 ? 1 : 0.5
  const map = makeCanvas(atlas.width * k, atlas.height * k), surface = makeCanvas(atlas.width * k, atlas.height * k)
  const c = map.getContext('2d')!, rm = surface.getContext('2d')!
  rm.fillStyle = finish.cloth; rm.fillRect(0, 0, surface.width, surface.height)
  const rng = seeded(hashString(copy.copyId))
  const resolved = resolveBinding(book)
  drawCover(c, rm, rng, k, book.title, book.author, resolved, bitmaps)
  drawSpine(c, rm, rng, k, book.title, book.author, resolved, bitmaps)
  drawEdges(c, rm, rng, k, resolved)

  // Never larger than the desk allows, so the copy keeps clear of the tea things.
  const { limit } = deskBook
  const L = Math.min(copy.dimensions.height, limit.height) / 1000
  const D = Math.min(copy.dimensions.depth, limit.depth) / 1000
  const T = Math.min(copy.dimensions.thickness, limit.thickness) / 1000
  // Lifted a hair above the tabletop so it never fights the contact shadows beneath.
  const geometry = bookGeometry(
    L,
    T,
    D,
    m4(deskBook.x, deskBook.y + 0.0012, deskBook.z, 0, deskBook.yaw),
    resolved.material === 'paperback',
  )

  const texture = new THREE.CanvasTexture(map)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  const finishMap = new THREE.CanvasTexture(surface)
  finishMap.colorSpace = THREE.NoColorSpace
  const material = new THREE.MeshStandardMaterial({
    name: 'desk copy', map: texture, roughnessMap: finishMap, metalnessMap: finishMap,
    // Slightly dimmed: the copy lies a hand's breadth below the reading lamp.
    color: '#d6cbc0', roughness: 1, metalness: 1, vertexColors: true,
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.name = 'desk copy'
  mesh.matrixAutoUpdate = false

  const shadow = { x: deskBook.x, y: deskBook.y + 0.0007, z: deskBook.z, ry: deskBook.yaw, round: false }
  shadows.push({ ...shadow, w: L + 0.05, d: D + 0.05, opacity: 0.7 })
  shadows.push({ ...shadow, w: L + 0.012, d: D + 0.012, opacity: 0.95 })
  return { copyId: copy.copyId, mesh }
}
