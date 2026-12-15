import { useEffect, useRef } from 'react'
import type { CompletedBook, GuestLibrary } from './catalog'
import { locationName, PlacementConflict, previewDesk } from './nook'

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
  let problem = ''
  try {
    previewDesk(library.placements, book.id, library.protection)
  } catch (cause) {
    if (!(cause instanceof PlacementConflict)) throw cause
    problem = cause.message
  }

  return <div className="carry" role="group" aria-live="polite" aria-label="Carry to reading desk" tabIndex={-1} ref={panel}>
    <div>
      <strong>Carrying “<bdi>{book.title}</bdi>”</strong>
      <p>{locationName(source)} stays reserved until you confirm.</p>
      {problem ? <p>{problem}</p> : <p>The desk is beside the armchair.</p>}
      {error && <p role="alert">{error}</p>}
    </div>
    <button className="secondary" disabled={saving} onClick={cancel}>Cancel carry</button>
    <button disabled={saving || !!problem} onClick={confirm}>{saving ? 'Saving…' : 'Confirm move to desk'}</button>
  </div>
}
