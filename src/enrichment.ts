import { volumeBindingKey } from './binding'
import type { CompletedBook } from './catalog'
import { isValidDimensions, type Dimensions } from './nook'
import { checkOriginal, photoTypes } from './photo'
import { evidence, historyOf, ReadingError, type Edition } from './reading'

export type EnrichmentFieldKey =
  | 'title'
  | 'author'
  | 'editionName'
  | 'isbn'
  | 'publisher'
  | 'publishYear'
  | 'pages'
  | 'genre'
  | 'series'
  | 'recordedDimensions'
  | 'coverImage'

export type EnrichmentArtworkStatus = 'applied' | 'kept-reader' | 'missing' | 'restricted' | 'unchanged'

export type EditionEnrichment = {
  provider: string
  recordId: string
  sourceUrl?: string
  matchedTitle: string
  matchedAuthor: string
  enrichedAt: string
  isbn?: string
  publisher?: string
  publishYear?: number
  pages?: number
  appliedFields: EnrichmentFieldKey[]
  artworkStatus: EnrichmentArtworkStatus
}

export type EnrichmentFailureKind = 'consent-required' | 'refused' | 'timeout' | 'offline' | 'no-match' | 'error'

export class EnrichmentError extends ReadingError {
  readonly kind: EnrichmentFailureKind

  constructor(kind: EnrichmentFailureKind, message: string) {
    super(message)
    this.kind = kind
  }
}

export type EnrichmentCover = {
  permission: 'permitted' | 'restricted' | 'missing'
  attribution: string
  url?: string
  blob?: Blob
  squareArt?: boolean
  reason?: string
}

export type EnrichmentMatch = {
  id: string
  source: string
  sourceHost: string
  sourceUrl?: string
  title: string
  author: string
  format?: Edition['format']
  editionName?: string
  isbn?: string
  publisher?: string
  publishYear?: number
  pages?: number
  genre?: string
  series?: string
  dimensions?: Dimensions
  cover: EnrichmentCover
}

export type EnrichmentQuery = {
  title: string
  author: string
  isbn?: string
  format?: Edition['format']
}

export type EnrichmentProvider = {
  name: string
  host: string
  search(query: EnrichmentQuery, options?: { signal?: AbortSignal; timeoutMs?: number }): Promise<EnrichmentMatch[]>
  fetchCover?(match: EnrichmentMatch, options?: { signal?: AbortSignal; timeoutMs?: number }): Promise<EnrichmentCover>
}

export type EnrichmentFieldComparison = {
  key: EnrichmentFieldKey
  label: string
  currentLabel: string
  proposedLabel: string
  hasReaderOverride: boolean
  same: boolean
  defaultSelected: boolean
  note?: string
}

export type EnrichmentProposal = {
  match: EnrichmentMatch
  fields: EnrichmentFieldComparison[]
  coverStatus: 'available' | 'missing' | 'restricted'
  coverHasReaderOverride: boolean
  coverDefaultSelected: boolean
  coverNote: string
}

const defaultTimeoutMs = 5000

const fieldKeySet = new Set<EnrichmentFieldKey>([
  'title',
  'author',
  'editionName',
  'isbn',
  'publisher',
  'publishYear',
  'pages',
  'genre',
  'series',
  'recordedDimensions',
  'coverImage',
])

const artworkStatusSet = new Set<EnrichmentArtworkStatus>([
  'applied',
  'kept-reader',
  'missing',
  'restricted',
  'unchanged',
])

const intactFallbackNote = 'Your book stays inspectable with original artwork and local edits intact.'

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

export function normalizeIsbn(raw?: string): string | undefined {
  if (!raw) return undefined
  const cleaned = raw.replace(/[\s-]+/g, '').toUpperCase()
  return /^(\d{13}|\d{9}[\dX])$/.test(cleaned) ? cleaned : undefined
}

function pickIsbn(values: unknown): string | undefined {
  if (!Array.isArray(values)) return undefined
  const valid = values
    .filter((item): item is string => typeof item === 'string')
    .map(item => normalizeIsbn(item))
    .filter((item): item is string => Boolean(item))
  return valid.find(item => item.length === 13) ?? valid[0]
}

function estimateDimensionsFromPages(pages: number, format?: Edition['format']): Dimensions {
  if (format === 'Ebook') {
    return { thickness: clamp(Math.round(12 + pages / 28), 12, 60), height: 210, depth: 140 }
  }
  return {
    thickness: clamp(Math.round(12 + pages / 24), 14, 72),
    height: pages > 500 ? 235 : 220,
    depth: pages > 500 ? 160 : 150,
  }
}

function formatDimensions(dims: Dimensions): string {
  return `${dims.thickness} × ${dims.height} × ${dims.depth} mm`
}

function cleanText(value: unknown, maxLength = 120): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim().replace(/\s+/g, ' ')
  if (!trimmed) return undefined
  return trimmed.slice(0, maxLength).trim()
}

function firstText(value: unknown, maxLength = 120): string | undefined {
  if (Array.isArray(value)) {
    for (const item of value) {
      const cleaned = cleanText(item, maxLength)
      if (cleaned) return cleaned
    }
    return undefined
  }
  return cleanText(value, maxLength)
}

function inferImageTypeFromBytes(bytes: Uint8Array): string | undefined {
  const header = String.fromCharCode(...bytes.slice(0, 12))
  if (header.startsWith('\xff\xd8\xff')) return 'image/jpeg'
  if (header.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png'
  if (/^RIFF[\s\S]{4}WEBP/.test(header)) return 'image/webp'
  return undefined
}

const maxCoverBytes = 10 * 1024 * 1024

async function normalizeAndValidateCoverBlob(blob: Blob): Promise<{ blob: Blob; squareArt: boolean }> {
  if (blob.size < 1 || blob.size > maxCoverBytes) {
    throw new ReadingError('Choose a readable JPEG, PNG or WebP cover image.')
  }
  const bytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer())
  const inferred = inferImageTypeFromBytes(bytes)
  let candidate = blob
  if (inferred && candidate.type !== inferred) {
    candidate = new Blob([await blob.arrayBuffer()], { type: inferred })
  }
  if (!photoTypes.includes(candidate.type) || candidate.size < 1) {
    throw new ReadingError('Choose a readable JPEG, PNG or WebP cover image.')
  }
  await checkOriginal(candidate)
  let squareArt = false
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(candidate)
    try {
      squareArt = bitmap.height > 0 && Math.abs(bitmap.width / bitmap.height - 1) <= 0.12
    } finally {
      bitmap.close()
    }
  }
  return { blob: candidate, squareArt }
}

class HttpStatusError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function withTimeout<T>(
  timeoutMs: number,
  callerSignal: AbortSignal | undefined,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  if (callerSignal?.aborted) {
    throw callerSignal.reason ?? new DOMException('Lookup cancelled.', 'AbortError')
  }
  const controller = new AbortController()
  let timedOut = false
  const onCallerAbort = () => controller.abort(callerSignal?.reason)
  callerSignal?.addEventListener('abort', onCallerAbort, { once: true })
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort(new DOMException('Edition lookup timed out.', 'TimeoutError'))
  }, timeoutMs)

  try {
    return await run(controller.signal)
  } catch (error) {
    if (callerSignal?.aborted && !timedOut) {
      throw callerSignal.reason ?? new DOMException('Lookup cancelled.', 'AbortError')
    }
    if (timedOut) {
      throw new EnrichmentError('timeout', `The provider took too long to respond. ${intactFallbackNote}`)
    }
    throw error
  } finally {
    clearTimeout(timer)
    callerSignal?.removeEventListener('abort', onCallerAbort)
  }
}

function classifyFailure(error: unknown, providerName: string): EnrichmentError {
  if (error instanceof EnrichmentError) return error
  if (error instanceof HttpStatusError) {
    if (error.status === 401 || error.status === 403) {
      return new EnrichmentError('refused', `${providerName} refused access (${error.status}). ${intactFallbackNote}`)
    }
    if (error.status === 408 || error.status === 504) {
      return new EnrichmentError('timeout', `${providerName} timed out (${error.status}). ${intactFallbackNote}`)
    }
    if (error.status === 429) {
      return new EnrichmentError('refused', `${providerName} rate-limited this request (429). ${intactFallbackNote}`)
    }
    return new EnrichmentError('error', `${providerName} could not complete the lookup (HTTP ${error.status}). ${intactFallbackNote}`)
  }
  if (error instanceof DOMException && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
    return new EnrichmentError('timeout', `${providerName} timed out before returning edition details. ${intactFallbackNote}`)
  }
  if (error instanceof TypeError) {
    return new EnrichmentError('offline', `Could not reach ${providerName}. Check your connection and try again. ${intactFallbackNote}`)
  }
  return new EnrichmentError('error', `Could not load edition details from ${providerName}. ${intactFallbackNote}`)
}

type OpenLibraryDoc = {
  key?: unknown
  title?: unknown
  author_name?: unknown
  edition_key?: unknown
  isbn?: unknown
  publisher?: unknown
  first_publish_year?: unknown
  number_of_pages_median?: unknown
  cover_i?: unknown
  cover_permission?: unknown
  subject?: unknown
  series?: unknown
  edition_name?: unknown
  dimensions?: unknown
}

/**
 * Open Library metadata and cover provider. Network requests only run when invoked
 * through `lookupEditionEnrichment` with explicit reader consent.
 */
export function createOpenLibraryProvider(fetchImpl: typeof fetch = fetch): EnrichmentProvider {
  const name = 'Open Library'
  const host = 'openlibrary.org'

  return {
    name,
    host,
    async search(query, options) {
      const isbn = normalizeIsbn(query.isbn)
      const params = new URLSearchParams({
        limit: '5',
        fields: 'key,title,author_name,edition_key,isbn,publisher,first_publish_year,number_of_pages_median,cover_i,subject,series',
      })
      if (isbn) {
        params.set('isbn', isbn)
      } else {
        params.set('title', query.title.trim())
        if (query.author.trim()) params.set('author', query.author.trim())
      }

      const response = await fetchImpl(`https://openlibrary.org/search.json?${params.toString()}`, {
        signal: options?.signal,
        headers: { Accept: 'application/json' },
      })
      if (!response.ok) {
        throw new HttpStatusError(response.status, `Open Library HTTP ${response.status}`)
      }
      const payload = (await response.json()) as { docs?: unknown }
      if (!payload || !Array.isArray(payload.docs)) {
        throw new EnrichmentError('error', `Received an unexpected response from ${name}. ${intactFallbackNote}`)
      }

      const matches: EnrichmentMatch[] = []
      for (const raw of payload.docs.slice(0, 5)) {
        const doc = raw as OpenLibraryDoc
        const title = cleanText(doc.title, 200)
        if (!title) continue
        const author = firstText(doc.author_name, 160) ?? (cleanText(query.author, 160) || 'Unknown author')
        const editionKey = firstText(doc.edition_key, 48)
        const workKey = cleanText(doc.key, 64)
        const recordId = editionKey ?? workKey ?? `${title}:${author}`
        const sourceUrl = editionKey
          ? `https://openlibrary.org/books/${encodeURIComponent(editionKey)}`
          : workKey && /^\/(?!\/)/.test(workKey)
            ? `https://openlibrary.org${workKey}`
            : undefined
        const publisher = firstText(doc.publisher, 90)
        const publishYear = typeof doc.first_publish_year === 'number' &&
          Number.isInteger(doc.first_publish_year) &&
          doc.first_publish_year >= 1000 &&
          doc.first_publish_year <= 2100
          ? doc.first_publish_year
          : undefined
        const pages = typeof doc.number_of_pages_median === 'number' &&
          Number.isInteger(doc.number_of_pages_median) &&
          doc.number_of_pages_median >= 1 &&
          doc.number_of_pages_median <= 20000
          ? doc.number_of_pages_median
          : undefined
        const explicitEditionName = cleanText(doc.edition_name, 90)
        const editionName = explicitEditionName ??
          (publisher && publishYear ? `${publisher} (${publishYear})`
            : publisher ?? (publishYear ? `${publishYear} edition` : undefined))
        const matchedIsbn = pickIsbn(doc.isbn) ?? isbn
        const genre = firstText(doc.subject, 48)
        const series = firstText(doc.series, 80)
        const dimensions = isValidDimensions(doc.dimensions)
          ? { ...doc.dimensions }
          : pages
            ? estimateDimensionsFromPages(pages, query.format)
            : undefined

        let cover: EnrichmentCover
        if (doc.cover_permission === 'restricted') {
          cover = {
            permission: 'restricted',
            attribution: name,
            reason: 'Cover artwork is marked restricted by the provider.',
          }
        } else if (typeof doc.cover_i === 'number' && Number.isInteger(doc.cover_i) && doc.cover_i > 0) {
          cover = {
            permission: 'permitted',
            attribution: 'Open Library Covers',
            url: `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg?default=false`,
          }
        } else {
          cover = {
            permission: 'missing',
            attribution: name,
            reason: 'No cover image is available for this matched edition.',
          }
        }

        matches.push({
          id: recordId,
          source: name,
          sourceHost: host,
          ...(sourceUrl ? { sourceUrl } : {}),
          title,
          author,
          ...(query.format ? { format: query.format } : {}),
          ...(editionName ? { editionName } : {}),
          ...(matchedIsbn ? { isbn: matchedIsbn } : {}),
          ...(publisher ? { publisher } : {}),
          ...(publishYear !== undefined ? { publishYear } : {}),
          ...(pages !== undefined ? { pages } : {}),
          ...(genre ? { genre } : {}),
          ...(series ? { series } : {}),
          ...(dimensions ? { dimensions } : {}),
          cover,
        })
      }
      return matches
    },

    async fetchCover(match, options) {
      if (match.cover.permission === 'restricted') {
        return {
          permission: 'restricted',
          attribution: match.cover.attribution,
          reason: match.cover.reason ?? 'Cover artwork is restricted.',
        }
      }
      if (match.cover.permission !== 'permitted' || !match.cover.url) {
        return {
          permission: 'missing',
          attribution: match.cover.attribution,
          reason: match.cover.reason ?? 'No cover artwork was provided for this match.',
        }
      }
      const response = await fetchImpl(match.cover.url, { signal: options?.signal })
      if (response.status === 401 || response.status === 403) {
        return {
          permission: 'restricted',
          attribution: match.cover.attribution,
          reason: 'Cover artwork access was refused by the provider.',
        }
      }
      if (!response.ok) {
        return {
          permission: 'missing',
          attribution: match.cover.attribution,
          reason: `Cover artwork was unavailable (HTTP ${response.status}).`,
        }
      }
      const rawBlob = await response.blob()
      const { blob, squareArt } = await normalizeAndValidateCoverBlob(rawBlob)
      return {
        permission: 'permitted',
        attribution: match.cover.attribution,
        url: match.cover.url,
        blob,
        squareArt: Boolean(squareArt || match.cover.squareArt || match.format === 'Audiobook'),
      }
    },
  }
}

export async function fetchCoverForMatch(
  match: EnrichmentMatch,
  options: { provider?: EnrichmentProvider; signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<EnrichmentMatch> {
  if (match.cover.permission === 'restricted') {
    return {
      ...match,
      cover: {
        permission: 'restricted',
        attribution: match.cover.attribution,
        reason: match.cover.reason ?? 'Cover artwork is restricted by the provider.',
      },
    }
  }
  if (match.cover.permission === 'missing') return match
  if (match.cover.blob) {
    try {
      const { blob, squareArt } = await normalizeAndValidateCoverBlob(match.cover.blob)
      return {
        ...match,
        cover: {
          ...match.cover,
          blob,
          squareArt: Boolean(squareArt || match.cover.squareArt || match.format === 'Audiobook'),
        },
      }
    } catch {
      return {
        ...match,
        cover: {
          permission: 'missing',
          attribution: match.cover.attribution,
          reason: 'Provider cover artwork could not be decoded. The generated binding remains usable.',
        },
      }
    }
  }
  if (!options.provider?.fetchCover || !match.cover.url) {
    return {
      ...match,
      cover: {
        permission: 'missing',
        attribution: match.cover.attribution,
        reason: 'Cover artwork was unavailable. The generated binding remains usable.',
      },
    }
  }

  const timeoutMs = options.timeoutMs ?? defaultTimeoutMs
  try {
    const resolvedCover = await withTimeout(timeoutMs, options.signal, signal =>
      options.provider!.fetchCover!(match, { signal, timeoutMs }),
    )
    if (resolvedCover.permission === 'permitted' && resolvedCover.blob) {
      const { blob, squareArt } = await normalizeAndValidateCoverBlob(resolvedCover.blob)
      return {
        ...match,
        cover: {
          ...resolvedCover,
          blob,
          squareArt: Boolean(squareArt || resolvedCover.squareArt || match.format === 'Audiobook'),
        },
      }
    }
    if (resolvedCover.permission === 'restricted') {
      return {
        ...match,
        cover: {
          permission: 'restricted',
          attribution: resolvedCover.attribution,
          reason: resolvedCover.reason ?? 'Cover artwork is restricted by the provider.',
        },
      }
    }
    return {
      ...match,
      cover: {
        permission: 'missing',
        attribution: resolvedCover.attribution,
        reason: resolvedCover.reason ?? 'Cover artwork is unavailable. The generated binding remains usable.',
      },
    }
  } catch (error) {
    if (options.signal?.aborted) throw error
    return {
      ...match,
      cover: {
        permission: 'missing',
        attribution: match.cover.attribution,
        reason: 'Cover artwork could not be downloaded. The generated binding remains usable.',
      },
    }
  }
}

export async function lookupEditionEnrichment(
  query: EnrichmentQuery,
  options: {
    consent: boolean
    provider?: EnrichmentProvider
    signal?: AbortSignal
    timeoutMs?: number
  },
): Promise<{ provider: EnrichmentProvider; matches: EnrichmentMatch[] }> {
  const title = query.title.trim()
  if (!title) {
    throw new EnrichmentError('error', 'Enter a title before looking up edition details.')
  }
  if (options.consent !== true) {
    throw new EnrichmentError(
      'consent-required',
      `Reader consent is required before sending “${title}” to an external metadata provider.`,
    )
  }

  const provider = options.provider ?? createOpenLibraryProvider()
  const timeoutMs = options.timeoutMs ?? defaultTimeoutMs
  const cleanQuery: EnrichmentQuery = {
    title,
    author: query.author.trim(),
    ...(normalizeIsbn(query.isbn) ? { isbn: normalizeIsbn(query.isbn) } : {}),
    ...(query.format ? { format: query.format } : {}),
  }

  let matches: EnrichmentMatch[]
  try {
    matches = await withTimeout(timeoutMs, options.signal, signal =>
      provider.search(cleanQuery, { signal, timeoutMs }),
    )
  } catch (error) {
    if (options.signal?.aborted) throw error
    throw classifyFailure(error, provider.name)
  }

  if (!matches.length) {
    throw new EnrichmentError(
      'no-match',
      `No matching edition was found on ${provider.name} for “${title}”. ${intactFallbackNote}`,
    )
  }

  const firstWithCover = await fetchCoverForMatch(matches[0], {
    provider,
    signal: options.signal,
    timeoutMs,
  })
  return {
    provider,
    matches: [firstWithCover, ...matches.slice(1)],
  }
}

export function existingIsbnForWork(work: CompletedBook, volumeBookId?: string, editionId?: string): string | undefined {
  // With a copy in hand, never borrow a sibling copy's enriched ISBN.
  const entries = volumeBookId
    ? [work.bindings?.[volumeBindingKey(work.id, volumeBookId)]]
    : Object.values(work.bindings ?? {})
  for (const entry of entries) {
    if (entry?.enrichment?.isbn) return entry.enrichment.isbn
  }
  let reads = historyOf(work).reads
  if (volumeBookId && editionId) {
    const forEdition = (read: (typeof reads)[number]) => Number(read.editionIds.includes(editionId))
    reads = [...reads].sort((a, b) => forEdition(b) - forEdition(a))
  }
  for (const read of reads) {
    for (const record of evidence(read)) {
      const candidate = normalizeIsbn(record.goodreads?.isbn13 ?? record.goodreads?.isbn)
      if (candidate) return candidate
    }
  }
  return undefined
}

export function buildEnrichmentProposal({
  work,
  volumeBookId,
  edition,
  match,
  isExtraOrSplitPart,
}: {
  work: CompletedBook
  volumeBookId: string
  edition?: Edition
  match: EnrichmentMatch
  isExtraOrSplitPart?: boolean
}): EnrichmentProposal {
  const key = volumeBindingKey(work.id, volumeBookId)
  const savedEntry = work.bindings?.[key]
  const existingEnrichment = savedEntry?.enrichment
  const existingBinding = savedEntry?.binding
  const recorded = savedEntry?.recordedDimensions ? { ...savedEntry.recordedDimensions } : undefined
  const isPrimaryEditable = volumeBookId === work.id && !isExtraOrSplitPart && !work.display?.omnibus?.split
  const reads = historyOf(work).reads
  const existingReadPages = reads.find(read => read.pages?.amount)?.pages?.amount
  const importedIsbn = existingIsbnForWork(work, volumeBookId, edition?.id)

  const fields: EnrichmentFieldComparison[] = []
  const pushField = (
    fieldKey: EnrichmentFieldKey,
    label: string,
    currentRaw: string | undefined,
    proposedRaw: string | undefined,
    options?: { alwaysOverride?: boolean; note?: string },
  ) => {
    if (!proposedRaw) return
    const current = currentRaw?.trim() ?? ''
    const proposed = proposedRaw.trim()
    const same = current === proposed
    const hasReaderOverride = options?.alwaysOverride ? !same : Boolean(current) && !same
    fields.push({
      key: fieldKey,
      label,
      currentLabel: current || 'Not recorded',
      proposedLabel: proposed,
      hasReaderOverride,
      same,
      defaultSelected: !same && !hasReaderOverride && !options?.alwaysOverride,
      ...(options?.note ? { note: options.note } : {}),
    })
  }

  if (isPrimaryEditable) {
    pushField('title', 'Title', work.title, match.title, { alwaysOverride: true })
    pushField('author', 'Author', work.author, match.author, { alwaysOverride: true })
  }
  pushField('editionName', 'Edition', edition?.name ?? '', match.editionName)
  pushField('isbn', 'ISBN', existingEnrichment?.isbn ?? importedIsbn, match.isbn)
  pushField('publisher', 'Publisher', existingEnrichment?.publisher, match.publisher)
  pushField(
    'publishYear',
    'Publish year',
    existingEnrichment?.publishYear !== undefined ? String(existingEnrichment.publishYear) : undefined,
    match.publishYear !== undefined ? String(match.publishYear) : undefined,
  )
  const currentPages = existingEnrichment?.pages ?? existingReadPages
  pushField(
    'pages',
    'Page count',
    currentPages !== undefined ? String(currentPages) : undefined,
    match.pages !== undefined ? String(match.pages) : undefined,
    existingReadPages !== undefined
      ? { note: 'Recorded reading-log pages remain untouched; saves edition reference count only.' }
      : undefined,
  )
  if (isPrimaryEditable) {
    pushField('genre', 'Genre', work.genre, match.genre)
    pushField('series', 'Series', work.series, match.series)
  }
  if (match.dimensions) {
    pushField(
      'recordedDimensions',
      'Catalog size',
      recorded ? formatDimensions(recorded) : undefined,
      formatDimensions(match.dimensions),
      { note: 'Updates catalog reference size only; placed shelf dimensions stay fixed until you resize.' },
    )
  }

  const coverHasReaderOverride = Boolean(existingBinding?.coverImage)
  let coverStatus: EnrichmentProposal['coverStatus']
  let coverDefaultSelected = false
  let coverNote: string
  if (match.cover.permission === 'permitted' && match.cover.blob) {
    coverStatus = 'available'
    coverDefaultSelected = !coverHasReaderOverride
    coverNote = coverHasReaderOverride
      ? 'You already set custom cover artwork; keep it unchecked to preserve your artwork. Your spine and binding style stay intact.'
      : 'Permitted cover artwork will be applied while keeping your generated spine and binding choices intact.'
  } else if (match.cover.permission === 'restricted') {
    coverStatus = 'restricted'
    coverNote = match.cover.reason ?? 'Cover artwork is restricted by the provider; your original or generated binding stays usable.'
  } else {
    coverStatus = 'missing'
    coverNote = match.cover.reason ?? 'No cover artwork was available from the provider; your original or generated binding stays usable.'
  }

  return {
    match,
    fields,
    coverStatus,
    coverHasReaderOverride,
    coverDefaultSelected,
    coverNote,
  }
}

export function validateEditionEnrichment(enrichment: unknown) {
  if (!enrichment || typeof enrichment !== 'object' || Array.isArray(enrichment)) {
    throw new ReadingError('Invalid edition enrichment record.')
  }
  const value = enrichment as EditionEnrichment
  if (typeof value.provider !== 'string' || !value.provider.trim() ||
      typeof value.recordId !== 'string' || !value.recordId.trim() ||
      typeof value.matchedTitle !== 'string' || !value.matchedTitle.trim() ||
      typeof value.matchedAuthor !== 'string' || !value.matchedAuthor.trim() ||
      typeof value.enrichedAt !== 'string' || Number.isNaN(Date.parse(value.enrichedAt))) {
    throw new ReadingError('Invalid edition enrichment provenance.')
  }
  if (value.sourceUrl !== undefined) {
    if (typeof value.sourceUrl !== 'string' || !/^https?:\/\//i.test(value.sourceUrl)) {
      throw new ReadingError('Invalid edition enrichment source URL.')
    }
  }
  if (value.isbn !== undefined && !normalizeIsbn(value.isbn)) {
    throw new ReadingError('Invalid enriched ISBN.')
  }
  if (value.publisher !== undefined && (typeof value.publisher !== 'string' || !value.publisher.trim())) {
    throw new ReadingError('Invalid enriched publisher.')
  }
  if (value.publishYear !== undefined && (
    typeof value.publishYear !== 'number' || !Number.isInteger(value.publishYear) ||
    value.publishYear < 1000 || value.publishYear > 2100
  )) {
    throw new ReadingError('Invalid enriched publish year.')
  }
  if (value.pages !== undefined && (
    typeof value.pages !== 'number' || !Number.isInteger(value.pages) ||
    value.pages < 1 || value.pages > 20000
  )) {
    throw new ReadingError('Invalid enriched page count.')
  }
  if (!Array.isArray(value.appliedFields) || !value.appliedFields.length ||
      new Set(value.appliedFields).size !== value.appliedFields.length ||
      value.appliedFields.some(field => !fieldKeySet.has(field))) {
    throw new ReadingError('Invalid enriched field list.')
  }
  if (!artworkStatusSet.has(value.artworkStatus)) {
    throw new ReadingError('Invalid enrichment artwork status.')
  }
}
