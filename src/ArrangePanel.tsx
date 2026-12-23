import { useEffect, useLayoutEffect, useRef } from 'react'
import { PlannerControls, usePlanner } from './BookcasePlanner'
import type { GuestLibrary, ShelfHistory } from './catalog'
import type { GhostPreview } from './scene/ghost'

/** Move bookcases from inside the room, with the preview standing where it would go. */
export function ArrangePanel({ library, history, caseId, show, onSaved, exit }: {
  library: GuestLibrary
  history: ShelfHistory
  caseId?: string
  show: (preview: GhostPreview | null) => void
  onSaved: (library: GuestLibrary) => void
  exit: () => void
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  const planner = usePlanner({ library, history, initialCaseId: caseId, onSaved })
  const { mode, preview, entry, pose } = planner
  const drawn = Number.isFinite(pose.x) && Number.isFinite(pose.z)

  useLayoutEffect(() => { heading.current?.focus() }, [])
  useEffect(() => {
    show(!drawn ? null : mode === 'remove' ? { entry, status: 'blocked', unchanged: false } : preview)
  }, [drawn, mode, entry, preview])
  useEffect(() => () => show(null), [])

  return <section className="arrange" aria-label="Arrange bookcases">
    <div className="arrange-head">
      <h2 ref={heading} tabIndex={-1}>Arrange</h2>
      <button type="button" disabled={planner.busy} onClick={exit}>Done</button>
    </div>
    <PlannerControls planner={planner} />
  </section>
}
