import type { CompletedBook } from './catalog'
import { validateEditionEnrichment, type EditionEnrichment } from './enrichment'
import { defaultDimensions, isValidDimensions, type Dimensions } from './nook'
import { photoTypes } from './photo'
import { historyOf, ReadingError, type Edition } from './reading'

export const bindingPalettes = [
  { id: 'pine', label: 'Deep Pine', color: '#184e40', ink: '#fff5d8', foil: '#efce87', secondary: '#0f342a' },
  { id: 'oxblood', label: 'Oxblood', color: '#812e25', ink: '#fff5d8', foil: '#efce87', secondary: '#591d17' },
  { id: 'slate', label: 'Slate Blue', color: '#2d475a', ink: '#fff5d8', foil: '#efce87', secondary: '#1c2f3d' },
  { id: 'walnut', label: 'Warm Walnut', color: '#5b3a24', ink: '#fff4db', foil: '#e7c27c', secondary: '#3a2314' },
  { id: 'indigo', label: 'Midnight Indigo', color: '#27315e', ink: '#f4f1ff', foil: '#d8dce8', secondary: '#171e3f' },
  { id: 'plum', label: 'Claret Plum', color: '#532944', ink: '#fff2f6', foil: '#e8c690', secondary: '#36182c' },
  { id: 'ochre', label: 'Gilt Ochre', color: '#82591e', ink: '#fff7e4', foil: '#f3de9b', secondary: '#5b3c12' },
  { id: 'ivory', label: 'Parchment Ivory', color: '#ddd3be', ink: '#261b12', foil: '#7d5622', secondary: '#bfb194' },
  { id: 'obsidian', label: 'Obsidian', color: '#23262b', ink: '#f5eedf', foil: '#d9ba78', secondary: '#131519' },
] as const

export type BindingPaletteId = (typeof bindingPalettes)[number]['id']

export const coverStyles = [
  { id: 'classic', label: 'Classic gilt frame' },
  { id: 'typographic', label: 'Typographic poster' },
  { id: 'framed', label: 'Panelled medallion' },
  { id: 'minimal', label: 'Minimalist linen' },
  { id: 'audiobook-square', label: 'Square audio frame' },
] as const

export type CoverStyle = (typeof coverStyles)[number]['id']

export const spineTypes = [
  { id: 'classic-serif', label: 'Classic serif' },
  { id: 'modern-sans', label: 'Modern sans' },
  { id: 'italic-literary', label: 'Literary italic' },
  { id: 'bold-display', label: 'Title band display' },
  { id: 'ink-stamped', label: 'Ink-stamped' },
] as const

export type SpineType = (typeof spineTypes)[number]['id']

export const bindingMaterials = [
  { id: 'cloth', label: 'Bookcloth' },
  { id: 'leather', label: 'Fine leather' },
  { id: 'linen', label: 'Woven linen' },
  { id: 'velvet', label: 'Soft velvet' },
  { id: 'paperback', label: 'Paperback matte' },
] as const

export type BindingMaterial = (typeof bindingMaterials)[number]['id']

export const formatMarkers = [
  { id: 'none', label: 'No format mark' },
  { id: 'auto', label: 'Match edition format' },
  { id: 'print', label: 'Print emblem' },
  { id: 'ebook', label: 'Ebook emblem' },
  { id: 'audiobook', label: 'Audiobook emblem' },
] as const

export type FormatMarker = (typeof formatMarkers)[number]['id']

export const bindingWears = [
  { id: 'none', label: 'Pristine' },
  { id: 'auto', label: 'From rereading' },
  { id: 'light', label: 'Lightly read' },
  { id: 'well-loved', label: 'Well-loved' },
] as const

export type BindingWear = (typeof bindingWears)[number]['id']

export const numberingStyles = [
  { id: 'none', label: 'None' },
  { id: 'arabic', label: '1, 2, 3' },
  { id: 'roman', label: 'I, II, III' },
  { id: 'volume', label: 'Vol. 1, Vol. 2' },
] as const

export type NumberingStyle = (typeof numberingStyles)[number]['id']

export const panoramaPresets = [
  { id: 'none', label: 'None' },
  { id: 'constellation', label: 'Starlight Observatory' },
  { id: 'mountain-ridge', label: 'Alpine Horizon' },
  { id: 'botanical-arch', label: 'Botanical Frieze' },
  { id: 'gothic-arcade', label: 'Library Colonnade' },
  { id: 'custom', label: 'Custom panorama image' },
] as const

export type PanoramaPresetId = (typeof panoramaPresets)[number]['id']

export type SeriesCoordination = {
  setId: string
  setName?: string
  index: number
  count: number
  numbering: NumberingStyle
  startNumber?: number
  panorama: PanoramaPresetId
  panoramaImage?: Blob
  sliceStart?: number
  sliceEnd?: number
}

export type ResolvedSeries = Omit<SeriesCoordination, 'startNumber' | 'sliceStart' | 'sliceEnd'> & {
  startNumber: number
  number: number
  numberLabel?: string
  sliceStart: number
  sliceEnd: number
}

export function toRoman(n: number): string {
  let rest = Math.max(0, Math.floor(n))
  let out = ''
  for (const [value, numeral] of [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
    [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']] as const) {
    while (rest >= value) { out += numeral; rest -= value }
  }
  return out
}

export function formatSeriesNumber(style: NumberingStyle, n: number): string | undefined {
  if (style === 'arabic') return String(n)
  if (style === 'roman') return toRoman(n)
  if (style === 'volume') return `Vol. ${n}`
  return undefined
}

function resolveSeries(series: SeriesCoordination): ResolvedSeries {
  const startNumber = series.startNumber ?? 1
  const number = startNumber + series.index
  const numberLabel = formatSeriesNumber(series.numbering, number)
  return {
    ...series,
    startNumber,
    number,
    ...(numberLabel ? { numberLabel } : {}),
    sliceStart: series.sliceStart ?? series.index / series.count,
    sliceEnd: series.sliceEnd ?? (series.index + 1) / series.count,
  }
}

function normalizeSeries(series: SeriesCoordination): SeriesCoordination {
  const setName = series.setName?.trim()
  return {
    setId: series.setId,
    ...(setName ? { setName } : {}),
    index: series.index,
    count: series.count,
    numbering: series.numbering,
    ...(series.startNumber !== undefined && series.startNumber !== 1 ? { startNumber: series.startNumber } : {}),
    panorama: series.panorama,
    ...(series.panorama === 'custom' && series.panoramaImage ? { panoramaImage: series.panoramaImage } : {}),
    ...(Number.isFinite(series.sliceStart) ? { sliceStart: series.sliceStart } : {}),
    ...(Number.isFinite(series.sliceEnd) ? { sliceEnd: series.sliceEnd } : {}),
  }
}

function seriesDataAttrs(series: ResolvedSeries): Record<string, string | undefined> {
  return {
    'data-series': 'true',
    'data-series-index': String(series.index),
    ...(series.numberLabel ? { 'data-series-number': series.numberLabel } : {}),
    ...(series.panorama !== 'none' ? {
      'data-panorama': series.panorama,
      'data-slice-start': series.sliceStart.toFixed(6),
      'data-slice-end': series.sliceEnd.toFixed(6),
    } : {}),
  }
}

export type BindingCustomization = {
  palette?: BindingPaletteId
  coverStyle?: CoverStyle
  spineType?: SpineType
  material?: BindingMaterial
  formatMarker?: FormatMarker
  wear?: BindingWear
  coverImage?: Blob
  spineImage?: Blob
  frameSquareArt?: boolean
  series?: SeriesCoordination
}

export type VolumeCustomization = {
  binding?: BindingCustomization
  recordedDimensions?: Dimensions
  enrichment?: EditionEnrichment
}

export type BookBindings = Record<string, VolumeCustomization>

export type ResolvedFormat = 'print' | 'ebook' | 'audiobook'
export type ResolvedWear = 'none' | 'light' | 'well-loved'

export type ResolvedBinding = {
  customized: boolean
  paletteId: BindingPaletteId
  paletteLabel: string
  color: string
  ink: string
  foil: string
  secondary: string
  coverStyle: CoverStyle
  spineType: SpineType
  material: BindingMaterial
  formatMarker: FormatMarker
  resolvedFormat?: ResolvedFormat
  wear: BindingWear
  resolvedWear: ResolvedWear
  completions: number
  coverImage?: Blob
  spineImage?: Blob
  frameSquareArt: boolean
  series?: ResolvedSeries
}

const automaticPalettes: readonly BindingPaletteId[] = ['pine', 'oxblood', 'slate']

export function automaticPaletteId(bookId: string): BindingPaletteId {
  return automaticPalettes[parseInt(bookId[0], 16) % 3] ?? 'pine'
}

export function volumeBindingKey(workId: string, volumeBookId: string): string {
  if (volumeBookId === workId) return 'primary'
  const prefix = workId + ':'
  return volumeBookId.startsWith(prefix) ? volumeBookId.slice(prefix.length) : volumeBindingKeyFromBookId(volumeBookId)
}

export function volumeBindingKeyFromBookId(bookId: string): string {
  const colon = bookId.indexOf(':')
  return colon >= 0 ? bookId.slice(colon + 1) : 'primary'
}

export function allowedBindingKeys(book: CompletedBook): Set<string> {
  const keys = new Set<string>(['primary'])
  for (const extra of book.display?.extras ?? []) keys.add(extra.copyId)
  for (const work of book.display?.omnibus?.works.slice(1) ?? []) keys.add(work.copyId)
  return keys
}

export function resolveVolumeEdition(book: CompletedBook, edition?: Edition): Edition | undefined {
  if (edition) return edition
  const { editions, reads } = historyOf(book)
  const used = new Set(reads.flatMap(read => read.editionIds))
  const completed = editions.filter(item => used.has(item.id))
  const key = volumeBindingKeyFromBookId(book.id)
  if (key !== 'primary') {
    const extra = book.display?.extras.find(item => item.copyId === key)
    if (extra) return editions.find(item => item.id === extra.editionId)
  }
  const extras = book.display?.extras ?? []
  return completed.find(item => !extras.some(extra => extra.editionId === item.id))
}

export function wearFromCompletions(completions: number): ResolvedWear {
  if (completions >= 3) return 'well-loved'
  if (completions >= 2) return 'light'
  return 'none'
}

export function resolveBinding(
  book: CompletedBook,
  edition?: Edition,
  override?: BindingCustomization,
): ResolvedBinding {
  const key = volumeBindingKeyFromBookId(book.id)
  const saved = override !== undefined ? override : book.bindings?.[key]?.binding
  const effectiveEdition = resolveVolumeEdition(book, edition)
  const completions = historyOf(book).reads.length

  const autoId = automaticPaletteId(book.id)
  const paletteId = saved?.palette ?? autoId
  const palette = bindingPalettes.find(item => item.id === paletteId) ?? bindingPalettes[0]
  const coverStyle: CoverStyle = saved?.coverStyle ?? 'classic'
  const spineType: SpineType = saved?.spineType ?? 'classic-serif'
  const material: BindingMaterial = saved?.material ?? 'cloth'
  const formatMarker: FormatMarker = saved?.formatMarker ?? 'none'
  const wear: BindingWear = saved?.wear ?? 'none'

  const resolvedFormat: ResolvedFormat | undefined = formatMarker === 'none'
    ? undefined
    : formatMarker === 'auto'
      ? (effectiveEdition?.format.toLowerCase() as ResolvedFormat | undefined) ?? 'print'
      : formatMarker

  const resolvedWear: ResolvedWear = wear === 'auto' ? wearFromCompletions(completions) : wear

  const customized = Boolean(
    saved && (
      (saved.palette && saved.palette !== autoId) ||
      (saved.coverStyle && saved.coverStyle !== 'classic') ||
      (saved.spineType && saved.spineType !== 'classic-serif') ||
      (saved.material && saved.material !== 'cloth') ||
      (saved.formatMarker && saved.formatMarker !== 'none') ||
      (saved.wear && saved.wear !== 'none') ||
      saved.coverImage ||
      saved.spineImage ||
      saved.frameSquareArt ||
      saved.series
    ),
  )

  return {
    customized,
    paletteId: palette.id,
    paletteLabel: palette.label,
    color: palette.color,
    ink: palette.ink,
    foil: palette.foil,
    secondary: palette.secondary,
    coverStyle,
    spineType,
    material,
    formatMarker,
    ...(resolvedFormat ? { resolvedFormat } : {}),
    wear,
    resolvedWear,
    completions,
    ...(saved?.coverImage ? { coverImage: saved.coverImage } : {}),
    ...(saved?.spineImage ? { spineImage: saved.spineImage } : {}),
    frameSquareArt: Boolean(saved?.frameSquareArt || coverStyle === 'audiobook-square'),
    ...(saved?.series ? { series: resolveSeries(saved.series) } : {}),
  }
}

export function normalizeBindingCustomization(
  bookId: string,
  draft?: BindingCustomization,
): BindingCustomization | undefined {
  if (!draft) return undefined
  const autoId = automaticPaletteId(bookId)
  const next: BindingCustomization = {}
  if (draft.palette && draft.palette !== autoId) next.palette = draft.palette
  if (draft.coverStyle && draft.coverStyle !== 'classic') next.coverStyle = draft.coverStyle
  if (draft.spineType && draft.spineType !== 'classic-serif') next.spineType = draft.spineType
  if (draft.material && draft.material !== 'cloth') next.material = draft.material
  if (draft.formatMarker && draft.formatMarker !== 'none') next.formatMarker = draft.formatMarker
  if (draft.wear && draft.wear !== 'none') next.wear = draft.wear
  if (draft.coverImage) next.coverImage = draft.coverImage
  if (draft.spineImage) next.spineImage = draft.spineImage
  if (draft.frameSquareArt) next.frameSquareArt = true
  if (draft.series) next.series = normalizeSeries(draft.series)
  return Object.keys(next).length ? next : undefined
}

export function recordedDimensionsFor(book: CompletedBook, volumeBookId = book.id): Dimensions | undefined {
  const key = volumeBindingKeyFromBookId(volumeBookId)
  const dims = book.bindings?.[key]?.recordedDimensions
  return dims ? { ...dims } : undefined
}

export function initialDimensionsFor(book: CompletedBook, volumeBookId = book.id): Dimensions {
  return recordedDimensionsFor(book, volumeBookId) ?? { ...defaultDimensions }
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

/**
 * Estimate physical volume dimensions from edition format, page count, or runtime (ADR 0003).
 * For audiobooks, prefers a corresponding print edition's page count when available, then runtime.
 */
export function estimateVolumeDimensions(
  book: CompletedBook,
  edition?: Edition,
): { dimensions: Dimensions; basis: string } {
  const effectiveEdition = resolveVolumeEdition(book, edition)
  const { editions, reads } = historyOf(book)
  const matchingReads = effectiveEdition
    ? reads.filter(read => read.editionIds.includes(effectiveEdition.id))
    : reads
  const printEditionIds = new Set(editions.filter(e => e.format === 'Print').map(e => e.id))
  const printPages = reads.find(read =>
    read.pages?.amount && (!effectiveEdition || read.editionIds.some(id => printEditionIds.has(id)) || !read.editionIds.length),
  )?.pages?.amount
  const directPages = matchingReads.find(read => read.pages?.amount)?.pages?.amount ?? reads.find(read => read.pages?.amount)?.pages?.amount
  const enrichedPages = book.bindings?.[volumeBindingKeyFromBookId(book.id)]?.enrichment?.pages
  const effectivePages = directPages ?? enrichedPages
  const audioMinutes = matchingReads.find(read => read.audioMinutes?.amount)?.audioMinutes?.amount ??
    reads.find(read => read.audioMinutes?.amount)?.audioMinutes?.amount

  if (effectiveEdition?.format === 'Audiobook') {
    if (printPages) {
      const thickness = clamp(Math.round(12 + printPages / 24), 14, 72)
      return {
        dimensions: { thickness, height: printPages > 500 ? 235 : 220, depth: printPages > 500 ? 160 : 150 },
        basis: `Estimated from corresponding print edition (${printPages} pages)`,
      }
    }
    if (audioMinutes) {
      const thickness = clamp(Math.round(14 + audioMinutes / 45), 14, 64)
      return {
        dimensions: { thickness, height: 200, depth: 150 },
        basis: `Estimated from ${audioMinutes} min audiobook runtime`,
      }
    }
    if (enrichedPages) {
      const thickness = clamp(Math.round(12 + enrichedPages / 24), 14, 72)
      return {
        dimensions: { thickness, height: enrichedPages > 500 ? 235 : 220, depth: enrichedPages > 500 ? 160 : 150 },
        basis: `Estimated from enriched edition (${enrichedPages} pages)`,
      }
    }
    return {
      dimensions: { thickness: 24, height: 200, depth: 150 },
      basis: 'Estimated for audiobook edition',
    }
  }

  if (effectiveEdition?.format === 'Ebook') {
    if (effectivePages) {
      const thickness = clamp(Math.round(12 + effectivePages / 28), 12, 60)
      return {
        dimensions: { thickness, height: 210, depth: 140 },
        basis: `Estimated from ${effectivePages} pages (ebook)`,
      }
    }
    return {
      dimensions: { thickness: 20, height: 210, depth: 140 },
      basis: 'Estimated for ebook edition',
    }
  }

  if (effectivePages) {
    const thickness = clamp(Math.round(12 + effectivePages / 24), 14, 72)
    return {
      dimensions: { thickness, height: effectivePages > 500 ? 235 : 220, depth: effectivePages > 500 ? 160 : 150 },
      basis: `Estimated from ${effectivePages} pages`,
    }
  }

  if (book.display?.omnibus?.pages) {
    const pages = book.display.omnibus.pages
    const thickness = clamp(Math.round(12 + pages / 24), 14, 72)
    return {
      dimensions: { thickness, height: pages > 500 ? 235 : 220, depth: pages > 500 ? 160 : 150 },
      basis: `Estimated from ${pages} omnibus pages`,
    }
  }

  return {
    dimensions: { ...defaultDimensions },
    basis: `Standard edition size (${defaultDimensions.thickness} × ${defaultDimensions.height} × ${defaultDimensions.depth} mm)`,
  }
}

const paletteSet = new Set<string>(bindingPalettes.map(p => p.id))
const coverStyleSet = new Set<string>(coverStyles.map(s => s.id))
const spineTypeSet = new Set<string>(spineTypes.map(t => t.id))
const materialSet = new Set<string>(bindingMaterials.map(m => m.id))
const formatMarkerSet = new Set<string>(formatMarkers.map(m => m.id))
const wearSet = new Set<string>(bindingWears.map(w => w.id))

function validateImageBlob(blob: unknown) {
  if (!(blob instanceof Blob) || !photoTypes.includes(blob.type) || blob.size < 1) {
    throw new ReadingError('Choose a readable JPEG, PNG or WebP binding image.')
  }
}

const numberingSet = new Set<string>(numberingStyles.map(s => s.id))
const panoramaSet = new Set<string>(panoramaPresets.map(p => p.id))
const trimmed = (value: unknown) => typeof value === 'string' && !!value && value.trim() === value

function validateSeries(series: SeriesCoordination) {
  const invalid = () => new ReadingError('Invalid series coordination.')
  if (!series || typeof series !== 'object' || Array.isArray(series)) throw invalid()
  const { setId, setName, index, count, numbering, startNumber, panorama, panoramaImage, sliceStart, sliceEnd } = series
  if (!trimmed(setId) || (setName !== undefined && !trimmed(setName))) throw invalid()
  if (!Number.isInteger(count) || count < 2 || !Number.isInteger(index) || index < 0 || index >= count) throw invalid()
  if (!numberingSet.has(numbering) || !panoramaSet.has(panorama)) throw invalid()
  if (startNumber !== undefined && (!Number.isInteger(startNumber) || startNumber < 1 || startNumber > 999)) {
    throw invalid()
  }
  if (panorama === 'custom') validateImageBlob(panoramaImage)
  else if (panoramaImage !== undefined) throw invalid()
  if ((sliceStart !== undefined || sliceEnd !== undefined) &&
      !(Number.isFinite(sliceStart) && Number.isFinite(sliceEnd) &&
        sliceStart! >= 0 && sliceStart! < sliceEnd! && sliceEnd! <= 1)) throw invalid()
}

export function validateBookBindings(book: CompletedBook) {
  const bindings = book.bindings
  if (bindings === undefined) return
  if (!bindings || typeof bindings !== 'object' || Array.isArray(bindings)) {
    throw new ReadingError('Invalid binding customization.')
  }
  const allowed = allowedBindingKeys(book)
  const keys = Object.keys(bindings)
  if (!keys.length) throw new ReadingError('Invalid empty binding customization.')
  for (const key of keys) {
    if (!allowed.has(key)) throw new ReadingError('Binding customization refers to an unknown copy.')
    const entry = bindings[key]
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new ReadingError('Invalid binding customization.')
    }
    if (!entry.binding && !entry.recordedDimensions && !entry.enrichment) {
      throw new ReadingError('Invalid empty copy binding record.')
    }
    if (entry.recordedDimensions !== undefined && !isValidDimensions(entry.recordedDimensions)) {
      throw new ReadingError('Recorded volume dimensions must be valid whole millimetres.')
    }
    if (entry.enrichment !== undefined) validateEditionEnrichment(entry.enrichment)
    if (entry.binding !== undefined) {
      const b = entry.binding
      if (!b || typeof b !== 'object' || Array.isArray(b)) {
        throw new ReadingError('Invalid binding appearance.')
      }
      if (b.palette !== undefined && !paletteSet.has(b.palette)) throw new ReadingError('Invalid binding palette.')
      if (b.coverStyle !== undefined && !coverStyleSet.has(b.coverStyle)) throw new ReadingError('Invalid cover style.')
      if (b.spineType !== undefined && !spineTypeSet.has(b.spineType)) throw new ReadingError('Invalid spine lettering.')
      if (b.material !== undefined && !materialSet.has(b.material)) throw new ReadingError('Invalid binding material.')
      if (b.formatMarker !== undefined && !formatMarkerSet.has(b.formatMarker)) {
        throw new ReadingError('Invalid format indicator.')
      }
      if (b.wear !== undefined && !wearSet.has(b.wear)) throw new ReadingError('Invalid binding wear.')
      if (b.frameSquareArt !== undefined && typeof b.frameSquareArt !== 'boolean') {
        throw new ReadingError('Invalid artwork framing.')
      }
      if (b.coverImage !== undefined) validateImageBlob(b.coverImage)
      if (b.spineImage !== undefined) validateImageBlob(b.spineImage)
      if (b.series !== undefined) validateSeries(b.series)
    }
  }
}

export function bindingCssVars(resolved: ResolvedBinding): Record<string, string> {
  return {
    '--cloth': resolved.color,
    '--binding-color': resolved.color,
    '--binding-ink': resolved.ink,
    '--binding-foil': resolved.foil,
    '--binding-secondary': resolved.secondary,
  }
}

export function bindingDataAttrs(resolved: ResolvedBinding): Record<string, string | undefined> {
  return {
    'data-palette': resolved.paletteId,
    'data-cover-style': resolved.coverStyle,
    'data-spine-type': resolved.spineType,
    'data-material': resolved.material,
    'data-wear': resolved.resolvedWear,
    ...(resolved.resolvedFormat ? { 'data-format': resolved.resolvedFormat } : {}),
    ...(resolved.series ? seriesDataAttrs(resolved.series) : {}),
  }
}
