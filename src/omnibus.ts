import { ReadingError } from './reading'

type Part = { title: string; credited: boolean; copyId: string }
export type Omnibus = {
  kind: 'Omnibus' | 'Anthology'
  pages: number | null
  split: boolean
  works: Part[]
}

export type OmnibusDraft = Omit<Omnibus, 'works'> & {
  works: (Omit<Part, 'copyId'> & { copyId?: string })[]
}

export function newPart(kind: Omnibus['kind']) {
  return { title: '', credited: kind === 'Omnibus' }
}

// The original read owns the entire page contribution. No checked titles
// means the reader counts the collection itself as a single work.
export function readingCredit(volume: OmnibusDraft) {
  return {
    works: volume.works.filter(work => work.credited).length || 1,
    pages: volume.pages,
  }
}

export function saveOmnibus(draft: OmnibusDraft, primaryCopyId: string, previous?: Omnibus): Omnibus {
  const existing = new Set(previous?.works.map(work => work.copyId))
  const works = draft.works.map(({ title, credited, copyId }, index) => {
    if (copyId !== undefined && !existing.has(copyId)) throw new ReadingError('Unknown volume.')
    return { title: title.trim(), credited, copyId: index === 0 ? primaryCopyId : copyId ?? crypto.randomUUID() }
  })
  return { kind: draft.kind, pages: draft.pages, split: draft.split, works }
}

export function validateOmnibus(volume: Omnibus, primaryCopyId: string, bindings: Set<string>) {
  if (!volume || !['Omnibus', 'Anthology'].includes(volume.kind) ||
      typeof volume.split !== 'boolean' || !Array.isArray(volume.works) ||
      volume.works.length < 2 || volume.works[0].copyId !== primaryCopyId) {
    throw new ReadingError('Include at least two works in the volume.')
  }
  if (volume.pages !== null && (!Number.isSafeInteger(volume.pages) || volume.pages < 1)) {
    throw new ReadingError('Enter a positive whole page count or leave it blank.')
  }
  const titles = new Set<string>()
  for (const [index, work] of volume.works.entries()) {
    if (typeof work.title !== 'string' || !work.title.trim() || work.title !== work.title.trim() ||
        typeof work.credited !== 'boolean' || typeof work.copyId !== 'string' || !work.copyId.trim() ||
        (index > 0 && bindings.has(work.copyId))) throw new ReadingError('Invalid volume details.')
    const title = work.title.normalize('NFKC').toUpperCase().replace(/\s+/g, ' ')
    if (titles.has(title)) throw new ReadingError('Give each work a distinct title.')
    titles.add(title)
    bindings.add(work.copyId)
  }
}
