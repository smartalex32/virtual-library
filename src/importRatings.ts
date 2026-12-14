import { evidence, type ImportRecord, type Read } from './reading'

export type Score = Pick<ImportRecord, 'rating' | 'scale'>

export function sourceKey(name = 'CSV') {
  return name.normalize('NFKC').trim().toUpperCase().replace(/\s+/g, ' ')
}

// Only native scores can replace a displayed rating. Other scales are evidence.
export function nativeScore({ rating, scale }: Score) {
  if (scale?.trim() === '5' && rating && /^\d+(\.\d+)?$/.test(rating.trim())) {
    const score = Number(rating)
    if (score <= 5 && Number.isInteger(score * 4)) return score
  }
  return null
}

export function protectedRating(read: Read) {
  // Earlier versions only set an imported rating from the first record.
  return read.ratingOverride ?? (read.rating ?? null) !== nativeScore(read.csv ?? {})
}

export function latestScore(record: ImportRecord): Score {
  const { rating, scale } = record.ratingChanges?.at(-1) ?? record
  return { rating, scale }
}

export function ratingState(read: Read) {
  return {
    current: read.rating ?? null,
    override: protectedRating(read),
    preferred: read.preferredSource,
    scores: evidence(read).map(record => ({ source: record.source ?? 'CSV', ...latestScore(record) })),
  }
}

export type RatingState = ReturnType<typeof ratingState>

export function resolveRating({ current, override, preferred, scores }: RatingState) {
  if (override) return { score: current, reason: 'Your rating takes priority.' }
  const candidates = preferred ? scores.filter(s => sourceKey(s.source) === sourceKey(preferred)) : scores
  const rated = candidates.filter(s => s.rating !== undefined)
  const values = new Set(rated.map(nativeScore))
  if (values.size > 1 || (values.has(null) && rated.length > 1)) {
    return { score: current, reason: 'Conflicting ratings. Choose a preferred source in Reading history.' }
  }
  if (values.has(null)) return { score: current, reason: 'Only quarter stars out of 5 can set the rating.' }
  if (!rated.length) return { score: null, settled: true, reason: preferred ? 'The preferred source is now unrated.' : 'No source has a rating.' }
  return { score: nativeScore(rated[0]), settled: true, usedPreference: !!preferred,
    reason: preferred ? 'Using the preferred source.' : 'Using the imported rating.' }
}
