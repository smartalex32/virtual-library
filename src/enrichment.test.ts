import { expect, test, vi } from 'vitest'
import type { CompletedBook } from './catalog'
import {
  buildEnrichmentProposal,
  createOpenLibraryProvider,
  EnrichmentError,
  existingIsbnForWork,
  fetchCoverForMatch,
  lookupEditionEnrichment,
  normalizeIsbn,
  validateEditionEnrichment,
  type EnrichmentMatch,
  type EnrichmentProvider,
} from './enrichment'

const pngBytes = Uint8Array.from(
  Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'),
)
const samplePng = () => new Blob([pngBytes], { type: 'image/png' })

function makeBook(overrides: Partial<CompletedBook> = {}): CompletedBook {
  return {
    id: '11111111-2222-4333-8444-555555555555',
    title: 'Dune',
    author: 'Frank Herbert',
    completed: true,
    completionDate: null,
    edition: null,
    isbn: null,
    cover: null,
    ...overrides,
  }
}

test('lookupEditionEnrichment requires explicit reader consent before contacting any provider', async () => {
  const search = vi.fn(async () => [])
  const provider: EnrichmentProvider = {
    name: 'Open Library',
    host: 'openlibrary.org',
    search,
  }

  await expect(
    lookupEditionEnrichment({ title: 'Dune', author: 'Frank Herbert' }, { consent: false, provider }),
  ).rejects.toMatchObject({
    name: 'Error',
    kind: 'consent-required',
  })
  expect(search).not.toHaveBeenCalled()
})

test('createOpenLibraryProvider parses search matches, validates permitted covers, and degrades missing covers cleanly', async () => {
  const coverBlob = samplePng()
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.startsWith('https://openlibrary.org/search.json')) {
      expect(url).toContain('title=Dune')
      expect(url).toContain('author=Frank+Herbert')
      return new Response(JSON.stringify({
        docs: [
          {
            key: '/works/OL893415W',
            title: 'Dune',
            author_name: ['Frank Herbert'],
            edition_key: ['OL7353617M'],
            isbn: ['0441172717', '9780441172719'],
            publisher: ['Ace Books'],
            first_publish_year: 1965,
            number_of_pages_median: 688,
            cover_i: 8231856,
            subject: ['Science fiction'],
            series: ['Dune Chronicles'],
          },
          {
            key: '/works/OL893415W',
            title: 'Dune (Deluxe)',
            author_name: ['Frank Herbert'],
            edition_key: ['OL999999M'],
            cover_i: 4040404,
          },
        ],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }
    if (url.includes('8231856')) {
      return new Response(coverBlob, { status: 200, headers: { 'Content-Type': 'image/png' } })
    }
    return new Response(null, { status: 404 })
  }) as unknown as typeof fetch

  const provider = createOpenLibraryProvider(fetchMock)
  const { matches } = await lookupEditionEnrichment(
    { title: 'Dune', author: 'Frank Herbert' },
    { consent: true, provider },
  )

  expect(matches).toHaveLength(2)
  expect(matches[0]).toMatchObject({
    id: 'OL7353617M',
    source: 'Open Library',
    sourceHost: 'openlibrary.org',
    sourceUrl: 'https://openlibrary.org/books/OL7353617M',
    title: 'Dune',
    author: 'Frank Herbert',
    editionName: 'Ace Books (1965)',
    isbn: '9780441172719',
    publisher: 'Ace Books',
    publishYear: 1965,
    pages: 688,
    genre: 'Science fiction',
    series: 'Dune Chronicles',
    dimensions: { thickness: 41, height: 235, depth: 160 },
  })
  expect(matches[0].cover.permission).toBe('permitted')
  expect(matches[0].cover.blob).toBeInstanceOf(Blob)

  // Missing cover on second candidate degrades only cover permission without throwing.
  const second = await fetchCoverForMatch(matches[1], { provider })
  expect(second.cover.permission).toBe('missing')
  expect(second.cover.blob).toBeUndefined()
})

test('lookupEditionEnrichment handles HTTP 403 refusal, timeouts, offline errors, no-match, and restricted cover art', async () => {
  const refusedProvider = createOpenLibraryProvider((async () =>
    new Response('Forbidden', { status: 403 })) as unknown as typeof fetch)
  await expect(
    lookupEditionEnrichment({ title: 'Dune', author: 'Frank Herbert' }, { consent: true, provider: refusedProvider }),
  ).rejects.toMatchObject({ kind: 'refused' })

  const offlineProvider = createOpenLibraryProvider((async () => {
    throw new TypeError('Failed to fetch')
  }) as unknown as typeof fetch)
  await expect(
    lookupEditionEnrichment({ title: 'Dune', author: 'Frank Herbert' }, { consent: true, provider: offlineProvider }),
  ).rejects.toMatchObject({ kind: 'offline' })

  const timeoutProvider: EnrichmentProvider = {
    name: 'Open Library',
    host: 'openlibrary.org',
    search: (_query, opts) => new Promise((_, reject) => {
      opts?.signal?.addEventListener('abort', () => reject(new DOMException('Timed out', 'AbortError')))
    }),
  }
  await expect(
    lookupEditionEnrichment(
      { title: 'Dune', author: 'Frank Herbert' },
      { consent: true, provider: timeoutProvider, timeoutMs: 25 },
    ),
  ).rejects.toBeInstanceOf(EnrichmentError)
  await expect(
    lookupEditionEnrichment(
      { title: 'Dune', author: 'Frank Herbert' },
      { consent: true, provider: timeoutProvider, timeoutMs: 25 },
    ),
  ).rejects.toMatchObject({ kind: 'timeout' })

  const noMatchProvider = createOpenLibraryProvider((async () =>
    new Response(JSON.stringify({ docs: [] }), { status: 200 })) as unknown as typeof fetch)
  await expect(
    lookupEditionEnrichment({ title: 'Unknown Rare Book', author: 'Anon' }, { consent: true, provider: noMatchProvider }),
  ).rejects.toMatchObject({ kind: 'no-match' })

  const restrictedFetch = vi.fn(async () => new Response(JSON.stringify({
    docs: [{
      key: '/works/OL1W',
      title: 'Dune',
      author_name: ['Frank Herbert'],
      edition_key: ['OL1M'],
      cover_permission: 'restricted',
      cover_i: 123,
    }],
  }), { status: 200 })) as unknown as typeof fetch
  const restrictedResult = await lookupEditionEnrichment(
    { title: 'Dune', author: 'Frank Herbert' },
    { consent: true, provider: createOpenLibraryProvider(restrictedFetch) },
  )
  expect(restrictedResult.matches[0].cover.permission).toBe('restricted')
  expect(restrictedResult.matches[0].cover.blob).toBeUndefined()
  expect(restrictedFetch).toHaveBeenCalledTimes(1)
})

test('buildEnrichmentProposal preselects blank fields and keeps reader overrides and custom cover artwork unchecked', () => {
  const customCover = samplePng()
  const book = makeBook({
    title: 'Dune — My Shelf Copy',
    genre: 'Classic Sci-Fi',
    readingHistory: {
      editions: [{ id: 'ed1', format: 'Print', name: '1990 Collector Hardcover' }],
      reads: [{ id: 'r1', editionIds: ['ed1'], started: null, finished: '2024-04-01' }],
    },
    bindings: {
      primary: {
        binding: { palette: 'oxblood', coverImage: customCover },
        recordedDimensions: { thickness: 35, height: 220, depth: 150 },
      },
    },
  })

  const match: EnrichmentMatch = {
    id: 'OL7353617M',
    source: 'Open Library',
    sourceHost: 'openlibrary.org',
    title: 'Dune',
    author: 'Frank Herbert',
    editionName: 'Ace Books (1965)',
    isbn: '9780441172719',
    publisher: 'Ace Books',
    publishYear: 1965,
    pages: 688,
    genre: 'Science fiction',
    series: 'Dune Chronicles',
    dimensions: { thickness: 41, height: 235, depth: 160 },
    cover: {
      permission: 'permitted',
      attribution: 'Open Library Covers',
      blob: samplePng(),
    },
  }

  const proposal = buildEnrichmentProposal({
    work: book,
    volumeBookId: book.id,
    edition: book.readingHistory!.editions[0],
    match,
  })

  const byKey = new Map(proposal.fields.map(field => [field.key, field]))
  expect(byKey.get('title')).toMatchObject({ hasReaderOverride: true, defaultSelected: false, same: false })
  expect(byKey.get('author')).toMatchObject({ same: true, defaultSelected: false })
  expect(byKey.get('editionName')).toMatchObject({ hasReaderOverride: true, defaultSelected: false })
  expect(byKey.get('genre')).toMatchObject({ hasReaderOverride: true, defaultSelected: false })
  expect(byKey.get('recordedDimensions')).toMatchObject({ hasReaderOverride: true, defaultSelected: false })
  expect(byKey.get('isbn')).toMatchObject({ hasReaderOverride: false, defaultSelected: true })
  expect(byKey.get('publisher')).toMatchObject({ hasReaderOverride: false, defaultSelected: true })
  expect(byKey.get('publishYear')).toMatchObject({ hasReaderOverride: false, defaultSelected: true })
  expect(byKey.get('pages')).toMatchObject({ hasReaderOverride: false, defaultSelected: true })
  expect(byKey.get('series')).toMatchObject({ hasReaderOverride: false, defaultSelected: true })
  expect(proposal.coverStatus).toBe('available')
  expect(proposal.coverHasReaderOverride).toBe(true)
  expect(proposal.coverDefaultSelected).toBe(false)
})

test('normalizeIsbn and validateEditionEnrichment reject malformed values', () => {
  expect(normalizeIsbn('978-0-441-17271-9')).toBe('9780441172719')
  expect(normalizeIsbn('044117271x')).toBe('044117271X')
  expect(normalizeIsbn('not-an-isbn')).toBeUndefined()

  expect(() => validateEditionEnrichment({
    provider: 'Open Library',
    recordId: 'OL7353617M',
    matchedTitle: 'Dune',
    matchedAuthor: 'Frank Herbert',
    enrichedAt: '2026-12-15T12:00:00.000Z',
    isbn: '9780441172719',
    appliedFields: ['isbn'],
    artworkStatus: 'unchanged',
  })).not.toThrow()

  expect(() => validateEditionEnrichment({
    provider: 'Open Library',
    recordId: 'OL7353617M',
    matchedTitle: 'Dune',
    matchedAuthor: 'Frank Herbert',
    enrichedAt: '2026-12-15T12:00:00.000Z',
    appliedFields: [],
    artworkStatus: 'unchanged',
  })).toThrow()

  expect(() => validateEditionEnrichment({
    provider: 'Open Library',
    recordId: 'OL7353617M',
    matchedTitle: 'Dune',
    matchedAuthor: 'Frank Herbert',
    enrichedAt: '2026-12-15T12:00:00.000Z',
    sourceUrl: 'javascript:alert(1)',
    appliedFields: ['isbn'],
    artworkStatus: 'unchanged',
  })).toThrow()
})

test('fetchCoverForMatch normalizes octet-stream PNG headers and degrades corrupt image bytes cleanly', async () => {
  const validFetch = vi.fn(async () =>
    new Response(pngBytes, { status: 200, headers: { 'Content-Type': 'application/octet-stream' } })) as unknown as typeof fetch
  const validProvider = createOpenLibraryProvider(validFetch)

  const validMatch: EnrichmentMatch = {
    id: 'OL7353617M',
    source: 'Open Library',
    sourceHost: 'openlibrary.org',
    title: 'Dune',
    author: 'Frank Herbert',
    cover: {
      permission: 'permitted',
      attribution: 'Open Library Covers',
      url: 'https://covers.openlibrary.org/b/id/8231856-L.jpg?default=false',
    },
  }

  const resolvedValid = await fetchCoverForMatch(validMatch, { provider: validProvider })
  expect(resolvedValid.cover.permission).toBe('permitted')
  expect(resolvedValid.cover.blob?.type).toBe('image/png')

  const corruptFetch = vi.fn(async () =>
    new Response(new Uint8Array([1, 2, 3, 4]), { status: 200, headers: { 'Content-Type': 'image/png' } })) as unknown as typeof fetch
  const corruptProvider = createOpenLibraryProvider(corruptFetch)

  const resolvedCorrupt = await fetchCoverForMatch(validMatch, { provider: corruptProvider })
  expect(resolvedCorrupt.cover.permission).toBe('missing')
  expect(resolvedCorrupt.cover.blob).toBeUndefined()
})

test('buildEnrichmentProposal prefers existing enriched page count over reading-log pages for comparison', () => {
  const book = makeBook({
    readingHistory: {
      editions: [{ id: 'ed1', format: 'Print', name: 'Ace Books (1965)' }],
      reads: [{ id: 'r1', editionIds: ['ed1'], started: null, finished: '2024-04-01', pages: { amount: 520, estimated: false } }],
    },
    bindings: {
      primary: {
        enrichment: {
          provider: 'Open Library',
          recordId: 'OL7353617M',
          matchedTitle: 'Dune',
          matchedAuthor: 'Frank Herbert',
          enrichedAt: '2026-12-15T12:00:00.000Z',
          pages: 688,
          appliedFields: ['pages'],
          artworkStatus: 'unchanged',
        },
      },
    },
  })

  const proposal = buildEnrichmentProposal({
    work: book,
    volumeBookId: book.id,
    edition: book.readingHistory!.editions[0],
    match: {
      id: 'OL7353617M',
      source: 'Open Library',
      sourceHost: 'openlibrary.org',
      title: 'Dune',
      author: 'Frank Herbert',
      pages: 688,
      cover: { permission: 'missing', attribution: 'Open Library' },
    },
  })

  const pagesField = proposal.fields.find(field => field.key === 'pages')
  expect(pagesField).toMatchObject({
    currentLabel: '688',
    proposedLabel: '688',
    same: true,
    defaultSelected: false,
  })
  expect(pagesField?.note).toMatch(/reading-log pages remain untouched/i)
})

test('an extra copy never borrows the primary copy enriched ISBN', () => {
  const extraBookId = '11111111-2222-4333-8444-555555555555:copy-2'
  const extraEdition = { id: 'ed2', format: 'Print' as const, name: 'Second copy' }
  const book = makeBook({
    readingHistory: {
      editions: [{ id: 'ed1', format: 'Print', name: 'First copy' }, extraEdition],
      reads: [{ id: 'r1', editionIds: ['ed1'], started: null, finished: '2024-04-01' }],
    },
    bindings: {
      primary: {
        enrichment: {
          provider: 'Open Library',
          recordId: 'OL1M',
          matchedTitle: 'Dune',
          matchedAuthor: 'Frank Herbert',
          enrichedAt: '2026-12-15T12:00:00.000Z',
          isbn: '9780441172719',
          appliedFields: ['isbn'],
          artworkStatus: 'unchanged',
        },
      },
    },
  })

  expect(existingIsbnForWork(book, extraBookId, extraEdition.id)).toBeUndefined()
  expect(existingIsbnForWork(book, book.id, 'ed1')).toBe('9780441172719')
  expect(existingIsbnForWork(book)).toBe('9780441172719')

  const proposal = buildEnrichmentProposal({
    work: book,
    volumeBookId: extraBookId,
    edition: extraEdition,
    isExtraOrSplitPart: true,
    match: {
      id: 'OL2M',
      source: 'Open Library',
      sourceHost: 'openlibrary.org',
      title: 'Dune',
      author: 'Frank Herbert',
      isbn: '9780593099322',
      cover: { permission: 'missing', attribution: 'Open Library' },
    },
  })
  expect(proposal.fields.find(field => field.key === 'isbn')).toMatchObject({
    currentLabel: 'Not recorded',
    hasReaderOverride: false,
    defaultSelected: true,
  })
})
