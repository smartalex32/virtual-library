// The snowy collegiate quadrangle beyond the window, painted in layers at true scale so the
// view keeps its parallax: night sky and a great tower far off, the hall range across the
// court, a wing receding on the right, snow-laden trees, lantern posts, hedges and falling
// snow. Everything is unlit so the blue night stays cool against the warm room.
import * as THREE from 'three'
import { makeCanvas, seeded, texture, type Rng } from './textures'

/** Courtyard ground level, below the room floor. */
const ground = -0.5
const trees = [[-4.1, -13, 7.4], [4.7, -24, 10], [-17, -26, 12]] as const
const posts = [[-7, -22], [1.1, -15]] as const

type Painter = {
  c: CanvasRenderingContext2D
  /** Metres to canvas pixels. */
  X: (m: number) => number
  Y: (m: number) => number
  S: (m: number) => number
}

function painter(width: number, height: number, x0: number, metresWide: number): Painter & { canvas: HTMLCanvasElement } {
  const canvas = makeCanvas(width, height)
  const c = canvas.getContext('2d')!
  const ppm = width / metresWide
  return { canvas, c, X: m => (m - x0) * ppm, Y: m => height - m * ppm, S: m => m * ppm }
}

const px = (p: Painter, m: number, min = 1) => Math.max(min, p.S(m))

/** Layer broad patches of weathering and fine grain without painting into transparent sky. */
function weather(c: CanvasRenderingContext2D, stretch = 1) {
  const rng = seeded(431)
  const tile = makeCanvas(128, 128)
  const tc = tile.getContext('2d')!
  const grain = tc.createImageData(128, 128)
  for (let i = 0; i < grain.data.length; i += 4) {
    const v = Math.floor(rng() * 190)
    grain.data.set([v, v + 12, v + 32, 255], i)
  }
  tc.putImageData(grain, 0, 0)
  c.save()
  c.globalCompositeOperation = 'source-atop'
  c.fillStyle = c.createPattern(tile, 'repeat')!
  for (const scale of [12, 4, 1]) {
    c.save()
    c.globalAlpha = scale === 1 ? 0.14 : 0.1
    c.scale(scale * stretch, scale)
    c.fillRect(0, 0, c.canvas.width / (scale * stretch), c.canvas.height / scale)
    c.restore()
  }
  c.restore()
}

// ── Painting helpers ────────────────────────────────────────────────────────

/** Limestone at night: cool on top from the sky, faintly warm low down from lit windows. */
function stoneFill(p: Painter, top: number, bottom: number, shade = 0) {
  const { c, Y } = p
  const g = c.createLinearGradient(0, Y(top), 0, Y(bottom))
  const k = 1 - shade
  const mix = (r: number, gg: number, b: number) => `rgb(${r * k | 0},${gg * k | 0},${b * k | 0})`
  g.addColorStop(0, mix(76, 86, 120)); g.addColorStop(0.55, mix(57, 64, 92)); g.addColorStop(1, mix(46, 50, 70))
  return g
}

/** Snow resting on a ledge, with a soft blue shadow beneath and a lumpy top. */
function ledge(p: Painter, rng: Rng, x0: number, x1: number, y: number, depth = 0.12) {
  const { c, X, Y, S } = p
  c.fillStyle = 'rgba(20,26,48,.35)'
  c.fillRect(X(x0), Y(y), S(x1 - x0), px(p, depth * 0.8))
  c.beginPath()
  c.moveTo(X(x0 - 0.03), Y(y))
  const step = Math.max(0.15, (x1 - x0) / 24)
  for (let x = x0; x <= x1 + 1e-6; x += step) c.lineTo(X(x), Y(y + depth * (0.7 + rng() * 0.6)))
  c.lineTo(X(x1 + 0.03), Y(y)); c.closePath()
  const g = c.createLinearGradient(0, Y(y + depth * 1.3), 0, Y(y))
  g.addColorStop(0, '#dbe4f5'); g.addColorStop(1, '#8a9abf')
  c.fillStyle = g; c.fill()
}

/** Pointed-arch opening path; `head` is the arch rise as a fraction of the width. */
function archPath(p: Painter, x: number, y: number, w: number, h: number, head = 0.9) {
  const { c, X, Y } = p
  const spring = y + h - w * head
  c.beginPath()
  c.moveTo(X(x - w / 2), Y(y))
  c.lineTo(X(x - w / 2), Y(spring))
  c.bezierCurveTo(X(x - w / 2), Y(spring + w * head * 0.55), X(x - w * 0.18), Y(y + h - w * 0.08), X(x), Y(y + h))
  c.bezierCurveTo(X(x + w * 0.18), Y(y + h - w * 0.08), X(x + w / 2), Y(spring + w * head * 0.55), X(x + w / 2), Y(spring))
  c.lineTo(X(x + w / 2), Y(y))
  c.closePath()
}

/** Warm interior glass with a little variety: lamps, shelving and curtains. */
function litGlass(p: Painter, rng: Rng, x: number, y: number, w: number, h: number) {
  const { c, X, Y, S } = p
  const warm = rng()
  const g = c.createLinearGradient(0, Y(y + h), 0, Y(y))
  g.addColorStop(0, warm < 0.3 ? '#ffe2a4' : '#ffd38a')
  g.addColorStop(0.45, warm < 0.6 ? '#f6aa55' : '#eea04c')
  g.addColorStop(1, warm < 0.5 ? '#b5612a' : '#9c5126')
  c.fillStyle = g; c.fill()
  c.save(); c.clip()
  // A lamp's hot spot and dark shelving or figures inside.
  const lx = X(x + (rng() - 0.5) * w * 0.6), ly = Y(y + h * (0.25 + rng() * 0.3)), lr = S(w * 0.9)
  const spot = c.createRadialGradient(lx, ly, 0, lx, ly, lr)
  spot.addColorStop(0, 'rgba(255,240,200,.55)'); spot.addColorStop(1, 'rgba(255,200,120,0)')
  c.fillStyle = spot; c.fillRect(lx - lr, ly - lr, lr * 2, lr * 2)
  c.fillStyle = 'rgba(70,30,12,.35)'
  for (let i = 0; i < 3; i++) if (rng() < 0.5) c.fillRect(X(x - w / 2 + rng() * w), Y(y + h * 0.5), px(p, w * 0.12), S(h * 0.5))
  if (rng() < 0.4) {
    c.fillStyle = 'rgba(110,32,20,.45)'
    c.fillRect(X(x - w / 2), Y(y + h), S(w * 0.18), S(h))
    c.fillRect(X(x + w / 2 - w * 0.18), Y(y + h), S(w * 0.18), S(h))
  }
  c.restore()
}

/** Mullioned Gothic window with optional transom, cusped heads, sill snow and glow. */
function gothicWindow(p: Painter, rng: Rng, x: number, y: number, w: number, h: number, lights: number, lit: boolean) {
  const { c, X, Y, S } = p
  // Splayed reveal.
  archPath(p, x, y - 0.05, w + 0.3, h + 0.2)
  c.fillStyle = 'rgba(28,32,52,.9)'; c.fill()
  archPath(p, x, y, w, h)
  if (lit) litGlass(p, rng, x, y, w, h)
  else {
    const g = c.createLinearGradient(0, Y(y + h), 0, Y(y))
    g.addColorStop(0, '#2c3a5e'); g.addColorStop(1, '#131a30')
    c.fillStyle = g; c.fill()
  }
  // Tracery: mullions, a transom on tall lights, a small cusped arch over each light.
  const bar = lit ? 'rgba(38,30,34,.92)' : 'rgba(96,108,140,.85)'
  c.strokeStyle = bar
  c.lineWidth = px(p, 0.07, 0.8)
  const lw = w / lights
  const spring = y + h - w * 0.9
  c.beginPath()
  for (let i = 1; i < lights; i++) {
    c.moveTo(X(x - w / 2 + i * lw), Y(y)); c.lineTo(X(x - w / 2 + i * lw), Y(spring + 0.05))
  }
  if (h > w * 2.4) { c.moveTo(X(x - w / 2), Y(y + h * 0.48)); c.lineTo(X(x + w / 2), Y(y + h * 0.48)) }
  c.stroke()
  c.lineWidth = px(p, 0.05, 0.7)
  for (let i = 0; i < lights; i++) {
    const l = x - w / 2 + i * lw
    c.beginPath()
    c.moveTo(X(l), Y(spring)); c.quadraticCurveTo(X(l + lw / 2), Y(spring + lw * 0.9), X(l + lw), Y(spring))
    c.stroke()
  }
  if (lights > 1) {
    c.beginPath(); c.arc(X(x), Y(spring + w * 0.48), S(w * 0.16), 0, Math.PI * 2); c.stroke()
  }
  // Fine leading on lit glass.
  if (lit && S(0.2) > 2) {
    c.save(); archPath(p, x, y, w, h); c.clip()
    c.strokeStyle = 'rgba(80,40,20,.18)'; c.lineWidth = 0.6
    c.beginPath()
    for (let yy = y + 0.25; yy < y + h; yy += 0.25) { c.moveTo(X(x - w / 2), Y(yy)); c.lineTo(X(x + w / 2), Y(yy)) }
    c.stroke(); c.restore()
  }
  // Hood mould, sill with snow.
  archPath(p, x, y - 0.05, w + 0.34, h + 0.26)
  c.strokeStyle = 'rgba(120,132,165,.55)'; c.lineWidth = px(p, 0.05, 0.6); c.stroke()
  ledge(p, rng, x - w / 2 - 0.15, x + w / 2 + 0.15, y - 0.05, 0.11)
  if (lit) {
    c.save(); c.globalCompositeOperation = 'lighter'
    const r = S(w * 1.5), cx = X(x), cy = Y(y + h * 0.45)
    const gl = c.createRadialGradient(cx, cy, 0, cx, cy, r)
    gl.addColorStop(0, 'rgba(255,165,80,.16)'); gl.addColorStop(1, 'rgba(255,140,60,0)')
    c.fillStyle = gl; c.fillRect(cx - r, cy - r, r * 2, r * 2)
    c.restore()
  }
}

/** Steep slate roof between two eaves, mostly snow-covered, with optional dormers. */
function roof(p: Painter, rng: Rng, x0: number, x1: number, eave: number, rise: number, dormers = 0, litChance = 0.5) {
  const { c, X, Y, S } = p
  const inset = rise * 0.35
  c.beginPath()
  c.moveTo(X(x0), Y(eave)); c.lineTo(X(x0 + inset), Y(eave + rise)); c.lineTo(X(x1 - inset), Y(eave + rise)); c.lineTo(X(x1), Y(eave)); c.closePath()
  c.fillStyle = '#28304a'; c.fill()
  c.save(); c.clip()
  // Slate courses showing through thin snow lower down.
  c.strokeStyle = 'rgba(15,18,30,.5)'; c.lineWidth = px(p, 0.03, 0.5)
  for (let y = eave + 0.25; y < eave + rise; y += 0.32) { c.beginPath(); c.moveTo(X(x0), Y(y)); c.lineTo(X(x1), Y(y)); c.stroke() }
  const snow = c.createLinearGradient(0, Y(eave + rise), 0, Y(eave))
  snow.addColorStop(0, 'rgba(206,218,242,.97)'); snow.addColorStop(0.55, 'rgba(160,176,214,.9)'); snow.addColorStop(1, 'rgba(112,130,176,.72)')
  c.fillStyle = snow
  c.fillRect(X(x0), Y(eave + rise), S(x1 - x0), S(rise))
  // Wind-scoured streaks.
  for (let i = 0; i < (x1 - x0) * 3; i++) {
    const x = x0 + rng() * (x1 - x0), y = eave + rng() * rise * 0.7
    c.fillStyle = `rgba(40,48,78,${0.12 + rng() * 0.2})`
    c.fillRect(X(x), Y(y + 0.1), px(p, 0.4 + rng() * 1.2), px(p, 0.04 + rng() * 0.06))
  }
  c.restore()
  // Ridge snow.
  ledge(p, rng, x0 + inset, x1 - inset, eave + rise, 0.16)
  for (let i = 0; i < dormers; i++) {
    const dx = x0 + (x1 - x0) * (i + 0.5) / dormers, dw = 1.3, base = eave + rise * 0.18
    c.beginPath()
    c.moveTo(X(dx - dw / 2), Y(base)); c.lineTo(X(dx - dw / 2), Y(base + 1.2)); c.lineTo(X(dx), Y(base + 2)); c.lineTo(X(dx + dw / 2), Y(base + 1.2)); c.lineTo(X(dx + dw / 2), Y(base)); c.closePath()
    c.fillStyle = stoneFill(p, base + 2, base, 0.1); c.fill()
    gothicWindow(p, rng, dx, base + 0.2, 0.6, 1.1, 1, rng() < litChance)
    c.beginPath(); c.moveTo(X(dx - dw / 2 - 0.12), Y(base + 1.15)); c.lineTo(X(dx), Y(base + 2.08)); c.lineTo(X(dx + dw / 2 + 0.12), Y(base + 1.15))
    c.strokeStyle = '#e6edf9'; c.lineWidth = px(p, 0.14); c.stroke()
  }
}

function chimneys(p: Painter, rng: Rng, x: number, base: number, count: number) {
  const { c, X, Y, S } = p
  const h = 2.2 + rng() * 0.8
  c.fillStyle = stoneFill(p, base + h, base, 0.12)
  c.fillRect(X(x - count * 0.25 - 0.1), Y(base + h * 0.7), S(count * 0.5 + 0.2), S(h * 0.7))
  for (let i = 0; i < count; i++) {
    const cx = x - (count - 1) * 0.25 + i * 0.5
    c.fillStyle = '#3a4363'; c.fillRect(X(cx - 0.17), Y(base + h), S(0.34), S(h * 0.4))
    c.fillStyle = '#20263a'; c.fillRect(X(cx - 0.12), Y(base + h + 0.25), S(0.24), S(0.25))
    ledge(p, rng, cx - 0.2, cx + 0.2, base + h, 0.1)
  }
  ledge(p, rng, x - count * 0.25 - 0.15, x + count * 0.25 + 0.15, base + h * 0.7, 0.12)
}

/** Slender pinnacle with crockets suggested by snow tufts. */
function pinnacle(p: Painter, rng: Rng, x: number, base: number, w: number, h: number) {
  const { c, X, Y } = p
  c.beginPath()
  c.moveTo(X(x - w / 2), Y(base)); c.lineTo(X(x - w / 2), Y(base + h * 0.35)); c.lineTo(X(x), Y(base + h)); c.lineTo(X(x + w / 2), Y(base + h * 0.35)); c.lineTo(X(x + w / 2), Y(base)); c.closePath()
  c.fillStyle = stoneFill(p, base + h, base, 0.05); c.fill()
  c.fillStyle = 'rgba(20,24,42,.35)'; c.fillRect(X(x), Y(base + h * 0.35), p.S(w / 2), p.S(h * 0.35))
  for (let k = 1; k < 4; k++) {
    const t = 0.35 + k * 0.15, y = base + h * t, half = w / 2 * (1 - (t - 0.35) / 0.65)
    c.fillStyle = '#e4ebf8'
    c.fillRect(X(x - half - 0.03), Y(y), px(p, half * 0.8), px(p, 0.06))
    c.fillRect(X(x + half * 0.2), Y(y), px(p, half * 0.8), px(p, 0.06))
  }
  ledge(p, rng, x - w / 2, x + w / 2, base + h * 0.35, 0.08)
}

function battlements(p: Painter, rng: Rng, x0: number, x1: number, y: number, merlon = 0.55) {
  const { c, X, Y, S } = p
  c.fillStyle = stoneFill(p, y + 1, y, 0.02)
  c.fillRect(X(x0), Y(y + 0.45), S(x1 - x0), S(0.45))
  ledge(p, rng, x0, x1, y + 0.45, 0.08)
  for (let x = x0; x < x1 - merlon * 0.5; x += merlon * 2) {
    const w = Math.min(merlon, x1 - x)
    c.fillStyle = stoneFill(p, y + 1.1, y, 0)
    c.fillRect(X(x), Y(y + 1.0), S(w), S(0.55))
    ledge(p, rng, x, x + w, y + 1.0, 0.1)
  }
}

type Range = {
  x0: number; x1: number; eave: number; rise: number
  storeys: { y: number; h: number; w: number; lights: number }[]
  bay: number; lit: number; parapet: 'battlements' | 'plain'
  dormers?: number; chimneys?: number[]; pinnacles?: boolean; shade?: number
}

/** A college range: roof, wall, buttressed bays of mullioned windows and its parapet. */
function collegeRange(p: Painter, rng: Rng, r: Range) {
  const { c, X, Y, S } = p
  const stone = seeded(r.x0 + 114)
  roof(p, rng, r.x0 - 0.2, r.x1 + 0.2, r.eave + 0.6, r.rise, r.dormers ?? 0, r.lit)
  for (const x of r.chimneys ?? []) chimneys(p, rng, x, r.eave + 0.6 + r.rise * 0.55, 2 + (rng() < 0.5 ? 1 : 0))
  c.fillStyle = stoneFill(p, r.eave, 0, r.shade ?? 0)
  c.fillRect(X(r.x0), Y(r.eave + 0.6), S(r.x1 - r.x0), S(r.eave + 0.6))
  // Ashlar coursing and weathering.
  c.save()
  c.beginPath(); c.rect(X(r.x0), Y(r.eave + 0.6), S(r.x1 - r.x0), S(r.eave + 0.6)); c.clip()
  c.lineWidth = px(p, 0.022)
  for (let y = 0.35, row = 0; y < r.eave + 0.6; y += 0.34, row++) {
    c.strokeStyle = 'rgba(16,19,36,.55)'
    c.beginPath(); c.moveTo(X(r.x0), Y(y)); c.lineTo(X(r.x1), Y(y)); c.stroke()
    if (S(0.34) > 5) {
      c.beginPath()
      for (let x = r.x0 + (row % 2) * 0.35; x < r.x1;) {
        const w = 0.7 + rng() * 0.2
        c.fillStyle = stone() < 0.5 ? 'rgba(8,12,27,.19)' : 'rgba(180,164,150,.10)'
        c.fillRect(X(x), Y(y + 0.34), S(w), S(0.34))
        c.moveTo(X(x), Y(y)); c.lineTo(X(x), Y(y + 0.34))
        x += w
      }
      c.strokeStyle = 'rgba(16,19,36,.48)'; c.stroke()
    }
  }
  for (let i = 0; i < (r.x1 - r.x0) * 1.5; i++) {
    const x = r.x0 + rng() * (r.x1 - r.x0), y = rng() * r.eave, rr = S(0.4 + rng() * 1.2)
    const g = c.createRadialGradient(X(x), Y(y), 0, X(x), Y(y), rr)
    g.addColorStop(0, rng() < 0.6 ? 'rgba(20,22,40,.14)' : 'rgba(150,165,200,.1)'); g.addColorStop(1, 'rgba(0,0,0,0)')
    c.fillStyle = g; c.fillRect(X(x) - rr, Y(y) - rr, rr * 2, rr * 2)
  }
  c.restore()
  // Plinth, string courses with snow.
  c.fillStyle = 'rgba(30,34,54,.5)'; c.fillRect(X(r.x0), Y(0.7), S(r.x1 - r.x0), S(0.7))
  ledge(p, rng, r.x0, r.x1, 0.7, 0.08)
  const bays = Math.max(1, Math.round((r.x1 - r.x0) / r.bay))
  const bay = (r.x1 - r.x0) / bays
  for (const s of r.storeys.slice(1)) ledge(p, rng, r.x0, r.x1, s.y - 0.45, 0.08)
  for (let i = 0; i < bays; i++) {
    const cx = r.x0 + bay * (i + 0.5)
    for (const s of r.storeys) gothicWindow(p, rng, cx, s.y, Math.min(s.w, bay * 0.55), s.h, s.lights, rng() < r.lit)
  }
  // Buttresses with snow on each set-off, rising to pinnacles.
  for (let i = 0; i <= bays; i++) {
    const bx = r.x0 + bay * i, w = 0.42
    const shade = c.createLinearGradient(X(bx), 0, X(bx + 0.98), 0)
    shade.addColorStop(0, 'rgba(8,12,32,.85)'); shade.addColorStop(1, 'rgba(8,12,32,0)')
    c.fillStyle = shade
    c.fillRect(X(bx), Y(r.eave), S(0.98), S(r.eave))
    c.fillStyle = stoneFill(p, r.eave, 0, -0.06)
    c.fillRect(X(bx - w / 2), Y(r.eave + 0.3), S(w), S(r.eave + 0.3))
    c.fillStyle = 'rgba(18,22,40,.4)'
    c.fillRect(X(bx + w / 2 - 0.08), Y(r.eave + 0.3), px(p, 0.08), S(r.eave + 0.3))
    for (const y of [r.eave * 0.66, r.eave * 0.33]) {
      c.fillStyle = stoneFill(p, y + 0.5, y, -0.08)
      c.fillRect(X(bx - w / 2 - 0.08), Y(y), S(w + 0.16), S(y))
      ledge(p, rng, bx - w / 2 - 0.1, bx + w / 2 + 0.1, y, 0.12)
    }
    c.fillStyle = 'rgba(12,16,34,.6)'
    c.fillRect(X(bx + 0.08), Y(r.eave), S(0.14), S(r.eave))
    c.fillStyle = 'rgba(160,178,214,.26)'
    c.fillRect(X(bx - 0.2), Y(r.eave), S(0.06), S(r.eave))
    if (r.pinnacles) pinnacle(p, rng, bx, r.eave + 0.6, 0.38, 2.2)
  }
  if (r.parapet === 'battlements') battlements(p, rng, r.x0, r.x1, r.eave)
  else {
    c.fillStyle = stoneFill(p, r.eave + 0.6, r.eave, 0)
    c.fillRect(X(r.x0), Y(r.eave + 0.6), S(r.x1 - r.x0), S(0.6))
    ledge(p, rng, r.x0 - 0.1, r.x1 + 0.1, r.eave + 0.6, 0.14)
  }
}

/** A lantern on a post with a soft pool of light. */
function lanternGlow(p: Painter, x: number, y: number, r: number, k = 1) {
  const { c, X, Y, S } = p
  c.save(); c.globalCompositeOperation = 'lighter'
  const g = c.createRadialGradient(X(x), Y(y), 0, X(x), Y(y), S(r))
  g.addColorStop(0, `rgba(255,214,150,${0.95 * k})`); g.addColorStop(0.12, `rgba(255,175,90,${0.4 * k})`); g.addColorStop(1, 'rgba(255,140,60,0)')
  c.fillStyle = g; c.fillRect(X(x) - S(r), Y(y) - S(r), S(r * 2), S(r * 2))
  c.restore()
}

/** Low hedges along the foot of a range, snow on top. */
function hedgeRow(p: Painter, rng: Rng, x0: number, x1: number, h: number) {
  const { c, X, Y, S } = p
  for (let x = x0; x < x1; x += 0.3 + rng() * 0.3) {
    const r = h * (0.6 + rng() * 0.4)
    c.beginPath(); c.ellipse(X(x), Y(r * 0.55), S(r * 0.9), S(r * 0.6), 0, 0, Math.PI * 2)
    c.fillStyle = '#15201f'; c.fill()
    c.beginPath(); c.ellipse(X(x), Y(r * 0.8), S(r * 0.85), S(r * 0.35), 0, Math.PI, Math.PI * 2)
    c.fillStyle = rng() < 0.5 ? '#b6c3e0' : '#a2b1d4'; c.fill()
  }
}

// ── Layers ──────────────────────────────────────────────────────────────────

/** Night sky, a great Perpendicular tower and distant hazy roofs. 180 m × 80 m at z −70. */
function skyLayer(rng: Rng, q: number) {
  const W = Math.round(2048 * q), H = Math.round(1024 * q)
  const p = painter(W, H, -90, 180)
  const { c, X, Y, S } = p
  const sky = c.createLinearGradient(0, 0, 0, H)
  sky.addColorStop(0, '#17294d'); sky.addColorStop(0.55, '#34538a'); sky.addColorStop(0.85, '#648ac8'); sky.addColorStop(1, '#99b8e3')
  c.fillStyle = sky; c.fillRect(0, 0, W, H)
  // Low snow clouds.
  for (let i = 0; i < 70; i++) {
    const x = rng() * W, y = H * (0.1 + rng() * 0.5), rx = S(6 + rng() * 16), ry = rx * (0.18 + rng() * 0.12)
    const g = c.createRadialGradient(x, y, 0, x, y, rx)
    g.addColorStop(0, `rgba(140,165,215,${0.05 + rng() * 0.08})`); g.addColorStop(1, 'rgba(140,165,215,0)')
    c.save(); c.translate(x, y); c.scale(1, ry / rx); c.translate(-x, -y)
    c.fillStyle = g; c.fillRect(x - rx, y - rx, rx * 2, rx * 2)
    c.restore()
  }
  // Keep the far skyline low enough to see it under the window arch.
  c.save()
  c.translate(0, H)
  c.scale(1, 0.48)
  c.translate(0, -H)
  // Distant roofs and spires in haze.
  for (let x = -90; x < 90; x += 4 + rng() * 6) {
    const w = 5 + rng() * 8, h = 10 + rng() * 7
    c.fillStyle = '#536995'
    c.fillRect(X(x), Y(h), S(w), S(h))
    c.beginPath(); c.moveTo(X(x - 0.3), Y(h)); c.lineTo(X(x + w / 2), Y(h + 2.5 + rng() * 2)); c.lineTo(X(x + w + 0.3), Y(h)); c.closePath()
    c.fillStyle = '#9fb2d8'; c.fill()
    if (rng() < 0.25) {
      c.beginPath(); c.moveTo(X(x + w / 2 - 0.6), Y(h + 2)); c.lineTo(X(x + w / 2), Y(h + 10 + rng() * 6)); c.lineTo(X(x + w / 2 + 0.6), Y(h + 2)); c.closePath()
      c.fillStyle = '#41557f'; c.fill()
    }
    for (let k = 0; k < 4; k++) if (rng() < 0.3) {
      c.fillStyle = 'rgba(230,160,90,.7)'
      c.fillRect(X(x + 0.5 + rng() * (w - 1)), Y(3 + rng() * (h - 4)), px(p, 0.5), px(p, 0.9))
    }
  }
  // The great tower behind the hall.
  const tx = -2, tw = 6, top = 36
  c.fillStyle = stoneFill(p, top, 10, 0.08)
  c.fillRect(X(tx - tw / 2), Y(top), S(tw), S(top))
  for (let y = 12; y < top; y += 0.45) { c.fillStyle = 'rgba(20,24,44,.15)'; c.fillRect(X(tx - tw / 2), Y(y), S(tw), 1) }
  // Clasping buttresses and pinnacles.
  for (const s of [-1, 1]) {
    const bx = tx + s * (tw / 2 - 0.4)
    c.fillStyle = stoneFill(p, top, 10, -0.05)
    c.fillRect(X(bx - 0.6), Y(top + 0.2), S(1.2), S(top))
    for (const y of [16, 23, 30]) ledge(p, rng, bx - 0.7, bx + 0.7, y, 0.15)
    pinnacle(p, rng, bx, top + 1.2, 1.1, 6.5)
  }
  for (const dx of [-1.4, 1.4]) pinnacle(p, rng, tx + dx, top + 1.2, 0.6, 3.2)
  battlements(p, rng, tx - tw / 2, tx + tw / 2, top, 0.7)
  // Belfry lights and the lit stage below.
  for (const dx of [-1.6, 1.6]) {
    gothicWindow(p, rng, tx + dx, 27, 1.5, 5.5, 2, false)
    gothicWindow(p, rng, tx + dx, 19, 1.3, 3.6, 2, true)
  }
  c.restore()
  // Haze toward the horizon.
  const haze = c.createLinearGradient(0, Y(20), 0, Y(0))
  haze.addColorStop(0, 'rgba(100,125,180,0)'); haze.addColorStop(1, 'rgba(120,145,195,.6)')
  c.fillStyle = haze; c.fillRect(0, Y(20), W, Y(0) - Y(20))
  return p.canvas
}

/** The hall range across the court with its gatehouse. 84 m × 30 m at z −34, transparent sky. */
function hallLayer(rng: Rng, q: number) {
  const W = Math.round(3072 * q), H = Math.round(1100 * q)
  const p = painter(W, H, -46, 84)
  const { c, X, Y, S } = p
  const two = (lights: number, w = 1.15) => [
    { y: 1.3, h: 3.0, w, lights },
    { y: 5.3, h: 2.7, w, lights },
  ]
  collegeRange(p, rng, { x0: -46, x1: -16, eave: 8.6, rise: 5.2, storeys: two(2), bay: 3.3, lit: 0.6, parapet: 'plain', dormers: 6, chimneys: [-38, -27, -19] })
  collegeRange(p, rng, { x0: 7, x1: 38, eave: 8.6, rise: 5.2, storeys: two(2), bay: 3.3, lit: 0.55, parapet: 'plain', dormers: 6, chimneys: [11, 22, 33] })
  // The hall: tall three-light windows between pinnacled buttresses.
  collegeRange(p, rng, { x0: -16, x1: 7, eave: 11, rise: 6.5, storeys: [{ y: 2.4, h: 7.2, w: 1.9, lights: 3 }], bay: 3.8, lit: 0.85, parapet: 'battlements', pinnacles: true })
  // Flèche on the hall roof.
  const fx = 2.5
  c.fillStyle = '#2c3552'; c.fillRect(X(fx - 0.6), Y(21), S(1.2), S(3.5))
  gothicWindow(p, rng, fx, 18.4, 0.6, 1.8, 1, true)
  c.beginPath(); c.moveTo(X(fx - 0.75), Y(21)); c.lineTo(X(fx), Y(27)); c.lineTo(X(fx + 0.75), Y(21)); c.closePath()
  c.fillStyle = '#323d5e'; c.fill()
  ledge(p, rng, fx - 0.8, fx + 0.8, 21, 0.14)
  // Gatehouse, projecting with turrets and an oriel over the lit doorway.
  const gx = -4.5, gw = 6.4, gtop = 15
  for (const s of [-1, 1]) {
    const tx = gx + s * (gw / 2 + 0.2)
    c.fillStyle = stoneFill(p, gtop + 2, 0, -0.04)
    c.fillRect(X(tx - 0.8), Y(gtop + 1.6), S(1.6), S(gtop + 1.6))
    for (const y of [4.5, 9, 13]) {
      gothicWindow(p, rng, tx, y, 0.32, 1.1, 1, rng() < 0.5)
    }
    battlements(p, rng, tx - 0.85, tx + 0.85, gtop + 1.6, 0.32)
    pinnacle(p, rng, tx, gtop + 2.6, 0.7, 3.4)
  }
  c.fillStyle = stoneFill(p, gtop, 0, -0.02)
  c.fillRect(X(gx - gw / 2), Y(gtop), S(gw), S(gtop))
  c.save(); c.beginPath(); c.rect(X(gx - gw / 2), Y(gtop), S(gw), S(gtop)); c.clip()
  for (let y = 0.35; y < gtop; y += 0.34) { c.strokeStyle = 'rgba(25,28,48,.22)'; c.lineWidth = 0.6; c.beginPath(); c.moveTo(X(gx - gw / 2), Y(y)); c.lineTo(X(gx + gw / 2), Y(y)); c.stroke() }
  c.restore()
  battlements(p, rng, gx - gw / 2, gx + gw / 2, gtop, 0.45)
  // Oriel and heraldic panel.
  c.fillStyle = stoneFill(p, 11.5, 6, -0.1)
  c.fillRect(X(gx - 1.6), Y(11.6), S(3.2), S(5.4))
  ledge(p, rng, gx - 1.7, gx + 1.7, 11.6, 0.14)
  gothicWindow(p, rng, gx, 7.0, 2.6, 4.1, 4, true)
  c.beginPath(); c.moveTo(X(gx - 1.6), Y(6.2)); c.lineTo(X(gx), Y(5.2)); c.lineTo(X(gx + 1.6), Y(6.2)); c.closePath()
  c.fillStyle = '#3c4568'; c.fill()
  gothicWindow(p, rng, gx - 2.3, 9.5, 0.6, 2.2, 1, true)
  gothicWindow(p, rng, gx + 2.3, 9.5, 0.6, 2.2, 1, true)
  // Doorway: deep moulded arch, warm hall beyond.
  archPath(p, gx, 0, 3.0, 4.6)
  c.fillStyle = '#20263d'; c.fill()
  archPath(p, gx, 0, 2.3, 4.0)
  const door = c.createLinearGradient(0, Y(4), 0, Y(0))
  door.addColorStop(0, '#ffcf86'); door.addColorStop(0.6, '#e48c3e'); door.addColorStop(1, '#a3501f')
  c.fillStyle = door; c.fill()
  c.save(); c.clip()
  c.fillStyle = 'rgba(70,30,12,.4)'
  c.fillRect(X(gx - 0.08), Y(4), S(0.16), S(4))
  c.restore()
  for (const s of [-1, 1]) {
    const lx = gx + s * 1.75
    c.fillStyle = '#1a1c26'; c.fillRect(X(lx - 0.13), Y(3.3), S(0.26), S(0.5))
    c.fillStyle = '#ffd68e'; c.fillRect(X(lx - 0.09), Y(3.25), S(0.18), S(0.38))
    lanternGlow(p, lx, 3.05, 2.4)
  }
  lanternGlow(p, gx, 1.6, 4, 0.45)
  // Hedges and banked snow along the foot of the walls.
  hedgeRow(p, rng, -46, gx - 2.2, 1.1)
  hedgeRow(p, rng, gx + 2.2, 38, 1.1)
  c.beginPath(); c.moveTo(0, Y(-0.2))
  for (let x = -46; x <= 38; x += 0.4) c.lineTo(X(x), Y(0.22 + Math.sin(x * 1.3) * 0.06 + rng() * 0.05))
  c.lineTo(W, Y(-0.2)); c.closePath()
  c.fillStyle = '#a3b2d4'; c.fill()
  weather(c)
  c.globalCompositeOperation = 'source-atop'
  c.fillStyle = 'rgba(111,143,196,.18)'
  c.fillRect(0, 0, W, H)
  return p.canvas
}

/** The east range receding toward the viewer, seen raking. 24 m × 18 m. */
function wingLayer(rng: Rng, q: number) {
  const W = Math.round(1536 * q), H = Math.round(1152 * q)
  const p = painter(W, H, 0, 24)
  collegeRange(p, rng, { x0: 0, x1: 24, eave: 8.2, rise: 4.6, storeys: [{ y: 1.3, h: 2.8, w: 1.1, lights: 2 }, { y: 5.1, h: 2.5, w: 1.1, lights: 2 }], bay: 3, lit: 0.6, parapet: 'battlements', chimneys: [5, 16], shade: 0.18 })
  hedgeRow(p, rng, 0, 24, 1)
  weather(p.c)
  return p.canvas
}

/** A broad, snow-laden winter tree with fine twigs, drawn once and reused. Square, trunk at the bottom centre. */
function treeTexture(rng: Rng, q: number) {
  const S = Math.round(2048 * q)
  const p = painter(S, S, -8, 16)
  const { c, X, Y } = p
  c.lineCap = 'round'
  const segs: { x0: number; y0: number; x1: number; y1: number; mx: number; my: number; w: number }[] = []
  const branch = (x0: number, y0: number, angle: number, len: number, width: number, depth: number) => {
    const x1 = x0 + Math.cos(angle) * len, y1 = y0 + Math.sin(angle) * len
    const bend = (rng() - 0.5) * len * 0.35
    const mx = (x0 + x1) / 2 + Math.cos(angle + Math.PI / 2) * bend
    const my = (y0 + y1) / 2 + Math.sin(angle + Math.PI / 2) * bend
    segs.push({ x0, y0, x1, y1, mx, my, w: width })
    if (depth <= 0 || len < 0.08) return
    const kids = depth > 6 ? 2 : 2 + (rng() < 0.55 ? 1 : 0)
    for (let k = 0; k < kids; k++) {
      const spread = (k - (kids - 1) / 2) * (0.45 + rng() * 0.45)
      // Limbs reach outward and droop slightly; twigs turn upward.
      const lift = depth > 5 ? 0 : (Math.PI / 2 - angle) * 0.15
      branch(x1, y1, angle + spread + lift + (rng() - 0.5) * 0.35, len * (0.66 + rng() * 0.14), width * 0.64, depth - 1)
    }
  }
  // Trunk forks low into several great limbs.
  for (const [a, l] of [[1.2, 3.6], [1.62, 4.2], [2.0, 3.4], [1.45, 3.2]] as const) branch(0, 2.4, a + (rng() - 0.5) * 0.1, l, 0.28, 9)
  // A quadratic stays inside the hull of its endpoints and control point. Fit that hull
  // to the card before painting, leaving transparent padding for snow and mip filtering.
  let halfWidth = 0, height = 0
  for (const s of segs) {
    halfWidth = Math.max(halfWidth, Math.abs(s.mx) + s.w, Math.abs(s.x1) + s.w)
    height = Math.max(height, s.my + s.w, s.y1 + s.w)
  }
  c.translate(X(0), Y(0))
  c.scale(7.5 / halfWidth, 15.2 / height)
  c.translate(-X(0), -Y(0))
  const trunk = new Path2D()
  trunk.moveTo(X(-0.45), Y(0)); trunk.quadraticCurveTo(X(-0.25), Y(1.4), X(-0.22), Y(2.6))
  trunk.lineTo(X(0.22), Y(2.6)); trunk.quadraticCurveTo(X(0.28), Y(1.3), X(0.5), Y(0)); trunk.closePath()
  c.fillStyle = '#1b1e2a'; c.fill(trunk)
  // Bark first, then snow along the upper side of each limb.
  for (const s of segs) {
    c.beginPath(); c.moveTo(X(s.x0), Y(s.y0)); c.quadraticCurveTo(X(s.mx), Y(s.my), X(s.x1), Y(s.y1))
    c.strokeStyle = s.w > 0.03 ? '#1c1f2c' : 'rgba(34,38,54,.85)'
    c.lineWidth = Math.max(0.7, p.S(s.w)); c.stroke()
  }
  for (const s of segs) {
    const dx = s.x1 - s.x0, dy = s.y1 - s.y0
    const flat = Math.abs(dx) / Math.hypot(dx, dy)
    if (flat < 0.25 || s.w < 0.012) continue
    const lift = s.w * 0.45
    c.beginPath(); c.moveTo(X(s.x0), Y(s.y0 + lift)); c.quadraticCurveTo(X(s.mx), Y(s.my + lift), X(s.x1), Y(s.y1 + lift))
    c.strokeStyle = `rgba(228,236,250,${0.5 + flat * 0.45})`
    c.lineWidth = Math.max(0.6, p.S(s.w) * (0.45 + flat * 0.4)); c.stroke()
  }
  // Snow clumps in the forks.
  for (const s of segs) if (s.w > 0.02 && rng() < 0.3) {
    c.beginPath(); c.ellipse(X(s.x1), Y(s.y1 + s.w * 0.5), p.S(s.w * 0.7), p.S(s.w * 0.42), 0, 0, Math.PI * 2)
    c.fillStyle = 'rgba(225,233,248,.85)'; c.fill()
  }
  c.beginPath(); c.ellipse(X(0), Y(0.05), p.S(1.4), p.S(0.25), 0, 0, Math.PI * 2)
  c.fillStyle = '#d3ddf0'; c.fill()
  return p.canvas
}

type Bush = [x: number, z: number, radius: number]

function groundTexture(rng: Rng, q: number, bushes: Bush[]) {
  // 64 m × 40 m, x −34…30, z −40…0.
  const W = Math.round(1024 * q), H = Math.round(640 * q)
  const cv = makeCanvas(W, H)
  const c = cv.getContext('2d')!
  const X = (x: number) => (x + 34) / 64 * W, Z = (z: number) => (z + 40) / 40 * H
  const g = c.createLinearGradient(0, 0, 0, H)
  g.addColorStop(0, '#62769f'); g.addColorStop(1, '#b5caee')
  c.fillStyle = g; c.fillRect(0, 0, W, H)
  for (let i = 0; i < 900; i++) {
    c.fillStyle = `rgba(${rng() < 0.5 ? '235,242,255' : '90,108,150'},${0.04 + rng() * 0.08})`
    c.beginPath(); c.ellipse(rng() * W, rng() * H, 2 + rng() * 14 * q, 1 + rng() * 3 * q, 0, 0, Math.PI * 2); c.fill()
  }
  // Trodden path from the gatehouse toward the window, with footprints of shadow.
  c.beginPath()
  c.moveTo(X(-6.2), Z(-34)); c.bezierCurveTo(X(-5), Z(-24), X(-1), Z(-16), X(-0.4), Z(-6))
  c.lineTo(X(2.2), Z(-6)); c.bezierCurveTo(X(1.6), Z(-16), X(-2.5), Z(-24), X(-2.8), Z(-34)); c.closePath()
  c.fillStyle = 'rgba(70,86,128,.35)'; c.fill()
  // Warm pools under the lanterns and the doorway.
  for (const [x, z, r, a] of [[-4.5, -33.6, 5, 0.5], [-7, -22, 3.2, 0.55], [2.5, -15, 3.2, 0.55]] as const) {
    const pg = c.createRadialGradient(X(x), Z(z), 0, X(x), Z(z), r / 64 * W)
    pg.addColorStop(0, `rgba(255,190,120,${a})`); pg.addColorStop(1, 'rgba(255,170,100,0)')
    c.fillStyle = pg; c.fillRect(X(x) - r / 64 * W, Z(z) - r / 64 * W, r / 32 * W, r / 32 * W)
  }
  // Soft blue occlusion under individual plants, with longer shadows cast into the court.
  function shadow(x: number, z: number, rx: number, rz: number, opacity: number) {
    c.save()
    c.translate(X(x), Z(z))
    c.scale(rx * W / 64, rz * H / 40)
    const shade = c.createRadialGradient(0, 0, 0, 0, 0, 1)
    shade.addColorStop(0, `rgba(21,37,80,${opacity})`)
    shade.addColorStop(1, 'rgba(21,37,80,0)')
    c.fillStyle = shade
    c.fillRect(-1, -1, 2, 2)
    c.restore()
  }
  for (const [x, z, r] of bushes) shadow(x, z, r * 2.2, r * 1.65, 0.78)
  for (const [x, z] of trees) {
    shadow(x, z, 1.5, 1, 0.8)
    shadow(x - 1.2, z, 5, 2.8, 0.38)
  }
  for (const [x, z] of posts) shadow(x, z, 0.5, 0.4, 0.9)
  for (const x of [-18, 12]) shadow(x, -27, 5, 20, 0.8)
  weather(c, 1.8)
  return cv
}

// ── Assembly ────────────────────────────────────────────────────────────────

/** Builds the exterior. Nothing here is pickable. */
export function buildOutside(parent: THREE.Object3D, rng: Rng, q: number) {
  const group = new THREE.Group()
  group.name = 'courtyard'
  const unlit = (canvas: HTMLCanvasElement, transparent: boolean) => new THREE.MeshBasicMaterial({
    map: texture(canvas, { repeat: false }), transparent, alphaTest: transparent ? 0.02 : 0,
    depthWrite: !transparent, toneMapped: false, fog: false,
  })
  const plane = (w: number, h: number, material: THREE.Material, x: number, bottom: number, z: number, ry = 0, order = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material)
    m.position.set(x, bottom + h / 2, z)
    m.rotation.y = ry
    m.renderOrder = order
    m.matrixAutoUpdate = false
    m.updateMatrix()
    group.add(m)
    return m
  }
  plane(166, 83, unlit(skyLayer(rng, q), false), 6, ground - 2, -70)
  plane(49, 16, unlit(hallLayer(rng, q), true), -3, ground, -40, 0, 1)
  // Receding east wing, its far end meeting the hall.
  const wing = unlit(wingLayer(rng, q), true)
  plane(24, 14, wing, 12, ground, -28, -Math.PI / 2, 2)
  plane(24, 14, wing, -18, ground, -28, Math.PI / 2, 2)

  const bushes = shrubLayout(seeded(155))
  const ground3 = new THREE.Mesh(new THREE.PlaneGeometry(64, 40), new THREE.MeshBasicMaterial({
    map: texture(groundTexture(rng, q, bushes), { repeat: false }), toneMapped: false, fog: false,
  }))
  ground3.rotation.x = -Math.PI / 2
  ground3.position.set(-2, ground, -20)
  group.add(ground3)

  // Snow-laden trees at different depths, one drawn texture mirrored and scaled.
  const treeMat = unlit(treeTexture(rng, q), true)
  treeMat.side = THREE.DoubleSide
  for (const [x, z, size] of trees) {
    const tree = plane(size, size, treeMat, x, ground, z, 0, z > -20 ? 4 : 3)
    if (x > 0) tree.scale.x = -1
  }
  for (const m of group.children) m.updateMatrix()

  // Lantern posts along the path.
  const post = new THREE.CylinderGeometry(0.05, 0.07, 2.8, 6)
  const postMat = new THREE.MeshBasicMaterial({ color: '#141722', toneMapped: false, fog: false })
  const lanternMat = new THREE.MeshBasicMaterial({ color: '#ffd898', toneMapped: false, fog: false })
  const glowMat = new THREE.SpriteMaterial({ map: lanternSprite(), color: '#ffc982', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false, fog: false })
  for (const [x, z] of posts) {
    const pm = new THREE.Mesh(post, postMat); pm.position.set(x, ground + 1.4, z); group.add(pm)
    const lm = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.32, 0.22), lanternMat); lm.position.set(x, ground + 2.95, z); group.add(lm)
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.16, 4), new THREE.MeshBasicMaterial({ color: '#e2eaf8', toneMapped: false })); cap.position.set(x, ground + 3.19, z); cap.rotation.y = Math.PI / 4; group.add(cap)
    const s = new THREE.Sprite(glowMat); s.position.set(x, ground + 2.95, z); s.scale.setScalar(2.4); group.add(s)
  }

  // Snow-covered shrubs just outside the glass for close parallax.
  group.add(shrubs(bushes, rng))

  // Falling snow between the glass and the court, animated on the GPU.
  const count = Math.round(1400 * Math.max(q, 0.5))
  const seeds = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    seeds[i * 3] = -9 + rng() * 16
    seeds[i * 3 + 1] = rng() * 12
    seeds[i * 3 + 2] = -5.4 - rng() * 16
  }
  const flakesGeo = new THREE.BufferGeometry()
  flakesGeo.setAttribute('position', new THREE.BufferAttribute(seeds, 3))
  const uniforms = { uTime: { value: 0 } }
  const flakes = new THREE.Points(flakesGeo, new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */`
      uniform float uTime;
      varying float vFade;
      void main() {
        vec3 p = position;
        float speed = 0.35 + fract(p.x * 7.13) * 0.35;
        p.y = mod(p.y - uTime * speed, 12.0) - 0.5;
        p.x += sin(uTime * 0.6 + p.z * 1.7 + p.y) * 0.3;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(30.0 / -mv.z, 1.0, 4.5);
        vFade = smoothstep(-0.5, 0.4, p.y) * (1.0 - smoothstep(8.0, 30.0, -mv.z * 0.8));
      }`,
    fragmentShader: /* glsl */`
      varying float vFade;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = (1.0 - smoothstep(0.05, 0.5, d)) * 0.8 * vFade;
        gl_FragColor = vec4(0.9, 0.94, 1.0, a);
      }`,
  }))
  flakes.frustumCulled = false
  flakes.renderOrder = 5
  flakes.onBeforeRender = () => { uniforms.uTime.value = performance.now() / 1000 }

  group.add(flakes)
  parent.add(group)
  return group
}

function lanternSprite() {
  const S = 64
  const cv = makeCanvas(S, S)
  const c = cv.getContext('2d')!
  const g = c.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2)
  g.addColorStop(0, 'rgba(255,230,180,.9)'); g.addColorStop(0.2, 'rgba(255,180,100,.3)'); g.addColorStop(1, 'rgba(255,150,60,0)')
  c.fillStyle = g; c.fillRect(0, 0, S, S)
  return texture(cv, { repeat: false })
}

function shrubLayout(rng: Rng) {
  const spots: Bush[] = []
  const cluster = (x: number, z: number, r: number) => {
    for (let k = 0; k < 3; k++) spots.push([x + (rng() - 0.5) * r * 1.6, z + (rng() - 0.5) * r, r * (0.55 + rng() * 0.35)])
  }
  for (let i = 0; i < 7; i++) cluster(-4.2 + i * 0.75 + rng() * 0.3, -6.2 - rng() * 0.8, 0.45 + rng() * 0.2)
  for (let i = 0; i < 6; i++) cluster(-6 + i * 1.9 + rng() * 0.5, -11 - rng() * 2, 0.6 + rng() * 0.3)
  return spots
}

/** One spray of winter foliage, with a rough cap of snow on its upper leaves. */
function sprig() {
  const cv = makeCanvas(128, 128)
  const c = cv.getContext('2d')!
  const rng = seeded(34)
  for (let i = 0; i < 32; i++) {
    const a = rng() * Math.PI * 2, d = rng() * 36
    c.beginPath()
    c.ellipse(64 + Math.cos(a) * d, 74 + Math.sin(a) * d, 17, 7, a, 0, Math.PI * 2)
    c.fillStyle = ['#13202b', '#1e3236', '#31484b', '#111d26'][i % 4]!
    c.fill()
  }
  const snow = c.createLinearGradient(0, 14, 0, 68)
  snow.addColorStop(0, '#f0f6ff')
  snow.addColorStop(0.5, '#becfec')
  snow.addColorStop(1, '#647fa7')
  c.fillStyle = snow
  for (let i = 0; i < 16; i++) {
    const dx = rng() * 64 - 32
    c.beginPath()
    c.ellipse(64 + dx, 28 + dx * dx * 0.019 + rng() * 12, 10 + rng() * 8, 8 + rng() * 10, 0, 0, Math.PI * 2)
    c.fill()
  }
  return texture(cv, { repeat: false })
}

/** Layer leafy sprays across each mound in depth, batched in a single opaque draw. */
function shrubs(spots: Bush[], rng: Rng) {
  const perBush = 84
  const mat = new THREE.MeshBasicMaterial({ map: sprig(), alphaTest: 0.45, toneMapped: false, fog: false })
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(), mat, perBush * spots.length)
  mesh.name = 'shrubs'
  const spray = new THREE.Object3D()
  const color = new THREE.Color()
  let index = 0
  for (const [x, z, r] of spots) {
    for (let i = 0; i < perBush; i++) {
      const a = i * 2.4, up = i / perBush, d = Math.sqrt(1 - up * up) * r * (0.78 + rng() * 0.24)
      spray.position.set(x + Math.cos(a) * d * 1.15, ground + up * r * 1.1, z + Math.sin(a) * d)
      spray.rotation.set(-0.25, (rng() - 0.5) * 0.9, (rng() - 0.5) * 0.8)
      spray.scale.setScalar(r * (0.45 + rng() * 0.36))
      spray.updateMatrix()
      mesh.setMatrixAt(index, spray.matrix)
      mesh.setColorAt(index++, color.setScalar((0.22 + up * 0.78) * (0.65 + rng() * 0.35)))
    }
  }
  return mesh
}
