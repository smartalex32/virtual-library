// Saved copies on the bookcase. Each copy gets a stable generated binding in one shared
// atlas; all copies merge into a single mesh and triangle ranges map hits back to copyIds.
import * as THREE from 'three'
import { resolveBinding, type ResolvedBinding, type ResolvedFormat, type ResolvedWear } from '../binding'
import type { GuestLibrary } from '../catalog'
import { drawPanoramaSlice } from '../series'
import { angledYawDeg, footprint, isShelved, leanAngleDeg, placementCaseId, type Placement } from '../nook'
import { activeBookcases, bookcaseDimensions3D } from './layout'
import { bookcaseFrame, bookcaseTurn, type Shadow } from './furniture'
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

/** Draw an uploaded bitmap cropped (`cover`) into `rect`, preserving aspect ratio. */
export function drawCroppedBitmap(
  ctx: CanvasRenderingContext2D,
  bitmap: ImageBitmap,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const srcRatio = bitmap.width / bitmap.height
  const dstRatio = w / h
  let sx = 0, sy = 0, sw = bitmap.width, sh = bitmap.height
  if (srcRatio > dstRatio) {
    sw = bitmap.height * dstRatio
    sx = (bitmap.width - sw) / 2
  } else {
    sh = bitmap.width / dstRatio
    sy = (bitmap.height - sh) / 2
  }
  ctx.drawImage(bitmap, sx, sy, sw, sh, x, y, w, h)
}

/** Crisp vector format emblem for print, ebook, or audiobook bindings. */
export function drawFormatEmblem(
  ctx: CanvasRenderingContext2D,
  format: ResolvedFormat,
  cx: number,
  cy: number,
  size: number,
) {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.lineWidth = Math.max(1.4, size * 0.14)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (format === 'audiobook') {
    const r = size * 0.42
    ctx.beginPath()
    ctx.arc(0, 0, r, Math.PI, 0)
    ctx.stroke()
    ctx.fillRect(-r - size * 0.08, -size * 0.02, size * 0.18, size * 0.34)
    ctx.fillRect(r - size * 0.1, -size * 0.02, size * 0.18, size * 0.34)
  } else if (format === 'ebook') {
    const w = size * 0.66, h = size * 0.86
    ctx.strokeRect(-w / 2, -h / 2, w, h)
    ctx.beginPath()
    ctx.arc(0, h * 0.32, size * 0.07, 0, Math.PI * 2)
    ctx.fill()
  } else {
    const w = size * 0.44, h = size * 0.62
    ctx.beginPath()
    ctx.moveTo(0, -h * 0.38)
    ctx.lineTo(-w, -h * 0.5)
    ctx.lineTo(-w, h * 0.42)
    ctx.lineTo(0, h * 0.52)
    ctx.lineTo(w, h * 0.42)
    ctx.lineTo(w, -h * 0.5)
    ctx.closePath()
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(0, -h * 0.38)
    ctx.lineTo(0, h * 0.52)
    ctx.stroke()
  }
  ctx.restore()
}

function spineFont(spineType: ResolvedBinding['spineType'], size: number) {
  if (spineType === 'modern-sans') return `600 ${size}px 'DM Sans Variable', system-ui, sans-serif`
  if (spineType === 'italic-literary') return `italic 600 ${size}px Georgia, 'Times New Roman', serif`
  if (spineType === 'bold-display') return `700 ${size}px Georgia, 'Times New Roman', serif`
  return `600 ${size}px Georgia, 'Times New Roman', serif`
}

function materialRoughness(material: ResolvedBinding['material']) {
  switch (material) {
    case 'leather': return { spine: 'rgb(0,125,0)', board: 'rgb(0,135,0)' }
    case 'linen': return { spine: 'rgb(0,195,0)', board: 'rgb(0,200,0)' }
    case 'velvet': return { spine: 'rgb(0,225,0)', board: 'rgb(0,228,0)' }
    case 'paperback': return { spine: 'rgb(0,152,0)', board: 'rgb(0,156,0)' }
    default: return { spine: 'rgb(0,165,0)', board: 'rgb(0,175,0)' }
  }
}

export function paintWearOverlay(
  c: CanvasRenderingContext2D,
  rm: CanvasRenderingContext2D,
  rng: () => number,
  wear: ResolvedWear,
  x: number,
  y: number,
  w: number,
  h: number,
  k: number,
) {
  if (wear === 'none') return
  const strength = wear === 'well-loved' ? 1 : 0.45
  c.fillStyle = `rgba(38,24,14,${0.18 * strength})`
  c.fillRect(x, y, w, 12 * k)
  c.fillRect(x, y + h - 12 * k, w, 12 * k)
  const count = wear === 'well-loved' ? 28 : 10
  for (let i = 0; i < count; i++) {
    const sy = y + rng() * h
    c.fillStyle = `rgba(${rng() < 0.5 ? '20,12,6' : '245,222,185'},${(0.05 + rng() * 0.08) * strength})`
    c.fillRect(x + rng() * w * 0.25, sy, w * (0.4 + rng() * 0.5), (1 + rng() * 2) * k)
  }
  rm.fillStyle = `rgba(0,225,0,${0.45 * strength})`
  rm.fillRect(x, y, w, 16 * k)
  rm.fillRect(x, y + h - 16 * k, w, 16 * k)
}

export function fitTitle(
  ctx: CanvasRenderingContext2D,
  title: string,
  length: number,
  maxSize: number,
  minSize: number,
  fontForSize = (s: number) => `600 ${s}px Georgia, 'Times New Roman', serif`,
) {
  let size = maxSize
  ctx.font = fontForSize(size)
  while (size > minSize && ctx.measureText(title).width > length) {
    size -= 1
    ctx.font = fontForSize(size)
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
  c: CanvasRenderingContext2D,
  rm: CanvasRenderingContext2D,
  k: number,
  ox: number,
  oy: number,
  title: string,
  resolved: ResolvedBinding,
  seed: number,
  t: number,
  h: number,
  bitmaps?: Map<Blob, ImageBitmap>,
): Cell {
  const rng = seeded(seed)
  const cw = 136 * k, ch = 512 * k, pad = 4 * k
  const sx = ox + pad, sy = oy + pad, sw = 72 * k, sh = ch - pad * 2
  const cx = ox + 82 * k, cwid = 30 * k
  const px = ox + 118 * k, pwid = 14 * k
  const colour = resolved.color
  const foil = resolved.customized ? resolved.foil : gold
  const ink = resolved.customized ? resolved.ink : lettering
  const rough = materialRoughness(resolved.material)

  // Spine material base.
  c.fillStyle = colour
  c.fillRect(sx - pad, oy, sw + pad * 2, ch)
  const shade = c.createLinearGradient(sx, 0, sx + sw, 0)
  shade.addColorStop(0, 'rgba(0,0,0,.3)'); shade.addColorStop(0.14, 'rgba(0,0,0,0)')
  shade.addColorStop(0.3, 'rgba(255,255,255,.08)'); shade.addColorStop(0.8, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(0,0,0,.3)')
  c.fillStyle = shade
  c.fillRect(sx - pad, oy, sw + pad * 2, ch)
  if (resolved.material === 'linen') {
    for (let x = sx; x < sx + sw; x += 3 * k) {
      c.fillStyle = 'rgba(255,245,225,.05)'
      c.fillRect(x, oy, k, ch)
    }
  }
  for (let i = 0; i < (resolved.material === 'leather' ? 56 : 40); i++) {
    c.fillStyle = `rgba(${rng() < 0.5 ? '0,0,0' : '255,240,220'},${0.03 + rng() * 0.04})`
    c.fillRect(sx, sy + rng() * sh, sw, 1 + rng() * 2 * k)
  }
  rm.fillStyle = rough.spine
  rm.fillRect(sx - pad, oy, sw + pad * 2, ch)

  const spineBitmap = resolved.spineImage ? bitmaps?.get(resolved.spineImage) : undefined
  if (spineBitmap) {
    drawCroppedBitmap(c, spineBitmap, sx - pad, oy, sw + pad * 2, ch)
    c.fillStyle = 'rgba(12,8,6,.24)'
    c.fillRect(sx - pad, oy, sw + pad * 2, ch)
  }

  const panorama = !!resolved.series && resolved.series.panorama !== 'none'
  const numberLabel = resolved.series?.numberLabel
  if (panorama) {
    drawPanoramaSlice(c, rm, resolved, sx, sy, sw, sh, k, bitmaps)
    const edge = c.createLinearGradient(sx, 0, sx + sw, 0)
    edge.addColorStop(0, 'rgba(0,0,0,.22)'); edge.addColorStop(0.12, 'rgba(0,0,0,0)')
    edge.addColorStop(0.88, 'rgba(0,0,0,0)'); edge.addColorStop(1, 'rgba(0,0,0,.22)')
    c.fillStyle = edge
    c.fillRect(sx - pad, oy, sw + pad * 2, ch)
  }

  if (resolved.spineType === 'bold-display' && !panorama) {
    c.fillStyle = resolved.secondary
    c.fillRect(sx, sy + 44 * k, sw, sh - 134 * k)
  }

  const metalFoil = resolved.spineType === 'ink-stamped' ? 'rgb(0,205,0)' : 'rgb(0,70,255)'
  const ruleColor = resolved.spineType === 'ink-stamped' ? ink : foil

  if (resolved.material !== 'paperback') {
    // Gilt double rules and raised bands at head and tail.
    const gild = (y: number, bandH: number) => {
      c.fillStyle = ruleColor; c.fillRect(sx, y, sw, bandH)
      rm.fillStyle = metalFoil; rm.fillRect(sx, y, sw, bandH)
    }
    for (const [y, flip] of [[sy, 1], [sy + sh, -1]] as const) {
      gild(y + flip * 16 * k - (flip < 0 ? 5 * k : 0), 5 * k)
      gild(y + flip * 25 * k - (flip < 0 ? 2.5 * k : 0), 2.5 * k)
      const band = y + flip * 40 * k
      c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(sx, band, sw, 2 * k)
      c.fillStyle = 'rgba(255,240,210,.18)'; c.fillRect(sx, band + 2 * k, sw, 2 * k)
    }
  }

  // Aspect-correct rotated spine text & emblems when book thickness/height differs from default.
  const aspectY = THREE.MathUtils.clamp((h * sw) / Math.max(1e-4, t * sh), 0.35, 2.4)

  // Format indicator or fleuron near the tail.
  // A volume number takes the tail; a format emblem moves up to make room.
  const fx = sx + sw / 2, fy = sy + sh - (numberLabel ? 106 : 72) * k
  if (resolved.resolvedFormat) {
    c.save(); rm.save()
    c.translate(fx, fy); rm.translate(fx, fy)
    c.scale(1 / Math.max(0.5, Math.min(1.6, aspectY)), 1)
    c.fillStyle = c.strokeStyle = ruleColor
    rm.fillStyle = rm.strokeStyle = metalFoil
    drawFormatEmblem(c, resolved.resolvedFormat, 0, 0, 26 * k)
    drawFormatEmblem(rm, resolved.resolvedFormat, 0, 0, 26 * k)
    c.restore(); rm.restore()
  } else if (resolved.material !== 'paperback' && !numberLabel) {
    c.save(); rm.save()
    for (const ctx of [c, rm]) {
      ctx.translate(fx, fy)
      ctx.fillStyle = ctx === c ? ruleColor : metalFoil
      ctx.beginPath(); ctx.moveTo(0, -12 * k); ctx.lineTo(7 * k, 0); ctx.lineTo(0, 12 * k); ctx.lineTo(-7 * k, 0); ctx.closePath(); ctx.fill()
      for (const [dx, dy] of [[-12, 0], [12, 0], [0, -18], [0, 18]]) {
        ctx.beginPath(); ctx.arc(dx * k, dy * k, 2.4 * k, 0, Math.PI * 2); ctx.fill()
      }
    }
    c.restore(); rm.restore()
  }

  // Title, reading top to bottom like the organizer's vertical writing mode.
  const top = sy + 52 * k
  const bottom = sy + sh - (numberLabel ? (resolved.resolvedFormat ? 130 : 90) : 100) * k
  const displayTitle = resolved.spineType === 'bold-display' ? title.toLocaleUpperCase() : title
  const maxFont = Math.round(34 * k * Math.min(1.35, 1 / Math.max(0.65, aspectY)))
  const { text, size } = fitTitle(
    c,
    displayTitle,
    bottom - top,
    maxFont,
    Math.round(14 * k),
    s => spineFont(resolved.spineType, s),
  )
  if (panorama) {
    // A narrow veil keeps the title legible over the picture.
    c.fillStyle = 'rgba(14,9,6,.46)'
    c.fillRect(sx + sw * 0.26, top - 4 * k, sw * 0.48, bottom - top + 8 * k)
    rm.fillStyle = rough.spine
    rm.fillRect(sx + sw * 0.24, top - 4 * k, sw * 0.52, bottom - top + 8 * k)
  }
  c.save()
  c.translate(sx + sw / 2, (top + bottom) / 2)
  c.rotate(Math.PI / 2)
  c.scale(1, aspectY)
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.font = spineFont(resolved.spineType, size)
  c.fillStyle = resolved.paletteId === 'ivory' ? 'rgba(255,255,255,.35)' : 'rgba(0,0,0,.5)'
  c.fillText(text, 1.2 * k, 1.2 * k)
  c.fillStyle = panorama ? lettering : ink
  c.fillText(text, 0, 0)
  c.restore()

  if (numberLabel) {
    drawSeriesNumber(c, rm, numberLabel, sx + sw / 2, sy + sh - 60 * k, sw - 6 * k, k,
      1 / THREE.MathUtils.clamp(aspectY, 0.5, 1.6))
  }

  paintWearOverlay(c, rm, rng, resolved.resolvedWear, sx, sy, sw, sh, k)

  // Board cloth.
  c.fillStyle = colour; c.fillRect(cx - pad, oy, cwid + pad * 2, ch)
  c.fillStyle = 'rgba(0,0,0,.18)'; c.fillRect(cx - pad, oy, cwid + pad * 2, ch)
  rm.fillStyle = rough.board; rm.fillRect(cx - pad, oy, cwid + pad * 2, ch)
  // Page edges (warmer aged parchment when worn).
  c.fillStyle = resolved.resolvedWear === 'well-loved' ? '#d4bd8c' : resolved.resolvedWear === 'light' ? '#e1cfa5' : '#eadcb9'
  c.fillRect(px - pad, oy, pwid + pad * 2, ch)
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

/** A gilt-edged plaque carrying a volume's number in its set. */
export function drawSeriesNumber(
  c: CanvasRenderingContext2D,
  rm: CanvasRenderingContext2D,
  label: string,
  cx: number,
  cy: number,
  width: number,
  k: number,
  squash = 1,
) {
  const { text, size } = fitTitle(c, label, (width - 6 * k) / squash, Math.round(22 * k), Math.round(11 * k),
    s => `700 ${s}px Georgia, 'Times New Roman', serif`)
  c.font = `700 ${size}px Georgia, 'Times New Roman', serif`
  const half = Math.min(width / squash, c.measureText(text).width + 12 * k) / 2
  for (const ctx of [c, rm]) {
    ctx.save()
    ctx.translate(cx, cy)
    ctx.scale(squash, 1)
    ctx.font = `700 ${size}px Georgia, 'Times New Roman', serif`
    ctx.fillStyle = ctx === c ? '#1b1009' : 'rgb(0,165,0)'
    ctx.fillRect(-half, -17 * k, half * 2, 34 * k)
    ctx.strokeStyle = ctx === c ? gold : 'rgb(0,70,255)'
    ctx.lineWidth = 2.5 * k
    ctx.strokeRect(-half, -17 * k, half * 2, 34 * k)
    ctx.fillStyle = ctx === c ? gold : 'rgb(0,70,255)'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, 0, k)
    ctx.restore()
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

/** A front-cover tile in the binding's material: cover art or gilt/typographic front board. */
function drawCover(
  c: CanvasRenderingContext2D,
  rm: CanvasRenderingContext2D,
  k: number,
  ox: number,
  oy: number,
  title: string,
  author: string,
  resolved: ResolvedBinding,
  seed: number,
  bitmaps?: Map<Blob, ImageBitmap>,
) {
  const rng = seeded(seed ^ 0x2c1b3c6d)
  const w = COVER_W * k, h = 512 * k
  const colour = resolved.color
  const foil = resolved.customized ? resolved.foil : gold
  const ink = resolved.customized ? resolved.ink : lettering
  const rough = materialRoughness(resolved.material)

  c.fillStyle = colour; c.fillRect(ox, oy, w, h)
  const shade = c.createLinearGradient(ox, 0, ox + w, 0)
  shade.addColorStop(0, 'rgba(0,0,0,.34)'); shade.addColorStop(0.05, 'rgba(255,255,255,.1)')
  shade.addColorStop(0.1, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(0,0,0,.2)')
  c.fillStyle = shade; c.fillRect(ox, oy, w, h)
  for (let i = 0; i < 70; i++) {
    c.fillStyle = `rgba(${rng() < 0.5 ? '0,0,0' : '255,240,220'},${0.03 + rng() * 0.04})`
    c.fillRect(ox, oy + rng() * h, w, 1 + rng() * 2 * k)
  }
  rm.fillStyle = rough.board; rm.fillRect(ox, oy, w, h)

  const coverBitmap = resolved.coverImage ? bitmaps?.get(resolved.coverImage) : undefined
  if (coverBitmap) {
    if (resolved.frameSquareArt) {
      c.fillStyle = resolved.secondary
      c.fillRect(ox, oy, w, h)
      const side = w - 64 * k
      const sx = ox + (w - side) / 2
      const sy = oy + (h - side) / 2
      drawCroppedBitmap(c, coverBitmap, sx, sy, side, side)
      c.strokeStyle = foil
      c.lineWidth = 4 * k
      c.strokeRect(sx, sy, side, side)
      rm.fillStyle = 'rgb(0,70,255)'
      rm.strokeStyle = 'rgb(0,70,255)'
      rm.lineWidth = 4 * k
      rm.strokeRect(sx, sy, side, side)
    } else {
      drawCroppedBitmap(c, coverBitmap, ox, oy, w, h)
    }
  } else {
    const borders: readonly [number, number][] = resolved.coverStyle === 'minimal'
      ? [[28 * k, 2.5 * k]]
      : resolved.coverStyle === 'framed'
        ? [[22 * k, 4 * k], [38 * k, 3 * k], [54 * k, 1.5 * k]]
        : [[26 * k, 5 * k], [42 * k, 2.5 * k]]
    for (const [inset, line] of borders) {
      for (const ctx of [c, rm]) {
        ctx.strokeStyle = ctx === c ? foil : 'rgb(0,70,255)'
        ctx.lineWidth = line
        ctx.strokeRect(ox + inset, oy + inset, w - inset * 2, h - inset * 2)
      }
    }
    const mid = ox + w / 2
    c.textAlign = 'center'; c.textBaseline = 'middle'
    const displayTitle = resolved.coverStyle === 'typographic' ? title.toLocaleUpperCase() : title
    const { lines, size } = wrapTitle(c, displayTitle, w - 130 * k, Math.round(46 * k), Math.round(20 * k), 5)
    c.font = `600 ${size}px Georgia, 'Times New Roman', serif`
    const lead = size * 1.25
    const top = oy + h * 0.33 - (lines.length - 1) * lead / 2
    lines.forEach((text, i) => {
      c.fillStyle = resolved.paletteId === 'ivory' ? 'rgba(255,255,255,.35)' : 'rgba(0,0,0,.5)'
      c.fillText(text, mid + 1.2 * k, top + i * lead + 1.2 * k)
      c.fillStyle = ink; c.fillText(text, mid, top + i * lead)
    })
    const fy = oy + h * 0.62
    for (const ctx of [c, rm]) {
      ctx.save()
      ctx.translate(mid, fy)
      ctx.fillStyle = ctx === c ? foil : 'rgb(0,70,255)'
      ctx.beginPath(); ctx.moveTo(0, -14 * k); ctx.lineTo(8 * k, 0); ctx.lineTo(0, 14 * k); ctx.lineTo(-8 * k, 0); ctx.closePath(); ctx.fill()
      for (const dx of [-26, 26]) { ctx.beginPath(); ctx.arc(dx * k, 0, 3 * k, 0, Math.PI * 2); ctx.fill() }
      ctx.restore()
    }
    const name = fitTitle(c, author, w - 130 * k, Math.round(26 * k), Math.round(14 * k))
    c.font = `600 ${name.size}px Georgia, 'Times New Roman', serif`
    c.fillStyle = resolved.paletteId === 'ivory' ? 'rgba(255,255,255,.35)' : 'rgba(0,0,0,.5)'
    c.fillText(name.text, mid + 1 * k, oy + h * 0.78 + 1 * k)
    c.fillStyle = foil; c.fillText(name.text, mid, oy + h * 0.78)
  }

  if (resolved.resolvedFormat) {
    c.fillStyle = c.strokeStyle = foil
    rm.fillStyle = rm.strokeStyle = 'rgb(0,70,255)'
    drawFormatEmblem(c, resolved.resolvedFormat, ox + w - 48 * k, oy + h - 48 * k, 28 * k)
    drawFormatEmblem(rm, resolved.resolvedFormat, ox + w - 48 * k, oy + h - 48 * k, 28 * k)
  }

  paintWearOverlay(c, rm, rng, resolved.resolvedWear, ox, oy, w, h, k)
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
function bookParts(t: number, h: number, d: number, paperback = false) {
  const board = Math.min(0.0025, t * 0.18)
  // The outer face of the +X board is the front cover; a box lists +X first, six vertices a face.
  const parts: { g: THREE.BufferGeometry; region: keyof Cell; front?: true }[] = []
  for (const s of [-1, 1]) {
    const g = new THREE.BoxGeometry(board, h, d - 0.004)
    g.translate(s * (t / 2 - board / 2), h / 2, -(d - 0.004) / 2 - 0.002)
    parts.push({ g, region: 'cover', ...(s > 0 ? { front: true as const } : {}) })
  }
  const pages = new THREE.BoxGeometry(Math.max(0.002, t - board * 2), h - 0.008, d - 0.01)
  pages.translate(0, h / 2, -(d - 0.01) / 2 - 0.004)
  parts.push({ g: pages, region: 'pages' })
  // Rounded spine (flatter on paperbacks).
  const seg = 8
  const spine = new THREE.PlaneGeometry(1, 1, seg, 1)
  const pos = spine.getAttribute('position')
  const curve = paperback ? 0.0012 : 0.0035
  const offset = paperback ? 0.0004 : 0.0012
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) + 0.5, v = pos.getY(i) + 0.5
    pos.setXYZ(i, -t / 2 + u * t, v * h, Math.sin(u * Math.PI) * curve - offset)
  }
  spine.computeVertexNormals()
  parts.push({ g: spine, region: 'spine' })
  return parts
}

export type BookShelf = { placed: Placement[]; mesh: THREE.Mesh; copyAt(faceIndex: number): string | undefined }

export function buildBooks(
  library: GuestLibrary,
  q: number,
  shadows: Shadow[],
  bitmaps?: Map<Blob, ImageBitmap>,
): BookShelf | undefined {
  const titles = new Map(library.books.map(b => [b.id, b]))
  const cases = activeBookcases(library.bookcases)
  const caseIndex = (p: Placement) => cases.findIndex(entry => entry.id === placementCaseId(p))
  const frames = cases.map(entry => ({ B: bookcaseFrame(entry), turn: bookcaseTurn(entry), dims: bookcaseDimensions3D(entry.config) }))
  const placed = library.placements
    .filter(isShelved)
    .filter(p => caseIndex(p) >= 0 && titles.has(p.bookId) && p.shelf >= 1 && p.shelf <= frames[caseIndex(p)].dims.shelfTops.length)
    .sort((a, b) => caseIndex(a) - caseIndex(b) || a.shelf - b.shelf || a.offset - b.offset || (a.elevation ?? 0) - (b.elevation ?? 0))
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

  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], colours: number[] = []
  const ranges: { end: number; copyId: string }[] = []
  const lean = leanAngleDeg * Math.PI / 180, yaw = angledYawDeg * Math.PI / 180
  let triangles = 0
  placed.forEach((copy, i) => {
    const { B, turn, dims: { shelfTops, spineFront, innerWidth, slotMargin } } = frames[caseIndex(copy)]
    const x0 = -innerWidth / 2 + slotMargin
    const book = titles.get(copy.bookId)!
    const resolved = resolveBinding(book)
    const t = copy.dimensions.thickness / 1000, h = copy.dimensions.height / 1000, d = copy.dimensions.depth / 1000
    const cell = drawBinding(c, rm, k, (i % COLS) * 136 * k, Math.floor(i / COLS) * 512 * k,
      book.title, resolved, hashString(copy.copyId), t, h, bitmaps)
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
        ry: turn, round: false, opacity: 0.78,
      })
    }
    let tile: [number, number, number, number] | undefined
    if (copy.orientation === 'face-out' || copy.orientation === 'angled') {
      const n = faced.indexOf(copy)
      const tx = (n % perRow) * coverW, ty = (rows + Math.floor(n / perRow)) * 512 * k
      drawCover(c, rm, k, tx, ty, book.title, book.author, resolved, hashString(copy.copyId), bitmaps)
      tile = [tx, ty, tx + coverW, ty + 512 * k]
    }
    for (const { g, region, front } of bookParts(t, h, d, resolved.material === 'paperback')) {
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
