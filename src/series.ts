// A series is an ordered shelf group with coordinated bindings. Everything here is
// appearance: nothing changes a placed dimension or moves a neighbour.
import {
  normalizeBindingCustomization, volumeBindingKeyFromBookId,
  type BindingCustomization, type BindingMaterial, type BindingPaletteId, type BindingWear, type CoverStyle,
  type FormatMarker, type NumberingStyle, type PanoramaPresetId, type ResolvedBinding, type SpineType,
} from './binding'
import type { GuestLibrary } from './catalog'
import { intendedVolumes } from './display'
import { groupOrder, isShelved, occupiedWidth, PlacementConflict, type Placement } from './nook'
import { ReadingError } from './reading'

export type SeriesAppearancePlan = {
  setName?: string
  palette?: BindingPaletteId | 'auto'
  coverStyle?: CoverStyle
  spineType?: SpineType
  material?: BindingMaterial
  formatMarker?: FormatMarker
  wear?: BindingWear
  numbering: NumberingStyle
  startNumber?: number
  panorama: PanoramaPresetId
  panoramaImage?: Blob
}

export type PanoramaAlignment = {
  aligned: boolean
  heightsMatch: boolean
  sameShelf: boolean
  inOrder: boolean
  contiguous: boolean
  allUpright: boolean
  issues: string[]
  shelf?: number
}

/** Each copy's share of the panorama, in proportion to its placed thickness. */
export function computePanoramaSlices(copies: Placement[]): { sliceStart: number; sliceEnd: number }[] {
  const total = copies.reduce((sum, copy) => sum + copy.dimensions.thickness, 0)
  let run = 0
  return copies.map(copy => {
    const start = run
    run += copy.dimensions.thickness
    return { sliceStart: start / total, sliceEnd: run / total }
  })
}

function shelvedMembers(library: GuestLibrary, bookIds: string[]) {
  return [...new Set(bookIds)]
    .map(id => library.placements.find(p => p.bookId === id))
    .filter((p): p is Placement => !!p && isShelved(p))
}

/** One binding per selected volume, numbered and sliced in shelf order. */
export function buildSeriesBindings(
  library: GuestLibrary,
  bookIds: string[],
  plan: SeriesAppearancePlan,
  setId: string,
) {
  const copies = shelvedMembers(library, bookIds).sort(groupOrder)
  if (copies.length < 2) throw new PlacementConflict('Choose at least two shelved books for a series.')
  if (copies.length !== new Set(bookIds).size) {
    throw new PlacementConflict('Every book in a series must stand on a shelf. Reload your library.')
  }
  if (plan.panorama === 'custom' && !plan.panoramaImage) {
    throw new ReadingError('Choose an image for the custom panorama.')
  }
  const volumes = new Map(intendedVolumes(library.books).map(v => [v.book.id, v.book]))
  const slices = computePanoramaSlices(copies)
  return copies.map((copy, index) => {
    const book = volumes.get(copy.bookId)
    if (!book) throw new ReadingError('This copy is unavailable. Reload your library.')
    const current = book.bindings?.[volumeBindingKeyFromBookId(book.id)]?.binding
    const { palette, coverStyle, spineType, material, formatMarker, wear, panorama } = plan
    const draft: BindingCustomization = {
      ...current,
      ...(palette ? { palette: palette === 'auto' ? undefined : palette } : {}),
      ...(coverStyle ? { coverStyle } : {}),
      ...(spineType ? { spineType } : {}),
      ...(material ? { material } : {}),
      ...(formatMarker ? { formatMarker } : {}),
      ...(wear ? { wear } : {}),
      series: {
        setId,
        setName: plan.setName,
        index,
        count: copies.length,
        numbering: plan.numbering,
        startNumber: plan.startNumber,
        panorama,
        panoramaImage: plan.panoramaImage,
        ...(panorama !== 'none' ? slices[index] : {}),
      },
    }
    // Individual spine art would hide this volume's part of the panorama.
    if (panorama !== 'none') delete draft.spineImage
    return { bookId: book.id, binding: normalizeBindingCustomization(book.id, draft)! }
  })
}

/** Whether the members would read as one picture where they stand now. */
export function checkPanoramaAlignment(library: GuestLibrary, bookIds: string[]): PanoramaAlignment {
  const volumes = new Map(intendedVolumes(library.books).map(v => [v.book.id, v.book]))
  const title = (copy: Placement) => `“${volumes.get(copy.bookId)?.title ?? 'Book'}”`
  const series = (copy: Placement) =>
    volumes.get(copy.bookId)?.bindings?.[volumeBindingKeyFromBookId(copy.bookId)]?.binding?.series
  const members = shelvedMembers(library, bookIds)
  const issues: string[] = []
  if (members.length < 2 || members.length !== new Set(bookIds).size) {
    issues.push('Every member must stand on a shelf.')
  }
  const sameShelf = members.every(p => p.shelf === members[0]?.shelf)
  if (!sameShelf) {
    issues.push(`The set is split across Shelves ${[...new Set(members.map(p => p.shelf))].sort().join(' and ')}.`)
  }
  const askew = members.filter(p => p.orientation !== 'upright')
  for (const copy of askew) issues.push(`${title(copy)} is not standing upright.`)

  const saved = members.every(series)
  const ordered = saved ? [...members].sort((a, b) => series(a)!.index - series(b)!.index) : members
  const indexed = !saved || ordered.every((copy, i) =>
    series(copy)!.index === i && series(copy)!.count === ordered.length)
  const inOrder = indexed && ordered.every((copy, i) => !i || groupOrder(ordered[i - 1], copy) < 0)
  if (!inOrder) issues.push('The volumes stand out of series order.')

  let contiguous = sameShelf
  if (sameShelf) {
    const run = [...members].sort(groupOrder)
    const ids = new Set(members.map(p => p.copyId))
    const first = run[0], last = run.at(-1)
    for (const other of library.placements.filter(isShelved)) {
      if (first && last && other.shelf === first.shelf && !ids.has(other.copyId) &&
          other.offset > first.offset && other.offset < last.offset) {
        contiguous = false
        issues.push(`${title(other)} stands between members of the set.`)
      }
    }
    run.slice(1).forEach((copy, i) => {
      const gap = copy.offset - run[i].offset - occupiedWidth(run[i])
      if (gap) {
        contiguous = false
        if (gap > 0) issues.push(`There is a ${gap} mm gap between ${title(run[i])} and ${title(copy)}.`)
      }
    })
  }
  const heightsMatch = members.every(p => p.dimensions.height === members[0]?.dimensions.height)
  if (!heightsMatch) issues.push('Heights differ, so the picture steps between spines.')

  if (saved && inOrder) {
    const slices = computePanoramaSlices(ordered)
    const stale = ordered.some((copy, i) => {
      const own = series(copy)!
      return own.panorama !== 'none' && own.sliceStart !== undefined &&
        Math.abs(own.sliceStart - slices[i].sliceStart) > 1e-6
    })
    if (stale) issues.push('Spine widths changed since the panorama was applied. Apply bindings again.')
  }
  return {
    aligned: !issues.length,
    heightsMatch,
    sameShelf,
    inOrder,
    contiguous,
    allUpright: !askew.length,
    issues,
    ...(sameShelf && members[0] ? { shelf: members[0].shelf } : {}),
  }
}

// ---- Panorama artwork ----
// One deterministic drawing per preset in a 300 × 220 space, shared by the 2D SVG and
// the 3D atlas. A set is narrower than it is tall, so round things are drawn wide.
export const panoramaWidth = 300
export const panoramaHeight = 220

export type PanoramaShape = { d: string; fill?: string; stroke?: string; width?: number; foil?: boolean }

const gold = '#e9c57c'
const oval = (x: number, y: number, rx: number, ry: number) =>
  `M${x - rx} ${y}A${rx} ${ry} 0 1 0 ${x + rx} ${y}A${rx} ${ry} 0 1 0 ${x - rx} ${y}Z`
const star = (x: number, y: number, r: number) =>
  `M${x} ${y - r}L${x + r * 0.6} ${y - r * 0.28}L${x + r * 2} ${y}L${x + r * 0.6} ${y + r * 0.28}` +
  `L${x} ${y + r}L${x - r * 0.6} ${y + r * 0.28}L${x - r * 2} ${y}L${x - r * 0.6} ${y - r * 0.28}Z`
const band = (top: string, fill: string): PanoramaShape => ({ d: `${top}L300 220L0 220Z`, fill })
const fill = (d: string, colour: string): PanoramaShape => ({ d, fill: colour })
const leaf = (d: string): PanoramaShape => ({ d, fill: gold, foil: true })
const line = (d: string, width: number): PanoramaShape => ({ d, stroke: gold, width, foil: true })

function constellation(): PanoramaShape[] {
  const points = [[8, 92], [44, 58], [78, 78], [118, 40], [150, 66], [188, 34], [226, 70], [258, 48], [292, 80]]
  return [
    fill('M0 0H300V220H0Z', '#121a38'),
    band('M0 112C60 78 130 132 196 100C240 80 276 96 300 90', '#1c2a55'),
    // A meteor's arc and the charted figure both cross every spine.
    line('M0 132C80 40 210 4 300 22', 2),
    line('M' + points.map(p => p.join(' ')).join('L'), 2),
    ...points.map(([x, y], i) => leaf(star(x, y, i % 2 ? 5 : 8))),
    ...[[24, 24], [62, 116], [96, 16], [136, 102], [210, 112], [244, 18], [280, 128], [172, 120]]
      .map(([x, y]) => fill(star(x, y, 2.5), '#cdd8f5')),
    leaf('M56 14C24 14 24 46 56 46C40 38 40 22 56 14Z'),
    band('M0 168C50 146 92 176 132 164L132 146C132 112 218 112 218 146L218 164C250 172 276 152 300 160', '#0b0f22'),
    line('M132 146C132 112 218 112 218 146', 3),
    line('M178 122L206 104', 5),
    ...[148, 172, 196].map(x => leaf(`M${x} 156h9v12h-9Z`)),
    line('M0 200C80 188 210 214 300 196', 3),
  ]
}

function mountainRidge(): PanoramaShape[] {
  return [
    fill('M0 0H300V220H0Z', '#1f3a50'),
    fill('M0 62C90 44 180 78 300 52V104C190 122 90 90 0 112Z', '#2c4e63'),
    leaf(oval(214, 46, 26, 19)),
    band('M0 128L40 84L70 110L116 62L160 112L198 88L246 124L280 96L300 108', '#557184'),
    fill('M116 62L134 82L122 80L116 90L106 74Z', '#e7edf0'),
    fill('M40 84L52 97L42 95L34 92Z', '#e7edf0'),
    band('M0 148L52 116L96 142L150 100L204 146L252 122L300 150', '#31505a'),
    line('M0 148L52 116L96 142L150 100L204 146L252 122L300 150', 3),
    band('M0 178C54 152 108 188 166 170C218 154 260 178 300 166', '#16282c'),
    ...[14, 36, 82, 104, 136, 190, 222, 270, 290].map((x, i) =>
      fill(`M${x} ${142 + (i % 3) * 8}L${x + 11} ${184 + (i % 2) * 6}L${x - 11} ${184 + (i % 2) * 6}Z`, '#0d1b1d')),
    line('M0 196C70 178 150 214 300 188', 2.5),
    line('M0 30C100 8 200 8 300 30', 1.5),
  ]
}

function botanicalArch(): PanoramaShape[] {
  const stem = 'M0 176C50 110 100 214 150 150S250 96 300 148'
  const leaves = [[22, 148, -1], [52, 154, 1], [86, 180, -1], [120, 176, 1], [152, 148, -1], [184, 122, 1],
    [218, 122, -1], [250, 118, 1], [282, 132, -1]]
  return [
    fill('M0 0H300V220H0Z', '#10291f'),
    band('M0 122C40 38 100 14 150 14S260 38 300 122', '#17392c'),
    line('M0 104C50 20 100 8 150 8S250 20 300 104', 3),
    line('M0 122C40 38 100 22 150 22S260 38 300 122', 1.5),
    ...[[30, 66], [74, 32], [112, 18], [188, 18], [226, 32], [270, 66]].map(([x, y]) =>
      fill(oval(x, y + 6, 14, 6), '#4f8058')),
    fill(stem.replace('M0 176', 'M0 196') + 'L300 220L0 220Z', '#0a1c15'),
    line(stem, 4),
    ...leaves.map(([x, y, side]) =>
      fill(`M${x} ${y}q${14 * side} ${-30} ${34 * side} ${-22}q${-6 * side} ${24} ${-34 * side} ${22}Z`, '#5a8f62')),
    ...[[50, 92], [150, 62], [250, 80]].flatMap(([x, y]) => [
      ...[[0, -15], [20, -4], [12, 13], [-12, 13], [-20, -4]].map(([dx, dy]) => fill(oval(x + dx, y + dy, 12, 9), '#b8643f')),
      leaf(oval(x, y, 9, 7)),
    ]),
    line('M0 206H300', 3),
  ]
}

function gothicArcade(): PanoramaShape[] {
  const arches = [0, 75, 150, 225]
  return [
    fill('M0 0H300V220H0Z', '#2c1b14'),
    fill('M0 0H300V30H0Z', '#1b100c'),
    line('M0 30H300', 3),
    line('M0 22C75 2 225 2 300 22', 2),
    ...arches.flatMap(x => [
      fill(`M${x + 9} 184V100Q${x + 10} 58 ${x + 37.5} 42Q${x + 65} 58 ${x + 66} 100V184Z`, '#182446'),
      line(`M${x + 9} 184V100Q${x + 10} 58 ${x + 37.5} 42Q${x + 65} 58 ${x + 66} 100V184`, 3),
      leaf(star(x + 37.5, 74, 4)),
      ...[0, 1, 2, 3, 4, 5].map(i => fill(
        `M${x + 13 + i * 8.4} ${146 + (i % 3) * 5}h7V184h-7Z`, ['#8a3b2c', '#3f6a55', '#a87c33'][(i + x / 75) % 3])),
      line(`M${x} 42V184`, 4),
      leaf(oval(x, 40, 7, 5)),
    ]),
    line('M300 42V184', 4),
    fill('M0 184H300V220H0Z', '#150d0a'),
    line('M0 186H300', 3),
    ...Array.from({ length: 10 }, (_, i) => fill(`M${i * 30} 196l15 -8l15 8l-15 8Z`, '#6b4a33')),
    line('M0 212H300', 2),
  ]
}

const builders = {
  constellation, 'mountain-ridge': mountainRidge, 'botanical-arch': botanicalArch, 'gothic-arcade': gothicArcade,
}
const artwork = new Map<PanoramaPresetId, PanoramaShape[]>()

/** The shapes of a built-in preset; none for custom images. */
export function panoramaShapes(preset: PanoramaPresetId): PanoramaShape[] {
  if (preset === 'none' || preset === 'custom') return []
  let shapes = artwork.get(preset)
  if (!shapes) artwork.set(preset, shapes = builders[preset]())
  return shapes
}

/**
 * Draws this volume's window of the panorama into `x, y, w, h` of the albedo canvas `c`
 * and the roughness/metalness canvas `rm`, running `4k` past the rect on every side so
 * atlas filtering never shows a seam.
 */
export function drawPanoramaSlice(
  c: CanvasRenderingContext2D,
  rm: CanvasRenderingContext2D,
  resolved: ResolvedBinding,
  x: number,
  y: number,
  w: number,
  h: number,
  k: number,
  bitmaps?: Map<Blob, ImageBitmap>,
) {
  const series = resolved.series
  if (!series || series.panorama === 'none') return
  const { sliceStart, sliceEnd } = series
  const span = sliceEnd - sliceStart
  const bleed = 4 * k
  const bitmap = series.panoramaImage ? bitmaps?.get(series.panoramaImage) : undefined
  if (series.panorama === 'custom') {
    if (!bitmap) return
    // Widen the source window by the same proportion as the bleed, within the image.
    const perPixel = span * bitmap.width / w
    const from = Math.max(0, sliceStart * bitmap.width - bleed * perPixel)
    const to = Math.min(bitmap.width, sliceEnd * bitmap.width + bleed * perPixel)
    const left = x + (from - sliceStart * bitmap.width) / perPixel
    c.drawImage(bitmap, from, 0, to - from, bitmap.height, left, y, (to - from) / perPixel, h)
    return
  }
  for (const ctx of [c, rm]) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(x - bleed, y - bleed, w + bleed * 2, h + bleed * 2)
    ctx.clip()
    ctx.translate(x, y)
    ctx.scale(w / (span * panoramaWidth), h / panoramaHeight)
    ctx.translate(-sliceStart * panoramaWidth, 0)
  }
  for (const shape of panoramaShapes(series.panorama)) {
    const path = new Path2D(shape.d)
    const surface = shape.foil ? 'rgb(0,70,255)' : 'rgb(0,165,0)'
    if (shape.fill) {
      c.fillStyle = shape.fill; c.fill(path)
      rm.fillStyle = surface; rm.fill(path)
    }
    if (shape.stroke) {
      c.strokeStyle = shape.stroke; c.lineWidth = shape.width ?? 1; c.stroke(path)
      rm.strokeStyle = surface; rm.lineWidth = shape.width ?? 1; rm.stroke(path)
    }
  }
  c.restore()
  rm.restore()
}
