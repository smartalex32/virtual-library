import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Check, History, Layers, Lock, RotateCcw, SlidersHorizontal, X } from 'lucide-react'
import { caseConfig, type GuestLibrary, type ShelfHistory } from './catalog'
import { intendedVolumes } from './display'
import { caseProtection, isShelved, placementCaseId, PlacementConflict, shelfGaps, shelfRow } from './nook'
import {
  compareOrganizationPresets, defaultOrganizationOptions, densityPresets, organizationOrders,
  orderLabel, previewOrganization,
  type DensityPresetId, type OrganizationOrder, type PlannedMove,
} from './organize'
import { ReservedGaps, ShelfDividers, shelfProps, Spines } from './ShelfEditor'
import './organize.css'

function formatMoveOrigin(from: PlannedMove['from']) {
  if (from === 'unshelved') return 'Unshelved'
  const elevation = from.elevation ? ` (${from.elevation} mm up)` : ''
  return `Shelf ${from.shelf}, ${from.offset} mm · ${from.orientation}${elevation}`
}

function formatMoveTarget(to: PlannedMove['to']) {
  if (to === 'overflow') return 'Unshelved overflow'
  return `Shelf ${to.shelf}, ${to.offset} mm`
}

function formatSnapshotDate(iso: string) {
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return iso
  return parsed.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

export function OrganizeDialog({
  library,
  caseId,
  history,
  onSaved,
  exit,
}: {
  library: GuestLibrary
  /** The bookcase to organize. The others keep their arrangement. */
  caseId: string
  history: ShelfHistory
  onSaved: (library: GuestLibrary, notice: string) => void
  exit: () => void
}) {
  const config = caseConfig(library, caseId)
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const [order, setOrder] = useState<OrganizationOrder>(defaultOrganizationOptions.order)
  const [density, setDensity] = useState<DensityPresetId>(defaultOrganizationOptions.density)
  const [includeUnshelved, setIncludeUnshelved] = useState(defaultOrganizationOptions.includeUnshelved)
  const [allowGroupSplit, setAllowGroupSplit] = useState(false)
  const [showAllMoves, setShowAllMoves] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])

  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])

  const displayBooks = useMemo(
    () => intendedVolumes(library.books).map(volume => volume.book),
    [library.books],
  )
  const waitingCount = useMemo(
    () => Math.max(0, displayBooks.length - library.placements.length),
    [displayBooks.length, library.placements.length],
  )

  const preview = useMemo(
    () => previewOrganization(library, { order, density, includeUnshelved, caseId }),
    [library, order, density, includeUnshelved, caseId],
  )
  const comparison = useMemo(
    () => compareOrganizationPresets(library, { order, density, includeUnshelved, caseId }),
    [library, order, density, includeUnshelved, caseId],
  )

  const movingBookIds = useMemo(
    () => new Set(preview.moves.map(move => move.bookId)),
    [preview.moves],
  )
  const movedToOverflow = preview.moves.filter(move => move.to === 'overflow').length
  const visibleMoves = showAllMoves ? preview.moves : preview.moves.slice(0, 6)
  const needsSplitPermission = preview.splitGroups.length > 0
  const canConfirm = !busy && !preview.unchanged && (!needsSplitPermission || allowGroupSplit)

  function selectOrder(next: OrganizationOrder) {
    setOrder(next)
    setAllowGroupSplit(false)
    setShowAllMoves(false)
    setError('')
  }

  function selectDensity(next: DensityPresetId) {
    setDensity(next)
    setAllowGroupSplit(false)
    setShowAllMoves(false)
    setError('')
  }

  async function applyArrangement() {
    if (!canConfirm) return
    setBusy(true)
    setError('')
    try {
      const saved = await history.confirmOrganization(library, preview, { allowGroupSplit })
      const overflowNote = preview.counts.overflow > 0
        ? ` ${preview.counts.overflow} ${preview.counts.overflow === 1 ? 'book remains' : 'books remain'} unshelved.`
        : ''
      onSaved(
        saved,
        `Organized shelves by ${orderLabel(preview.order)} (${preview.density.label}).${overflowNote} A snapshot was saved before applying.`,
      )
    } catch (cause) {
      setError(cause instanceof PlacementConflict
        ? cause.message
        : 'Could not save the new arrangement. Free up device space without clearing site data, then retry.')
    } finally {
      setBusy(false)
    }
  }

  async function restoreSnapshot(snapshotId: string, name: string) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const saved = await history.restoreLayoutSnapshot(library, snapshotId)
      onSaved(saved, `Restored layout snapshot “${name}”. Use Undo in Reading Nook to revert.`)
    } catch (cause) {
      setError(cause instanceof PlacementConflict
        ? cause.message
        : 'Could not restore this layout snapshot. Reload your library and retry.')
    } finally {
      setBusy(false)
    }
  }

  const protectedSummary = [
    preview.counts.lockedShelves ? `${preview.counts.lockedShelves} locked ${preview.counts.lockedShelves === 1 ? 'shelf' : 'shelves'}` : '',
    preview.counts.protectedBooks ? `${preview.counts.protectedBooks} protected ${preview.counts.protectedBooks === 1 ? 'book' : 'books'}` : '',
    preview.counts.reservedGaps ? `${preview.counts.reservedGaps} reserved ${preview.counts.reservedGaps === 1 ? 'gap' : 'gaps'}` : '',
  ].filter(Boolean).join(' · ') || 'None'

  const seriesLabel = (status: (typeof preview.groupedSeries)[number]['status'], shelvesList: number[]) => {
    if (status === 'kept-together') return `Kept intact on Shelf ${shelvesList[0]}`
    if (status === 'intact') return `Intact on Shelf ${shelvesList[0]}`
    if (status === 'split') return `Across Shelves ${shelvesList.join(' & ')}`
    return shelvesList.length ? `Partial fit (Shelf ${shelvesList.join(', ')}) + overflow` : 'Overflowed'
  }

  return (
    <dialog
      ref={dialog}
      className="history organize-dialog"
      aria-labelledby="organize-title"
      onCancel={event => {
        event.preventDefault()
        if (!busy) exit()
      }}
    >
      <button
        type="button"
        className="dismiss"
        aria-label="Close shelf organization"
        disabled={busy}
        onClick={exit}
      >
        <X size={20} />
      </button>

      <h2 id="organize-title" ref={heading} tabIndex={-1}>
        <SlidersHorizontal size={22} aria-hidden /> Organize shelves
      </h2>
      <p className="work">
        Compare order and density presets before applying changes. Cancelling leaves your shelves unchanged, and confirming saves a recoverable snapshot first.
      </p>

      {error && <p role="alert">{error}</p>}

      <section className="organize-section" aria-label="Compare sort orders">
        <div className="organize-section-head">
          <h3>Sort order</h3>
          <span>Default: Genre, author &amp; series</span>
        </div>
        <div className="preset-grid" role="group" aria-label="Order presets">
          {comparison.orders.map(item => {
            const spec = organizationOrders.find(entry => entry.id === item.order)!
            const selected = item.order === order
            return (
              <button
                type="button"
                key={item.order}
                className={`preset-card${selected ? ' is-active' : ''}`}
                aria-pressed={selected}
                disabled={busy}
                onClick={() => selectOrder(item.order)}
              >
                <strong>
                  <span>{spec.label}</span>
                  {item.order === 'genre' && <span className="preset-pill">Default</span>}
                </strong>
                <span className="preset-meta">
                  {item.moved === 0 ? 'All in place' : `${item.moved} ${item.moved === 1 ? 'change' : 'changes'}`}
                  {item.intactSeries + item.splitSeries > 0 && ` · ${item.intactSeries} series intact`}
                  {item.splitSeries > 0 && ` (${item.splitSeries} split)`}
                </span>
              </button>
            )
          })}
        </div>
      </section>

      <section className="organize-section" aria-label="Compare shelf density">
        <div className="organize-section-head">
          <h3>Shelf density</h3>
          <span>Default: Balanced (70–85%)</span>
        </div>
        <div className="preset-grid density-grid" role="group" aria-label="Density presets">
          {comparison.densities.map(item => {
            const preset = densityPresets.find(entry => entry.id === item.density.id)!
            const selected = preset.id === density
            return (
              <button
                type="button"
                key={preset.id}
                className={`preset-card${selected ? ' is-active' : ''}`}
                aria-pressed={selected}
                disabled={busy}
                onClick={() => selectDensity(preset.id)}
              >
                <strong>
                  <span>{preset.label}</span>
                  <span className="preset-pill">{preset.rangeLabel}</span>
                </strong>
                <span className="preset-meta">
                  {item.placed} placed · {item.overflow} overflow · {Math.round(item.occupancyRatio * 100)}% used
                </span>
              </button>
            )
          })}
        </div>
      </section>

      <label className="organize-toggle">
        <input
          type="checkbox"
          checked={includeUnshelved}
          disabled={busy}
          onChange={event => {
            setIncludeUnshelved(event.target.checked)
            setAllowGroupSplit(false)
            setShowAllMoves(false)
            setError('')
          }}
        />
        <span>
          Include unshelved copies in this organization
          {waitingCount > 0 ? ` (${waitingCount} currently waiting)` : ''}
        </span>
      </label>

      <div className="organize-metrics" aria-live="polite" aria-atomic="true">
        <div>
          <span>Planned changes</span>
          <strong>{preview.moves.length === 0 ? 'None' : `${preview.moves.length}`}</strong>
          <small>
            {preview.counts.moved} moved · {preview.counts.newlyShelved} newly shelved
            {movedToOverflow > 0 ? ` · ${movedToOverflow} off shelf` : ''}
          </small>
        </div>
        <div>
          <span>Remaining capacity</span>
          <strong>{preview.capacity.remainingPhysicalMm} mm</strong>
          <small>
            Physical free · {preview.capacity.remainingTargetMm} mm under {preview.density.label} ({Math.round(preview.capacity.occupancyRatio * 100)}% used)
          </small>
        </div>
        <div>
          <span>Protected space</span>
          <strong>{preview.counts.protectedBooks + preview.counts.reservedGaps + preview.counts.lockedShelves}</strong>
          <small>{protectedSummary}</small>
        </div>
        <div>
          <span>Unshelved overflow</span>
          <strong>{preview.counts.overflow}</strong>
          <small>{preview.counts.overflow ? 'Remain safe off-shelf' : 'All organizable books fit'}</small>
        </div>
      </div>

      {preview.order === 'genre' && preview.counts.skippedUnknownGenre > 0 && (
        <p className="organize-note" role="status">
          Skipping unknown genre data on {preview.counts.skippedUnknownGenre}{' '}
          {preview.counts.skippedUnknownGenre === 1 ? 'title' : 'titles'} without dropping{' '}
          {preview.counts.skippedUnknownGenre === 1 ? 'it' : 'them'} — placed after categorized genres by author and series.
        </p>
      )}
      {preview.order === 'series' && preview.counts.skippedUnknownSeries > 0 && (
        <p className="organize-note" role="status">
          {preview.counts.skippedUnknownSeries} standalone{' '}
          {preview.counts.skippedUnknownSeries === 1 ? 'title' : 'titles'} without a series remain included after grouped series.
        </p>
      )}
      {!!preview.unresolvedConflicts?.length && (
        <p className="organize-note">
          <AlertTriangle size={16} aria-hidden />
          {preview.unresolvedConflicts.length}{' '}
          {preview.unresolvedConflicts.length === 1 ? 'book has' : 'books have'} competing collection destinations at equal priority. Resolve{' '}
          {preview.unresolvedConflicts.length === 1 ? 'it' : 'them'} in Destinations &amp; arrivals to lock in preferred shelves.
        </p>
      )}

      <section className="organize-section" aria-label="Proposed shelf preview">
        <div className="organize-section-head">
          <h3>Shelf preview</h3>
          <span>{orderLabel(preview.order)} · {preview.density.label}</span>
        </div>
        <div className="organize-shelves">
          {preview.shelves.map(summary => {
            const row = shelfRow(preview.placements, summary.shelf)
            const gaps = shelfGaps(caseProtection(library.protection, caseId), summary.shelf)
            return (
              <div className="editor-row" key={summary.shelf}>
                <div className="shelf-summary-line">
                  <strong>
                    {summary.locked && <Lock size={14} aria-hidden />}
                    Shelf {summary.shelf}
                    {summary.locked ? ' · Locked' : ''}
                  </strong>
                  <span>
                    {summary.usedMm}/{summary.usableMm} mm ({Math.round(summary.occupancyRatio * 100)}%)
                    {' · '}
                    {summary.locked
                      ? 'Protected'
                      : `${summary.remainingPhysicalMm} mm free (${summary.remainingTargetMm} mm target)`}
                  </span>
                </div>
                <div
                  className="shelf"
                  role="group"
                  aria-label={`Shelf ${summary.shelf} organization preview`}
                  data-locked={summary.locked || undefined}
                  {...shelfProps(config, summary.shelf)}
                >
                  <ShelfDividers config={config} shelf={summary.shelf} />
                  <Spines books={displayBooks} placements={row} highlights={movingBookIds} config={config} />
                  <ReservedGaps gaps={gaps} config={config} />
                </div>
              </div>
            )
          })}
        </div>
      </section>

      {preview.groupedSeries.length > 0 && (
        <section className="organize-section" aria-label="Grouped series">
          <h3>Grouped series</h3>
          <ul className="organize-list">
            {preview.groupedSeries.map(series => (
              <li key={series.name}>
                <span>
                  <strong><bdi>{series.name}</bdi></strong> ({series.bookIds.length} volumes)
                </span>
                <span className="organize-badge" data-status={series.status}>
                  {seriesLabel(series.status, series.shelves)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {preview.movedGroups.length > 0 && (
        <section className="organize-section" aria-label="Moved saved groups">
          <h3><Layers size={16} aria-hidden /> Saved groups</h3>
          <ul className="organize-list">
            {preview.movedGroups.map(group => (
              <li key={group.id}>
                <span>
                  <strong><bdi>{group.name ?? 'Saved group'}</bdi></strong> ({group.bookIds.length} books)
                </span>
                <span className="organize-badge" data-status={group.status}>
                  {group.status === 'intact'
                    ? `Intact on Shelf ${group.shelves[0]}`
                    : group.status === 'split'
                      ? `Split across Shelves ${group.shelves.join(' & ')}`
                      : `Partial fit + ${group.overflowIds.length} overflow`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {preview.protectedSpace.length > 0 && (
        <section className="organize-section" aria-label="Protected space">
          <h3><Lock size={16} aria-hidden /> Protected space</h3>
          <ul className="organize-list">
            {preview.protectedSpace.map((item, idx) => (
              <li key={`${item.kind}-${idx}`}>
                <span><bdi>{item.label}</bdi></span>
                <span className="organize-muted">{item.widthMm} mm kept in place</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {preview.overflow.length > 0 && (
        <section className="organize-overflow" aria-label="Unshelved overflow">
          <h3>
            <AlertTriangle size={17} aria-hidden /> Unshelved overflow ({preview.overflow.length})
          </h3>
          <p>
            These books remain available as unshelved copies with their reading history intact:
          </p>
          <ul className="organize-list">
            {preview.overflow.map(item => (
              <li key={item.bookId}>
                <span>
                  <strong><bdi>{item.title}</bdi></strong> by <bdi>{item.author}</bdi>
                  {item.fromShelf ? ` (was on Shelf ${item.fromShelf})` : ''}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {preview.moves.length > 0 && (
        <section className="organize-section" aria-label="Planned moves">
          <div className="organize-section-head">
            <h3>Planned moves ({preview.moves.length})</h3>
            {preview.moves.length > 6 && (
              <button
                type="button"
                className="secondary inline-toggle"
                onClick={() => setShowAllMoves(current => !current)}
              >
                {showAllMoves ? 'Show fewer moves' : `Show all ${preview.moves.length} moves`}
              </button>
            )}
          </div>
          <ul className="organize-list">
            {visibleMoves.map(move => (
              <li key={move.bookId}>
                <span><strong><bdi>{move.title}</bdi></strong></span>
                <span className="organize-muted">
                  {formatMoveOrigin(move.from)} → {formatMoveTarget(move.to)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {preview.unchanged && (
        <p className="organize-note" role="status">
          <Check size={16} aria-hidden /> Your shelves already match {orderLabel(preview.order)} at {preview.density.label} density. Choose another preset to preview changes.
        </p>
      )}

      {needsSplitPermission && (
        <label className="split-permission">
          <input
            type="checkbox"
            checked={allowGroupSplit}
            disabled={busy}
            onChange={event => setAllowGroupSplit(event.target.checked)}
          />
          <span>
            Allow splitting {preview.splitGroups.map(g => g.name ? `“${g.name}”` : 'a saved group').join(', ')} across shelves or overflow
          </span>
        </label>
      )}

      {!!library.layoutSnapshots?.length && (
        <section className="organize-section" aria-label="Saved layout snapshots">
          <h3><History size={16} aria-hidden /> Saved layout snapshots</h3>
          <ul className="organize-list snapshot-list">
            {library.layoutSnapshots.map(snapshot => (
              <li key={snapshot.id}>
                <div>
                  <strong><bdi>{snapshot.name}</bdi></strong>
                  <span className="organize-muted">
                    {formatSnapshotDate(snapshot.createdAt)} · {snapshot.placements.length} on display
                    {snapshot.placements.some(p => !isShelved(p)) ? ' (incl. desk)' : ''}
                  </span>
                </div>
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  aria-label={`Restore snapshot ${snapshot.name}`}
                  onClick={() => void restoreSnapshot(snapshot.id, snapshot.name)}
                >
                  <RotateCcw size={15} aria-hidden /> Restore layout
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="history-actions">
        <button type="button" className="secondary" disabled={busy} onClick={exit}>
          Cancel
        </button>
        <button type="button" disabled={!canConfirm} onClick={() => void applyArrangement()}>
          {busy ? 'Saving…' : 'Confirm arrangement'}
        </button>
      </div>
    </dialog>
  )
}
