import { useEffect, useLayoutEffect, useRef } from 'react'
import { PlannerControls, usePlanner } from './BookcasePlanner'
import { CustomizeButton } from './CustomizeBookcaseDialog'
import type { GuestLibrary, ShelfHistory } from './catalog'
import type { GhostPreview } from './scene/ghost'

/** Move bookcases from inside the room, with the preview standing where it would go. */
export function ArrangePanel({ library, history, caseId, show, onPause, onSaved, exit }: {
  library: GuestLibrary
  history: ShelfHistory
  caseId?: string
  show: (preview: GhostPreview | null) => void
  /** The room rests while a dialog stands above it. */
  onPause: (paused: boolean) => void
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
    <PlannerControls planner={planner} customize={entry && <CustomizeButton library={library} history={history} caseId={entry.id}
      disabled={planner.busy} onPause={onPause} onSaved={planner.accept} />} />
  </section>
}
