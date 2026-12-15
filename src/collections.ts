import type { CatalogBook, GuestLibrary } from './catalog'
import { completedEditions } from './display'
import { tagKey } from './journal'
import { formats, historyOf, overallRating, ReadingError, type Edition } from './reading'

export type CollectionStatus = 'completed' | 'unfinished'

export type CollectionCriteria = {
  genre?: string
  author?: string
  series?: string
  format?: Edition['format']
  minRating?: number
  favorite?: true
  tag?: string
  status?: CollectionStatus
}

export type ManualCollection = {
  id: string
  kind: 'manual'
  name: string
  workIds: string[]
}

export type SmartCollection = {
  id: string
  kind: 'smart'
  name: string
  criteria: CollectionCriteria
  excludedWorkIds?: string[]
}

export type ReaderCollection = ManualCollection | SmartCollection

const criteriaKeys = new Set<keyof CollectionCriteria>([
  'genre', 'author', 'series', 'format', 'minRating', 'favorite', 'tag', 'status',
])
const stringCriteriaKeys = ['genre', 'author', 'series', 'tag'] as const
const collator = new Intl.Collator(undefined, { numeric: true })

export function collectionKey(value: string) {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toUpperCase()
}

export function normalizeCriteria(draft: CollectionCriteria): CollectionCriteria {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) {
    throw new ReadingError('Invalid filter rules.')
  }
  const normalized: CollectionCriteria = {}

  for (const key of stringCriteriaKeys) {
    const raw = draft[key]
    if (raw === undefined) continue
    if (typeof raw !== 'string') throw new ReadingError('Invalid filter rule text.')
    const trimmed = raw.trim()
    if (!trimmed) continue
    if (key === 'tag' && trimmed.includes(',')) {
      throw new ReadingError('Enter a single tag without commas.')
    }
    normalized[key] = trimmed
  }

  if (draft.format !== undefined) {
    if (!formats.includes(draft.format)) throw new ReadingError('Choose a valid format.')
    normalized.format = draft.format
  }

  if (draft.minRating !== undefined) {
    const { minRating } = draft
    if (typeof minRating !== 'number' || !Number.isFinite(minRating) ||
        minRating < 0 || minRating > 5 || !Number.isInteger(minRating * 4)) {
      throw new ReadingError('Choose a minimum rating from 0 to 5 in quarter stars.')
    }
    normalized.minRating = minRating
  }

  if (draft.favorite !== undefined) {
    if (typeof draft.favorite !== 'boolean') throw new ReadingError('Invalid favorite filter.')
    if (draft.favorite) normalized.favorite = true
  }

  if (draft.status !== undefined) {
    if (draft.status !== 'completed' && draft.status !== 'unfinished') {
      throw new ReadingError('Choose a valid reading status.')
    }
    normalized.status = draft.status
  }

  if (!Object.keys(normalized).length) {
    throw new ReadingError('Choose at least one rule for a saved filter.')
  }
  return normalized
}

function validateUniqueWorkRefs(ids: string[], validWorkIds: Set<string>, message: string) {
  if (!Array.isArray(ids)) throw new ReadingError(message)
  const seen = new Set<string>()
  for (const id of ids) {
    if (typeof id !== 'string' || !validWorkIds.has(id) || seen.has(id)) {
      throw new ReadingError(message)
    }
    seen.add(id)
  }
}

export function validateCollections(collections: ReaderCollection[] | undefined, validWorkIds: Set<string>) {
  if (collections === undefined) return
  if (!Array.isArray(collections) || !collections.length) {
    throw new ReadingError('Invalid collections.')
  }

  const ids = new Set<string>()
  const names = new Set<string>()
  for (const collection of collections) {
    if (!collection || typeof collection !== 'object' ||
        typeof collection.id !== 'string' || !collection.id.trim() || collection.id.trim() !== collection.id ||
        ids.has(collection.id) ||
        typeof collection.name !== 'string' || !collection.name.trim() || collection.name.trim() !== collection.name) {
      throw new ReadingError('Invalid collection.')
    }
    const key = collectionKey(collection.name)
    if (names.has(key)) {
      throw new ReadingError('Choose a distinct name for each collection.')
    }
    ids.add(collection.id)
    names.add(key)

    if (collection.kind === 'manual') {
      if ('criteria' in collection || 'excludedWorkIds' in collection) {
        throw new ReadingError('Invalid manual collection.')
      }
      validateUniqueWorkRefs(collection.workIds, validWorkIds, 'Manual collection references an unknown book.')
    } else if (collection.kind === 'smart') {
      if ('workIds' in collection || !collection.criteria ||
          typeof collection.criteria !== 'object' || Array.isArray(collection.criteria)) {
        throw new ReadingError('Invalid saved filter.')
      }
      const keys = Object.keys(collection.criteria) as (keyof CollectionCriteria)[]
      if (keys.some(k => !criteriaKeys.has(k))) {
        throw new ReadingError('Invalid saved filter rule.')
      }
      for (const key of stringCriteriaKeys) {
        const value = collection.criteria[key]
        if (value !== undefined && (typeof value !== 'string' || !value || value.trim() !== value)) {
          throw new ReadingError('Invalid saved filter rule text.')
        }
      }
      if ('favorite' in collection.criteria && collection.criteria.favorite !== true) {
        throw new ReadingError('Invalid favorite filter.')
      }
      const normalized = normalizeCriteria(collection.criteria)
      if (Object.keys(normalized).length !== keys.length) {
        throw new ReadingError('Invalid saved filter rule.')
      }
      if (collection.excludedWorkIds !== undefined) {
        if (!Array.isArray(collection.excludedWorkIds) || !collection.excludedWorkIds.length) {
          throw new ReadingError('Invalid excluded books.')
        }
        validateUniqueWorkRefs(
          collection.excludedWorkIds,
          validWorkIds,
          'Saved filter exclusion references an unknown book.',
        )
      }
    } else {
      throw new ReadingError('Invalid collection kind.')
    }
  }
}

function pruneWorkRefs(ids: string[], validWorkIds: Set<string>) {
  const seen = new Set<string>()
  const kept: string[] = []
  for (const id of ids) {
    if (validWorkIds.has(id) && !seen.has(id)) {
      seen.add(id)
      kept.push(id)
    }
  }
  return kept
}

export function normalizeCollections(
  collections: ReaderCollection[] | undefined,
  validWorkIds: Set<string>,
): ReaderCollection[] | undefined {
  if (!collections?.length) return undefined
  return collections.map(collection => {
    if (collection.kind === 'manual') {
      return { ...collection, workIds: pruneWorkRefs(collection.workIds, validWorkIds) }
    }
    const excluded = collection.excludedWorkIds ? pruneWorkRefs(collection.excludedWorkIds, validWorkIds) : []
    const { excludedWorkIds: _, ...rest } = collection
    return excluded.length ? { ...rest, excludedWorkIds: excluded } : rest
  })
}

export function sameCollections(
  a: ReaderCollection[] | undefined,
  b: ReaderCollection[] | undefined,
): boolean {
  return JSON.stringify(a ?? []) === JSON.stringify(b ?? [])
}

export function allWorks(library: Pick<GuestLibrary, 'books' | 'unfinished'>): CatalogBook[] {
  return [...library.books, ...(library.unfinished ?? [])]
}

export function matchesCriteria(book: CatalogBook, criteria: CollectionCriteria): boolean {
  if (criteria.status === 'completed' && !book.completed) return false
  if (criteria.status === 'unfinished' && book.completed) return false
  if (criteria.favorite && !book.favorite) return false
  if (criteria.author && collectionKey(book.author) !== collectionKey(criteria.author)) return false
  if (criteria.genre && (!book.completed || !book.genre || collectionKey(book.genre) !== collectionKey(criteria.genre))) {
    return false
  }
  if (criteria.series && (!book.completed || !book.series || collectionKey(book.series) !== collectionKey(criteria.series))) {
    return false
  }
  if (criteria.format) {
    if (!book.completed) return false
    const used = new Set<Edition['format']>(completedEditions(book).map(edition => edition.format))
    if (historyOf(book).reads.some(read => read.audioMinutes)) used.add('Audiobook')
    if (!used.has(criteria.format)) return false
  }
  if (criteria.minRating !== undefined) {
    if (!book.completed) return false
    const score = overallRating(historyOf(book))
    if (score === null || score < criteria.minRating) return false
  }
  if (criteria.tag) {
    const target = tagKey(criteria.tag)
    const hasTag = (book.journal ?? []).some(
      entry => !entry.deletedAt && (entry.tags ?? []).some(tag => tagKey(tag) === target),
    )
    if (!hasTag) return false
  }
  return true
}

export function collectionMembers(
  collection: ReaderCollection,
  library: Pick<GuestLibrary, 'books' | 'unfinished'>,
): CatalogBook[] {
  const works = allWorks(library)
  if (collection.kind === 'manual') {
    const byId = new Map(works.map(book => [book.id, book]))
    return collection.workIds.flatMap(id => {
      const book = byId.get(id)
      return book ? [book] : []
    })
  }
  const excluded = new Set(collection.excludedWorkIds)
  return works.filter(book => matchesCriteria(book, collection.criteria) && !excluded.has(book.id))
}

export function excludedWorks(
  collection: SmartCollection,
  library: Pick<GuestLibrary, 'books' | 'unfinished'>,
): CatalogBook[] {
  if (!collection.excludedWorkIds?.length) return []
  const byId = new Map(allWorks(library).map(book => [book.id, book]))
  return collection.excludedWorkIds.flatMap(id => {
    const book = byId.get(id)
    return book ? [book] : []
  })
}

export function collectionsForWork(
  library: Pick<GuestLibrary, 'books' | 'unfinished' | 'collections'>,
  workId: string,
): ReaderCollection[] {
  const book = allWorks(library).find(item => item.id === workId)
  if (!book || !library.collections?.length) return []
  return library.collections.filter(collection =>
    collection.kind === 'manual'
      ? collection.workIds.includes(workId)
      : matchesCriteria(book, collection.criteria) && !collection.excludedWorkIds?.includes(workId),
  )
}

export function describeCriteria(criteria: CollectionCriteria): string {
  const parts: string[] = []
  if (criteria.genre) parts.push(`Genre: ${criteria.genre}`)
  if (criteria.author) parts.push(`Author: ${criteria.author}`)
  if (criteria.series) parts.push(`Series: ${criteria.series}`)
  if (criteria.format) parts.push(`Format: ${criteria.format}`)
  if (criteria.minRating !== undefined) parts.push(`Rating ≥ ${criteria.minRating} / 5`)
  if (criteria.favorite) parts.push('Favorites')
  if (criteria.tag) parts.push(`Tag: ${criteria.tag}`)
  if (criteria.status) parts.push(criteria.status === 'completed' ? 'Completed only' : 'Unfinished only')
  return parts.join(' · ')
}

function addOption(target: Map<string, string>, raw: string | undefined, keyFn: (value: string) => string) {
  if (!raw?.trim()) return
  const key = keyFn(raw)
  if (!target.has(key)) target.set(key, raw.trim())
}

export function collectFilterOptions(library: Pick<GuestLibrary, 'books' | 'unfinished'>) {
  const genres = new Map<string, string>()
  const authors = new Map<string, string>()
  const series = new Map<string, string>()
  const tags = new Map<string, string>()

  for (const book of allWorks(library)) {
    addOption(authors, book.author, collectionKey)
    if (book.completed) {
      addOption(genres, book.genre, collectionKey)
      addOption(series, book.series, collectionKey)
    }
    for (const entry of book.journal ?? []) {
      if (entry.deletedAt) continue
      for (const tag of entry.tags ?? []) addOption(tags, tag, tagKey)
    }
  }

  const sort = (values: Map<string, string>) => [...values.values()].sort(collator.compare)
  return {
    genres: sort(genres),
    authors: sort(authors),
    series: sort(series),
    tags: sort(tags),
  }
}
