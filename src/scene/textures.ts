// Procedural canvas textures for the nook. Everything is drawn from a seeded generator so
// the room looks the same on every visit and needs no downloaded assets.
import * as THREE from 'three'

export type Rng = () => number

export function seeded(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function hashString(text: string) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

export function makeCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  return canvas
}

function context(canvas: HTMLCanvasElement) {
  return canvas.getContext('2d', { willReadFrequently: false })!
}

export function texture(canvas: HTMLCanvasElement, options: { color?: boolean; repeat?: boolean } = {}) {
  const { color = true, repeat = true } = options
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace
  map.wrapS = map.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping
  map.anisotropy = 8
  return map
}

/** Tangent-space normal map from a grey height canvas, wrapping at the edges. */
export function normalCanvas(height: HTMLCanvasElement, strength: number) {
  const { width: w, height: h } = height
  const src = height.getContext('2d')!.getImageData(0, 0, w, h).data
  const out = makeCanvas(w, h)
  const ctx = context(out)
  const img = ctx.createImageData(w, h)
  const d = img.data
  const at = (x: number, y: number) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) -
        (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1))
      // Canvas rows run downward while texture V runs upward.
      const dy = (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1)) -
        (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1))
      let nx = -dx * strength, ny = -dy * strength
      const nz = 1
      const len = Math.hypot(nx, ny, nz)
      nx /= len; ny /= len
      const i = (y * w + x) * 4
      d[i] = (nx * 0.5 + 0.5) * 255
      d[i + 1] = (ny * 0.5 + 0.5) * 255
      d[i + 2] = (nz / len * 0.5 + 0.5) * 255
      d[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  return out
}

/** Smooth tileable value noise drawn as a scaled, repeating pattern. */
function noise(
  ctx: CanvasRenderingContext2D, rng: Rng, cells: number, alpha: number,
  mode: GlobalCompositeOperation = 'source-over', tint = (v: number) => `rgb(${v},${v},${v})`,
) {
  const n = Math.max(2, Math.round(cells))
  const small = makeCanvas(n, n)
  const sctx = context(small)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    sctx.fillStyle = tint(Math.floor(rng() * 255))
    sctx.fillRect(x, y, 1, 1)
  }
  const { width, height } = ctx.canvas
  const pattern = ctx.createPattern(small, 'repeat')!
  ctx.save()
  ctx.imageSmoothingEnabled = true
  ctx.globalAlpha = alpha
  ctx.globalCompositeOperation = mode
  ctx.scale(width / n, height / n)
  ctx.fillStyle = pattern
  ctx.fillRect(0, 0, n, n)
  ctx.restore()
}

/** Per-pixel speckle, for pores, wool and stone grit. */
function grain(ctx: CanvasRenderingContext2D, rng: Rng, amount: number) {
  const { width: w, height: h } = ctx.canvas
  const img = ctx.getImageData(0, 0, w, h)
  const d = img.data
  for (let i = 0; i < d.length; i += 4) {
    const k = (rng() - 0.5) * amount
    d[i] = Math.max(0, Math.min(255, d[i] + k))
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + k))
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + k))
  }
  ctx.putImageData(img, 0, 0)
}

const hsl = (h: number, s: number, l: number, a = 1) => `hsla(${h},${s}%,${l}%,${a})`

/** Wavy grain lines inside a rectangle. `along` is the grain direction. */
function woodGrain(
  ctx: CanvasRenderingContext2D, rng: Rng, x: number, y: number, w: number, h: number,
  along: 'x' | 'y', dark: string, light: string, density = 1,
) {
  const across = along === 'y' ? w : h
  const length = along === 'y' ? h : w
  const lines = Math.max(4, Math.round(across / 3 * density))
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
  for (let i = 0; i < lines; i++) {
    const c = rng() * across
    const amp = 1 + rng() * across * 0.04
    const freq = (0.5 + rng() * 2) * Math.PI * 2 / length
    const phase = rng() * 6.3
    const drift = (rng() - 0.5) * across * 0.08
    ctx.beginPath()
    for (let t = 0; t <= length; t += 6) {
      const o = c + Math.sin(t * freq + phase) * amp + drift * (t / length)
      const px = along === 'y' ? x + o : x + t
      const py = along === 'y' ? y + t : y + o
      if (t === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py)
    }
    const isLight = rng() < 0.25
    ctx.strokeStyle = isLight ? light : dark
    ctx.globalAlpha = 0.08 + rng() * 0.28
    ctx.lineWidth = 0.6 + rng() * (isLight ? 1.5 : 2.4)
    ctx.stroke()
  }
  // Cathedral figure: nested arches in flat-sawn boards.
  if (rng() < 0.7) {
    const centre = rng() * across
    const tip = rng() * length
    for (let k = 0; k < 6; k++) {
      const spread = 6 + k * across * 0.06
      ctx.beginPath()
      for (let t = -length * 0.6; t <= 0; t += 6) {
        const o = spread * Math.sqrt(-t / (length * 0.6))
        const p1 = tip + t
        const px = along === 'y' ? x + centre - o : x + p1
        const py = along === 'y' ? y + p1 : y + centre - o
        if (t === -length * 0.6) ctx.moveTo(px, py); else ctx.lineTo(px, py)
      }
      ctx.strokeStyle = dark
      ctx.globalAlpha = 0.12
      ctx.lineWidth = 1.2
      ctx.stroke()
    }
  }
  ctx.restore()
}

export type Surface = { map: THREE.Texture; normal: THREE.Texture; rough?: THREE.Texture }

function surface(color: HTMLCanvasElement, height: HTMLCanvasElement, strength: number, rough?: HTMLCanvasElement): Surface {
  return {
    map: texture(color),
    normal: texture(normalCanvas(height, strength), { color: false }),
    rough: rough && texture(rough, { color: false }),
  }
}

/** Oak floorboards running toward the window. One tile spans 2 m. */
export function floorBoards(rng: Rng, q: number): Surface {
  const S = Math.round(1024 * q)
  const color = makeCanvas(S, S), height = makeCanvas(S, S), rough = makeCanvas(S, S)
  const c = context(color), h = context(height), r = context(rough)
  const cols = 12
  const pw = S / cols
  for (let col = 0; col < cols; col++) {
    const joints = [rng() * S]
    while (joints.length < 2 + Math.floor(rng() * 2)) joints.push(rng() * S)
    joints.sort((a, b) => a - b)
    for (let j = 0; j < joints.length; j++) {
      const start = joints[j]
      const end = j + 1 < joints.length ? joints[j + 1] : joints[0] + S
      for (const shift of [0, -S]) {
        const x = col * pw, y = start + shift, len = end - start
        const tone = rng()
        c.fillStyle = hsl(22 + tone * 8, 33 + tone * 9, 23 + tone * 9)
        c.fillRect(x, y, pw, len)
        const g = c.createLinearGradient(x, 0, x + pw, 0)
        g.addColorStop(0, 'rgba(0,0,0,.22)'); g.addColorStop(0.2, 'rgba(255,220,170,.05)')
        g.addColorStop(0.8, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.25)')
        c.fillStyle = g
        c.fillRect(x, y, pw, len)
        woodGrain(c, rng, x, y, pw, len, 'y', '#1e0c04', '#c98a52', 1.2)
        const hv = 165 + rng() * 25 | 0
        h.fillStyle = `rgb(${hv},${hv},${hv})`
        h.fillRect(x, y, pw, len)
        woodGrain(h, rng, x, y, pw, len, 'y', '#707070', '#d0d0d0', 0.6)
        const worn = 105 + rng() * 54
        r.fillStyle = `rgb(${worn},${worn},${worn})`
        r.fillRect(x, y, pw, len)
        // End joint.
        for (const ctx of [c, h]) {
          ctx.fillStyle = ctx === c ? '#140803' : '#202020'
          ctx.fillRect(x, y, pw, Math.max(1, S / 512))
        }
      }
    }
    for (const ctx of [c, h]) {
      ctx.fillStyle = ctx === c ? '#120702' : '#101010'
      ctx.fillRect(col * pw, 0, Math.max(1.5, S / 400), S)
    }
  }
  noise(c, rng, 6, 0.18, 'multiply', v => hsl(25, 30, 40 + v / 6))
  noise(c, rng, 40, 0.1, 'overlay')
  noise(r, rng, 10, 0.35, 'source-over')
  grain(h, rng, 18)
  return surface(color, height, 3, rough)
}

/** Polished walnut with grain along U. One tile spans 0.6 m. */
export function walnut(rng: Rng, q: number): Surface {
  const S = Math.round(512 * q)
  const color = makeCanvas(S, S), height = makeCanvas(S, S)
  const c = context(color), h = context(height)
  const g = c.createLinearGradient(0, 0, 0, S)
  for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, hsl(20 + rng() * 6, 38, 23 + rng() * 8))
  c.fillStyle = g
  c.fillRect(0, 0, S, S)
  woodGrain(c, rng, 0, 0, S, S, 'x', '#140602', '#b0643a', 1.4)
  noise(c, rng, 5, 0.2, 'overlay')
  h.fillStyle = '#909090'
  h.fillRect(0, 0, S, S)
  woodGrain(h, rng, 0, 0, S, S, 'x', '#606060', '#b0b0b0', 0.8)
  grain(h, rng, 10)
  return surface(color, height, 1.2)
}

/**
 * Gothic wall panelling: one bay is 1.05 m wide and runs floor to ceiling (4.2 m), with a
 * dado, chair rail, tall pointed panels with carved cusps and a quatrefoil frieze.
 */
export function panelling(rng: Rng, q: number): Surface {
  const W = Math.round(512 * q), H = Math.round(2048 * q)
  const color = makeCanvas(W, H), height = makeCanvas(W, H)
  const c = context(color), h = context(height)
  const px = W / 1.05, py = H / 4.2
  const X = (m: number) => m * px
  const Y = (m: number) => H - m * py

  c.fillStyle = hsl(22, 40, 22)
  c.fillRect(0, 0, W, H)
  woodGrain(c, rng, 0, 0, W, H, 'y', '#120501', '#b56a3c', 1)
  noise(c, rng, 4, 0.22, 'overlay')
  h.fillStyle = '#b4b4b4'
  h.fillRect(0, 0, W, H)
  woodGrain(h, rng, 0, 0, W, H, 'y', '#9a9a9a', '#c8c8c8', 0.4)

  const field = (x0: number, y0: number, x1: number, y1: number, arch: number) => {
    // A recessed field with a raised centre; `arch` adds a pointed head (metres).
    const path = (inset: number) => {
      const p = new Path2D()
      const l = X(x0) + inset, r = X(x1) - inset, b = Y(y0) - inset, t = Y(y1) + inset
      p.moveTo(l, b); p.lineTo(l, t)
      if (arch > 0) {
        const apex = Y(y1 + arch) + inset
        p.quadraticCurveTo(l, apex + (t - apex) * 0.1, (l + r) / 2, apex)
        p.quadraticCurveTo(r, apex + (t - apex) * 0.1, r, t)
      } else p.lineTo(r, t)
      p.lineTo(r, b); p.closePath()
      return p
    }
    const s = W / 512
    h.fillStyle = '#5a5a5a'; h.fill(path(0))
    h.fillStyle = '#7a7a7a'; h.fill(path(6 * s))
    h.fillStyle = '#969696'; h.fill(path(11 * s))
    h.fillStyle = '#a8a8a8'; h.fill(path(16 * s))
    // Shading: a dark lip under the top rail, a warm highlight on the lower moulding.
    c.save()
    c.fillStyle = 'rgba(20,6,0,.28)'; c.fill(path(0))
    c.fillStyle = 'rgba(255,190,130,.05)'; c.fill(path(16 * s))
    c.lineWidth = 3 * s
    c.strokeStyle = 'rgba(0,0,0,.55)'; c.stroke(path(1.5 * s))
    c.strokeStyle = 'rgba(255,195,140,.22)'; c.stroke(path(9 * s))
    c.restore()
  }
  const carve = (cx: number, cy: number, radius: number, lobes: number) => {
    for (const [ctx, ink, lit] of [[c, 'rgba(8,2,0,.65)', 'rgba(255,200,150,.18)'], [h, '#404040', '#d0d0d0']] as const) {
      ctx.save()
      ctx.lineWidth = W / 512 * 3
      for (let k = 0; k < lobes; k++) {
        const a = -Math.PI / 2 + k * Math.PI * 2 / lobes
        ctx.beginPath()
        ctx.arc(X(cx) + Math.cos(a) * X(radius) * 0.55, Y(cy) + Math.sin(a) * X(radius) * 0.55, X(radius) * 0.5, 0, Math.PI * 2)
        ctx.strokeStyle = ink; ctx.stroke()
        ctx.translate(1, 1); ctx.strokeStyle = lit; ctx.stroke(); ctx.translate(-1, -1)
      }
      ctx.beginPath()
      ctx.arc(X(cx), Y(cy), X(radius) * 1.1, 0, Math.PI * 2)
      ctx.strokeStyle = ink; ctx.stroke()
      ctx.restore()
    }
  }
  // Skirting.
  c.fillStyle = 'rgba(8,2,0,.55)'; c.fillRect(0, Y(0.2), W, H)
  h.fillStyle = '#d0d0d0'; h.fillRect(0, Y(0.2), W, Y(0) - Y(0.2))
  // Dado panel, chair rail, tall arched panel, frieze.
  field(0.13, 0.3, 0.92, 0.84, 0)
  for (const [ctx, a, b] of [[c, 'rgba(255,190,140,.16)', 'rgba(0,0,0,.45)'], [h, '#e8e8e8', '#505050']] as const) {
    ctx.fillStyle = a; ctx.fillRect(0, Y(1.0), W, Y(0.94) - Y(1.0))
    ctx.fillStyle = b; ctx.fillRect(0, Y(0.94), W, Y(0.92) - Y(0.94))
  }
  field(0.13, 1.1, 0.92, 2.95, 0.38)
  carve(0.525, 3.0, 0.13, 3)
  carve(0.525, 1.85, 0.09, 4)
  for (const [ctx, ink] of [[c, 'rgba(0,0,0,.5)'], [h, '#505050']] as const) {
    ctx.fillStyle = ink; ctx.fillRect(0, Y(3.55), W, Y(3.5) - Y(3.55))
  }
  field(0.13, 3.62, 0.92, 3.98, 0)
  carve(0.3, 3.8, 0.07, 4); carve(0.75, 3.8, 0.07, 4)
  // Vertical stile shadow at the tile edges (between bays).
  for (const [ctx, ink] of [[c, 'rgba(0,0,0,.5)'], [h, '#606060']] as const) {
    ctx.fillStyle = ink
    ctx.fillRect(0, 0, W / 512 * 3, H)
  }
  grain(h, rng, 8)
  return surface(color, height, 4)
}

/** Weathered limestone ashlar. One tile spans 2 m. */
export function stone(rng: Rng, q: number): Surface {
  const S = Math.round(1024 * q)
  const color = makeCanvas(S, S), height = makeCanvas(S, S), rough = makeCanvas(S, S)
  const c = context(color), h = context(height), r = context(rough)
  c.fillStyle = '#6b6152'; c.fillRect(0, 0, S, S)
  h.fillStyle = '#303030'; h.fillRect(0, 0, S, S)
  r.fillStyle = '#e0e0e0'; r.fillRect(0, 0, S, S)
  const courses = [0.34, 0.3, 0.38, 0.32, 0.36, 0.3]
  const m = S / 2
  const mortar = Math.max(2, 0.012 * m)
  let y = 0
  for (const course of courses) {
    const ch = course * m
    let x = -rng() * 0.6 * m
    const start = x
    while (x < start + S) {
      const len = (0.45 + rng() * 0.45) * m
      const w = Math.min(len, start + S - x)
      for (const shift of [0, S, -S]) {
        const bx = x + shift + mortar / 2, by = y + mortar / 2, bw = w - mortar, bh = ch - mortar
        if (bx > S || bx + bw < 0) continue
        const tone = rng()
        c.fillStyle = hsl(34 + tone * 8, 10 + tone * 10, 52 + tone * 14)
        c.fillRect(bx, by, bw, bh)
        // Rounded arrises in the height map.
        for (let k = 0; k < 4; k++) {
          const v = 120 + k * 30 + (rng() * 10 | 0)
          h.fillStyle = `rgb(${v},${v},${v})`
          const ins = k * Math.max(1, S / 512) * 1.6
          h.fillRect(bx + ins, by + ins, bw - ins * 2, bh - ins * 2)
        }
        const rv = 1105 + rng() * 54
        r.fillStyle = `rgb(${rv},${rv},${rv})`
        r.fillRect(bx, by, bw, bh)
        // Soot and lichen patches, chips at corners.
        c.save()
        c.beginPath(); c.rect(bx, by, bw, bh); c.clip()
        for (let k = 0; k < 6; k++) {
          const gx = bx + rng() * bw, gy = by + rng() * bh, gr = (0.05 + rng() * 0.15) * m
          const grad = c.createRadialGradient(gx, gy, 0, gx, gy, gr)
          const tint = rng() < 0.5 ? 'rgba(60,50,40,.18)' : 'rgba(210,195,170,.16)'
          grad.addColorStop(0, tint); grad.addColorStop(1, 'rgba(0,0,0,0)')
          c.fillStyle = grad; c.fillRect(gx - gr, gy - gr, gr * 2, gr * 2)
        }
        const edge = c.createLinearGradient(0, by, 0, by + bh)
        edge.addColorStop(0, 'rgba(255,240,215,.12)'); edge.addColorStop(0.15, 'rgba(0,0,0,0)')
        edge.addColorStop(0.85, 'rgba(0,0,0,0)'); edge.addColorStop(1, 'rgba(20,10,0,.22)')
        c.fillStyle = edge; c.fillRect(bx, by, bw, bh)
        c.restore()
        for (let k = 0; k < 3; k++) {
          const cx = bx + (rng() < 0.5 ? 0 : bw) + (rng() - 0.5) * 8, cy = by + rng() * bh
          h.fillStyle = '#4a4a4a'
          h.beginPath(); h.arc(cx, cy, 2 + rng() * 6 * q, 0, Math.PI * 2); h.fill()
        }
      }
      x += len
    }
    y += ch
  }
  noise(c, rng, 8, 0.22, 'multiply', v => hsl(30, 15, 45 + v / 5))
  noise(c, rng, 60, 0.12, 'overlay')
  grain(c, rng, 22)
  grain(h, rng, 40)
  return surface(color, height, 2.5, rough)
}

/** Dressed limestone for tracery and mouldings: no joints, soft tooling and weathering. One tile spans 0.6 m. */
export function freestone(rng: Rng, q: number): Surface {
  const S = Math.round(256 * q)
  const color = makeCanvas(S, S), height = makeCanvas(S, S)
  const c = context(color), h = context(height)
  c.fillStyle = '#9a8a70'; c.fillRect(0, 0, S, S)
  noise(c, rng, 5, 0.35, 'source-over', v => hsl(36, 14, 48 + v / 14))
  noise(c, rng, 24, 0.18, 'overlay')
  h.fillStyle = '#808080'; h.fillRect(0, 0, S, S)
  noise(h, rng, 32, 0.4)
  grain(c, rng, 14)
  grain(h, rng, 50)
  return surface(color, height, 0.8)
}

/** Worn oxblood leather with creases and lighter rub marks. One tile spans 0.5 m. */
export function leather(rng: Rng, q: number): Surface {
  const S = Math.round(512 * q)
  const color = makeCanvas(S, S), height = makeCanvas(S, S), rough = makeCanvas(S, S)
  const c = context(color), h = context(height), r = context(rough)
  paintLeather(c, rng, S)
  r.fillStyle = '#8c8c8c'; r.fillRect(0, 0, S, S)
  noise(r, rng, 7, 0.5)
  h.fillStyle = '#909090'; h.fillRect(0, 0, S, S)
  for (let i = 0; i < 260; i++) {
    const x = rng() * S, y = rng() * S, a = rng() * Math.PI, len = (4 + rng() * 22) * q * 2
    const bend = (rng() - 0.5) * len
    const draw = (ctx: CanvasRenderingContext2D, style: string, width: number, ox = 0) => {
      ctx.beginPath()
      ctx.moveTo(x + ox, y + ox)
      ctx.quadraticCurveTo(x + Math.cos(a) * len / 2 - Math.sin(a) * bend + ox, y + Math.sin(a) * len / 2 + Math.cos(a) * bend + ox,
        x + Math.cos(a) * len + ox, y + Math.sin(a) * len + ox)
      ctx.strokeStyle = style; ctx.lineWidth = width; ctx.stroke()
    }
    for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
      if (Math.abs(dx) + Math.abs(dy) > 0 && (x + dx < -40 || x + dx > S + 40 || y + dy < -40 || y + dy > S + 40)) continue
      c.save(); c.translate(dx, dy)
      draw(c, 'rgba(22,8,4,.22)', 0.8 + rng())
      draw(c, 'rgba(170,110,80,.08)', 1, 1)
      c.restore()
      h.save(); h.translate(dx, dy)
      draw(h, '#404040', 1.5 + rng() * 1.5)
      h.restore()
      r.save(); r.translate(dx, dy)
      draw(r, '#d0d0d0', 2)
      r.restore()
    }
  }
  grain(c, rng, 10)
  grain(h, rng, 70)
  return surface(color, height, 1.6, rough)
}

/** Aged oxblood: deep red-brown with lighter, browner rub where hands and backs wear it. */
function paintLeather(c: CanvasRenderingContext2D, rng: Rng, S: number) {
  c.fillStyle = '#42170f'; c.fillRect(0, 0, S, S)
  noise(c, rng, 6, 0.6, 'source-over', v => `rgb(${52 + v / 6 | 0},${19 + v / 10 | 0},${13 + v / 14 | 0})`)
  noise(c, rng, 18, 0.25, 'overlay')
  noise(c, rng, 4, 0.35, 'screen', v => `rgb(${v / 2.8 | 0},${v / 4.6 | 0},${v / 7 | 0})`)
}

/** Deep-buttoned leather panel, 5 × 4 diamonds; UVs span the whole panel. */
export function tufting(rng: Rng, q: number): Surface {
  const W = Math.round(512 * q), H = Math.round(384 * q)
  const color = makeCanvas(W, H), height = makeCanvas(W, H)
  const c = context(color), h = context(height)
  paintLeather(c, rng, Math.max(W, H))
  h.fillStyle = '#a0a0a0'; h.fillRect(0, 0, W, H)
  const pts: [number, number][] = []
  for (let r = 0; r <= 4; r++) for (let k = 0; k <= 5; k++) if ((r + k) % 2 === 0) pts.push([k / 5 * W, H - r / 4 * H])
  // Pleats between diagonal neighbours.
  for (const [x, y] of pts) for (const [x2, y2] of pts) {
    if (Math.abs(Math.abs(x2 - x) - W / 5) > 1 || Math.abs(Math.abs(y2 - y) - H / 4) > 1 || x2 < x) continue
    for (const [ctx, ink, width] of [[c, 'rgba(20,4,2,.55)', 3 * q], [h, '#303030', 7 * q], [c, 'rgba(160,90,60,.12)', 1.5 * q]] as const) {
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2)
      ctx.strokeStyle = ink; ctx.lineWidth = width; ctx.stroke()
    }
  }
  for (const [x, y] of pts) {
    for (const ctx of [c, h]) {
      const g = ctx.createRadialGradient(x, y, 0, x, y, 26 * q)
      g.addColorStop(0, ctx === c ? 'rgba(15,3,2,.65)' : 'rgba(20,20,20,1)'); g.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g; ctx.fillRect(x - 26 * q, y - 26 * q, 52 * q, 52 * q)
    }
  }
  grain(c, rng, 10)
  grain(h, rng, 30)
  return surface(color, height, 3)
}

/** Green tartan wool throw with fringed ends (alpha); U across, V along its length. */
export function tartan(rng: Rng, q: number): Surface {
  const W = Math.round(512 * q), H = Math.round(1024 * q)
  const color = makeCanvas(W, H), height = makeCanvas(W, H)
  const c = context(color), h = context(height)
  const fringe = Math.round(H * 0.07)
  const sett: [string, number][] = [
    ['#203a22', 24], ['#2f5131', 40], ['#9a8a44', 3], ['#2f5131', 12], ['#14261a', 18],
    ['#3b5b2d', 28], ['#c0a858', 2], ['#3b5b2d', 10], ['#14261a', 8],
  ]
  const unit = sett.reduce((s, [, w]) => s + w, 0)
  const scale = W / 512 * 1.1
  c.fillStyle = '#233f24'; c.fillRect(0, fringe, W, H - fringe * 2)
  for (const vertical of [false, true]) {
    let p = 0
    c.globalAlpha = vertical ? 0.55 : 0.75
    while (p < (vertical ? W : H)) {
      for (const [col, w] of sett) {
        c.fillStyle = col
        if (vertical) c.fillRect(p, fringe, w * scale, H - fringe * 2)
        else c.fillRect(0, Math.max(p, fringe), W, Math.min(w * scale, H - fringe - p))
        p += w * scale
      }
      if (unit <= 0) break
    }
  }
  c.globalAlpha = 1
  // Twill.
  c.save(); c.beginPath(); c.rect(0, fringe, W, H - fringe * 2); c.clip()
  h.fillStyle = '#808080'; h.fillRect(0, 0, W, H)
  for (let d = -H; d < W + H; d += 3 * scale) {
    for (const [ctx, ink] of [[c, 'rgba(0,0,0,.14)'], [h, '#5a5a5a']] as const) {
      ctx.beginPath(); ctx.moveTo(d, fringe); ctx.lineTo(d + H, H - fringe)
      ctx.strokeStyle = ink; ctx.lineWidth = 1.1 * scale; ctx.stroke()
    }
  }
  c.restore()
  noise(c, rng, 30, 0.18, 'overlay')
  grain(c, rng, 18)
  // Fringe: twisted tassels.
  for (const top of [true, false]) {
    const y0 = top ? fringe : H - fringe
    for (let x = 2; x < W; x += 6 * scale) {
      const len = fringe * (0.75 + rng() * 0.25)
      for (const [ctx, ink] of [[c, rng() < 0.5 ? '#2b4a2a' : '#3e5c30'], [h, '#a0a0a0']] as const) {
        ctx.beginPath()
        ctx.moveTo(x, y0)
        ctx.quadraticCurveTo(x + (rng() - 0.5) * 6, y0 + (top ? -len / 2 : len / 2), x + (rng() - 0.5) * 8, y0 + (top ? -len : len))
        ctx.strokeStyle = ink; ctx.lineWidth = 2.6 * scale; ctx.stroke()
      }
    }
  }
  return surface(color, height, 2)
}

/** Medallion carpet in crimson, indigo, teal and gold; not tiled. */
export function rug(rng: Rng, q: number): THREE.Texture {
  const W = Math.round(1024 * q), H = Math.round(1600 * q)
  const cv = makeCanvas(W, H)
  const c = context(cv)
  const crimson = '#712f2a', deep = '#572224', indigo = '#323444', teal = '#485450'
  const gold = '#b68b52', cream = '#d6b988', ink = '#392225'
  const k = W / 1024
  c.fillStyle = crimson; c.fillRect(0, 0, W, H)

  const rosette = (x: number, y: number, r: number, petals: number, a: string, b: string, centre: string) => {
    c.save(); c.translate(x, y)
    for (let i = 0; i < petals; i++) {
      c.rotate(Math.PI * 2 / petals)
      c.beginPath(); c.ellipse(r * 0.55, 0, r * 0.45, r * 0.22, 0, 0, Math.PI * 2)
      c.fillStyle = i % 2 ? a : b; c.fill()
    }
    c.beginPath(); c.arc(0, 0, r * 0.28, 0, Math.PI * 2); c.fillStyle = centre; c.fill()
    c.restore()
  }
  const lozenge = (x: number, y: number, rx: number, ry: number, fill: string, stroke?: string) => {
    c.beginPath()
    for (let i = 0; i <= 16; i++) {
      const t = i / 16 * Math.PI * 2
      const wobble = 1 + 0.12 * Math.cos(t * 8)
      const px = x + Math.sin(t) * rx * wobble, py = y - Math.cos(t) * ry * wobble
      const sx = Math.sign(Math.sin(t)) * Math.pow(Math.abs(Math.sin(t)), 0.8)
      const sy = Math.sign(Math.cos(t)) * Math.pow(Math.abs(Math.cos(t)), 0.8)
      if (i === 0) c.moveTo(x + sx * rx, y - sy * ry); else c.lineTo((px + x + sx * rx) / 2, (py + y - sy * ry) / 2)
    }
    c.closePath(); c.fillStyle = fill; c.fill()
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = 4 * k; c.stroke() }
  }

  // Field with small scattered motifs.
  const border = 120 * k
  for (let i = 0; i < 260; i++) {
    const x = border + rng() * (W - border * 2), y = border + rng() * (H - border * 2)
    if (rng() < 0.5) rosette(x, y, (8 + rng() * 10) * k, 6, gold, teal, cream)
    else {
      c.save(); c.translate(x, y); c.rotate(rng() * Math.PI)
      c.fillStyle = rng() < 0.5 ? teal : indigo
      c.beginPath(); c.ellipse(0, 0, 14 * k, 5 * k, 0, 0, Math.PI * 2); c.fill()
      c.restore()
    }
  }
  // Vine tracery across the field.
  c.strokeStyle = 'rgba(200,160,90,.45)'; c.lineWidth = 2.5 * k
  for (let i = 0; i < 26; i++) {
    c.beginPath()
    let x = border + rng() * (W - border * 2), y = border + rng() * (H - border * 2)
    c.moveTo(x, y)
    for (let s = 0; s < 5; s++) {
      const nx = x + (rng() - 0.5) * 160 * k, ny = y + (rng() - 0.5) * 160 * k
      c.quadraticCurveTo((x + nx) / 2 + (rng() - 0.5) * 60 * k, (y + ny) / 2, nx, ny)
      x = nx; y = ny
    }
    c.stroke()
  }
  // Central medallion and pendants.
  const cx = W / 2, cy = H / 2
  lozenge(cx, cy, 300 * k, 420 * k, indigo, gold)
  lozenge(cx, cy, 240 * k, 340 * k, teal)
  lozenge(cx, cy, 190 * k, 270 * k, deep, cream)
  lozenge(cx, cy, 110 * k, 160 * k, indigo, gold)
  rosette(cx, cy, 80 * k, 12, gold, crimson, cream)
  rosette(cx, cy, 34 * k, 8, teal, cream, crimson)
  for (const s of [-1, 1]) {
    lozenge(cx, cy + s * 520 * k, 80 * k, 70 * k, indigo, gold)
    rosette(cx, cy + s * 520 * k, 40 * k, 8, gold, teal, cream)
    for (let i = 0; i < 8; i++) rosette(cx + (rng() - 0.5) * 380 * k, cy + s * (260 + rng() * 200) * k, 14 * k, 6, cream, gold, teal)
  }
  // Corner spandrels.
  for (const [sx, sy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    const x = sx ? W - border : border, y = sy ? H - border : border
    c.save(); c.translate(x, y); c.scale(sx ? -1 : 1, sy ? -1 : 1)
    c.beginPath(); c.moveTo(0, 0); c.lineTo(260 * k, 0)
    c.quadraticCurveTo(200 * k, 200 * k, 0, 300 * k); c.closePath()
    c.fillStyle = indigo; c.fill(); c.strokeStyle = gold; c.lineWidth = 4 * k; c.stroke()
    rosette(70 * k, 80 * k, 30 * k, 8, gold, teal, cream)
    c.restore()
  }
  // Mirror a woven spray into four quadrants. Broken gold stems, pairs of
  // leaves and flowers pick out the outlines of the central medallion.
  c.save()
  c.translate(cx, cy)
  c.scale(k, k)
  c.globalAlpha = 0.72
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    c.save()
    c.scale(sx, sy)
    for (let row = 0; row < 9; row++) for (let col = 0; col < 5; col++) {
      const x = 36 + col * 79, y = 36 + row * 75
      const d = Math.hypot(x / 300, y / 420)
      if (d < 0.22 || (x < 100 && y > 440 && y < 595)) continue
      const dark = d <= 1.04 && d > 0.6 || x > 296 && y > 540
      c.save()
      c.translate(x, y)
      c.rotate((col + row) % 2 ? Math.PI / 2 : 0)
      c.strokeStyle = dark ? '#b78551' : '#9b704b'
      c.lineWidth = 2.8
      c.beginPath()
      c.moveTo(-39, -38)
      c.bezierCurveTo(15, -36, -15, 36, 39, 38)
      c.stroke()
      for (const sign of [-1, 1]) {
        c.beginPath()
        c.ellipse(17 * sign, 21 * sign, 11, 4, -0.85, 0, Math.PI * 2)
        c.fillStyle = dark ? cream : teal
        c.fill()
        rosette(sign * 27, -sign * 22, 6, 5, cream, gold, deep)
      }
      rosette(0, 0, (row + col) % 2 ? 16 : 11, 8, gold, dark ? crimson : indigo, cream)
      c.restore()
    }
    c.restore()
  }
  c.restore()
  // Borders: guard stripes and a main band with repeating rosettes.
  const band = (inset: number, width: number, fill: string) => {
    c.fillStyle = fill
    c.fillRect(inset, inset, W - inset * 2, width)
    c.fillRect(inset, H - inset - width, W - inset * 2, width)
    c.fillRect(inset, inset, width, H - inset * 2)
    c.fillRect(W - inset - width, inset, width, H - inset * 2)
  }
  band(0, 22 * k, ink)
  band(22 * k, 10 * k, gold)
  band(32 * k, 70 * k, indigo)
  band(102 * k, 8 * k, gold)
  band(110 * k, 10 * k, ink)
  const along = (len: number, step: number, f: (t: number) => void) => { for (let t = step / 2; t < len; t += step) f(t) }
  along(W, 64 * k, t => { rosette(t, 67 * k, 24 * k, 8, crimson, gold, cream); rosette(t, H - 67 * k, 24 * k, 8, crimson, gold, cream) })
  along(H, 64 * k, t => { rosette(67 * k, t, 24 * k, 8, teal, gold, cream); rosette(W - 67 * k, t, 24 * k, 8, teal, gold, cream) })
  // Wool: knot grid, abrasion and colour drift.
  c.globalAlpha = 0.08
  c.fillStyle = '#000'
  for (let y = 0; y < H; y += 3) c.fillRect(0, y, W, 1)
  c.globalAlpha = 1
  noise(c, rng, 10, 0.25, 'overlay')
  noise(c, rng, 3, 0.25, 'multiply', v => hsl(10, 20, 55 + v / 6))
  // Sparse worn knots soften the larger colour fields.
  c.globalAlpha = 0.26
  for (let i = 0; i < 30000 * q; i++) {
    c.fillStyle = i % 2 ? '#bc935f' : '#382026'
    c.fillRect(rng() * W, rng() * H, 5 * k, 2 * k)
  }
  c.globalAlpha = 1
  grain(c, rng, 48)
  return texture(cv, { repeat: false })
}

/** Fine wool pile for the rug normal map, tiled many times. */
export function pile(rng: Rng): THREE.Texture {
  const S = 256
  const h = makeCanvas(S, S)
  const c = context(h)
  c.fillStyle = '#808080'; c.fillRect(0, 0, S, S)
  for (let y = 0; y < S; y += 4) for (let x = 0; x < S; x += 4) {
    const v = 100 + rng() * 100 | 0
    c.fillStyle = `rgb(${v},${v},${v})`
    c.beginPath(); c.arc(x + 2, y + 2, 2, 0, Math.PI * 2); c.fill()
  }
  grain(c, rng, 50)
  return texture(normalCanvas(h, 2.5), { color: false })
}

/** Cream linen cushion with embroidered vines. */
export function linen(rng: Rng): THREE.Texture {
  const S = 256
  const cv = makeCanvas(S, S)
  const c = context(cv)
  c.fillStyle = '#d9cba6'; c.fillRect(0, 0, S, S)
  noise(c, rng, 40, 0.15, 'overlay')
  for (let i = 0; i < 7; i++) {
    let x = rng() * S, y = S
    c.strokeStyle = '#4c5f34'; c.lineWidth = 2
    c.beginPath(); c.moveTo(x, y)
    for (let s = 0; s < 8; s++) {
      const nx = x + (rng() - 0.5) * 50, ny = y - S / 8
      c.quadraticCurveTo(x + (rng() - 0.5) * 40, (y + ny) / 2, nx, ny)
      c.stroke()
      c.save(); c.translate(nx, ny); c.rotate(rng() * 6.3)
      c.fillStyle = rng() < 0.3 ? '#8a3a2c' : '#5c7240'
      c.beginPath(); c.ellipse(7, 0, 7, 3, 0, 0, Math.PI * 2); c.fill()
      c.restore()
      x = nx; y = ny
    }
  }
  grain(c, rng, 14)
  return texture(cv)
}

/** Ivy leaf with transparent background. */
export function ivyLeaf(): THREE.Texture {
  const S = 128
  const cv = makeCanvas(S, S)
  const c = context(cv)
  c.translate(S / 2, S * 0.92)
  c.beginPath()
  c.moveTo(0, 0)
  c.bezierCurveTo(-30, -10, -62, -30, -48, -64)
  c.bezierCurveTo(-40, -70, -30, -64, -24, -80)
  c.bezierCurveTo(-18, -100, -6, -112, 0, -116)
  c.bezierCurveTo(6, -112, 18, -100, 24, -80)
  c.bezierCurveTo(30, -64, 40, -70, 48, -64)
  c.bezierCurveTo(62, -30, 30, -10, 0, 0)
  const g = c.createLinearGradient(-50, -110, 50, 0)
  g.addColorStop(0, '#3f5a2a'); g.addColorStop(1, '#1d3318')
  c.fillStyle = g; c.fill()
  c.strokeStyle = 'rgba(170,190,120,.5)'; c.lineWidth = 2
  c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -100)
  c.moveTo(0, -30); c.lineTo(-36, -58); c.moveTo(0, -30); c.lineTo(36, -58); c.stroke()
  return texture(cv, { repeat: false })
}

/** Soft radial glow for lamp halos and candle flames. */
export function glow(): THREE.Texture {
  const S = 128
  const cv = makeCanvas(S, S)
  const c = context(cv)
  const g = c.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2)
  g.addColorStop(0, 'rgba(255,236,200,1)'); g.addColorStop(0.15, 'rgba(255,196,120,.55)')
  g.addColorStop(0.45, 'rgba(255,150,70,.14)'); g.addColorStop(1, 'rgba(255,120,40,0)')
  c.fillStyle = g; c.fillRect(0, 0, S, S)
  return texture(cv, { repeat: false })
}

/** Contact shadows: left half radial, right half a soft rectangle. Alpha only matters. */
export function contactShadow(): THREE.Texture {
  const W = 256, H = 128
  const cv = makeCanvas(W, H)
  const c = context(cv)
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 62)
  g.addColorStop(0, 'rgba(0,0,0,.95)'); g.addColorStop(0.55, 'rgba(0,0,0,.55)'); g.addColorStop(1, 'rgba(0,0,0,0)')
  c.fillStyle = g; c.fillRect(0, 0, 128, 128)
  c.filter = 'blur(9px)'
  c.fillStyle = 'rgba(0,0,0,.9)'
  c.fillRect(128 + 18, 18, 92, 92)
  c.filter = 'none'
  // Fallback when canvas filters are unsupported: layered rectangles.
  const probe = c.getImageData(128 + 4, 64, 1, 1).data[3]
  if (probe === 0) {
    c.clearRect(128, 0, 128, 128)
    for (let i = 0; i < 14; i++) {
      c.fillStyle = 'rgba(0,0,0,.09)'
      c.fillRect(128 + 4 + i * 2.5, 4 + i * 2.5, 120 - i * 5, 120 - i * 5)
    }
  }
  return texture(cv, { color: false, repeat: false })
}

/** Leaded glazing: diamond quarries with alpha. One tile spans 0.32 m. */
export function quarries(): THREE.Texture {
  const S = 128
  const cv = makeCanvas(S, S)
  const c = context(cv)
  c.fillStyle = 'rgba(170,190,220,.05)'; c.fillRect(0, 0, S, S)
  c.strokeStyle = 'rgba(40,40,44,.20)'; c.lineWidth = 1.4
  c.beginPath()
  c.moveTo(0, S / 2); c.lineTo(S / 2, 0); c.lineTo(S, S / 2); c.lineTo(S / 2, S); c.closePath()
  c.moveTo(-S / 2, 0); c.lineTo(0, -S / 2)
  c.stroke()
  return texture(cv, { color: true })
}

/** Fringe threads for the rug ends. */
export function rugFringe(): THREE.Texture {
  const W = 256, H = 32
  const cv = makeCanvas(W, H)
  const c = context(cv)
  for (let x = 1; x < W; x += 3) {
    c.strokeStyle = x % 2 ? '#d8c8a2' : '#bba77f'
    c.lineWidth = 1.6
    c.beginPath(); c.moveTo(x, 0); c.lineTo(x + Math.sin(x) * 2, H - (x * 7 % 6)); c.stroke()
  }
  return texture(cv, { repeat: true })
}

/** Dim warm interior for brass, glass and varnish reflections (equirectangular). */
export function environment(): THREE.Texture {
  const W = 512, H = 256
  const cv = makeCanvas(W, H)
  const c = context(cv)
  const g = c.createLinearGradient(0, 0, 0, H)
  g.addColorStop(0, '#120a06'); g.addColorStop(0.45, '#805739'); g.addColorStop(0.55, '#583723'); g.addColorStop(1, '#140a05')
  c.fillStyle = g; c.fillRect(0, 0, W, H)
  const spot = (x: number, y: number, r: number, col: string) => {
    const s = c.createRadialGradient(x, y, 0, x, y, r)
    s.addColorStop(0, col); s.addColorStop(1, 'rgba(0,0,0,0)')
    c.fillStyle = s; c.fillRect(x - r, y - r, r * 2, r * 2)
  }
  spot(W * 0.5, H * 0.38, 70, 'rgba(120,150,210,.9)')
  spot(W * 0.18, H * 0.3, 30, 'rgba(255,200,130,1)')
  spot(W * 0.7, H * 0.32, 24, 'rgba(255,190,120,1)')
  spot(W * 0.85, H * 0.36, 14, 'rgba(255,200,140,1)')
  const map = new THREE.CanvasTexture(cv)
  map.mapping = THREE.EquirectangularReflectionMapping
  map.colorSpace = THREE.SRGBColorSpace
  return map
}
