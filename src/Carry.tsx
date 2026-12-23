import { useEffect, useRef } from 'react'
import type { CompletedBook, GuestLibrary } from './catalog'
import { caseView, isShelved, placementCaseId, placeName, PlacementConflict, previewDesk } from './nook'

export type Carrying = { book: CompletedBook, inExplore: boolean }

export function Carry({ library, carrying, saving, error, cancel, confirm }: {
  library: GuestLibrary
  carrying: Carrying
  saving: boolean
  error: string
  cancel: () => void
  confirm: () => void
}) {
  const { book, inExplore } = carrying
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (inExplore) return
    panel.current?.focus({ preventScroll: true })
    panel.current?.scrollIntoView({ block: 'nearest' })
  }, [inExplore])
  const source = library.placements.find(p => p.bookId === book.id)!
  const view = isShelved(source) ? caseView(library, placementCaseId(source)) : library
  let problem = ''
  let settling = 0
  try {
    const { settled } = previewDesk(view.placements, book.id, view.protection)
    settling = settled.filter(p => {
      const was = library.placements.find(old => old.copyId === p.copyId)
      return was && isShelved(was) && (was.elevation ?? 0) !== (p.elevation ?? 0)
    }).length
  } catch (cause) {
    if (!(cause instanceof PlacementConflict)) throw cause
    problem = cause.message
  }

  return <div className="carry" role="group" aria-live="polite" aria-label="Carry to reading desk" tabIndex={-1} ref={panel}>
    <div>
      <strong>Carrying “<bdi>{book.title}</bdi>”</strong>
      <p>{placeName(source, library.bookcases)} stays reserved until you confirm.</p>
      {problem ? <p>{problem}</p> : <p>The desk is beside the armchair.</p>}
      {settling > 0 && !problem && <p>
        {settling === 1 ? 'The book above it settles' : `${settling} books above it settle`} down the stack.
      </p>}
      {error && <p role="alert">{error}</p>}
    </div>
    <button className="secondary" disabled={saving} onClick={cancel}>Cancel carry</button>
    <button disabled={saving || !!problem} onClick={confirm}>{saving ? 'Saving…' : 'Confirm move to desk'}</button>
  </div>
}
