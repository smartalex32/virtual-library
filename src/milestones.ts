import type { CompletedBook } from './catalog'
import { readingCredit } from './omnibus'

export const emblems = [
  { works: 3, name: 'Oak leaf' },
  { works: 5, name: 'Golden quill' },
  { works: 10, name: 'Winter moon' },
  { works: 25, name: 'North star' },
  { works: 100, name: 'Rising sun' },
] as const

export type Threshold = typeof emblems[number]['works']
// Each tier includes every lower tier. Store the highest grant, never a
// running balance that could grow when the reader crosses a threshold again.
export type Milestones = { earnedThrough: Threshold; seenThrough?: Threshold; emblem?: Threshold }

export function lifetimeWorks(books: CompletedBook[]) {
  return books.reduce((total, { display }) => total + (display?.omnibus ? readingCredit(display.omnibus).works : 1), 0)
}

export function recognize(books: CompletedBook[], saved?: Milestones): Milestones | undefined {
  const count = lifetimeWorks(books)
  const earned = emblems.filter(tier => tier.works <= count).at(-1)
  if (!earned || (saved && saved.earnedThrough >= earned.works)) return saved
  return { ...saved, earnedThrough: earned.works }
}

export function validMilestones(saved: Milestones) {
  return saved && emblems.some(tier => tier.works === saved.earnedThrough) &&
    [saved.seenThrough, saved.emblem].every(value => value === undefined ||
      emblems.some(tier => tier.works === value && value <= saved.earnedThrough))
}
