import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Check, Lock, MapPin, Route, X } from 'lucide-react'
import {
  assignCollectionDestination, caseConfig, resolveDestinationReview, setBookcasePlacementRule,
  setShelfPlacementRule, type GuestLibrary, type ShelfHistory,
} from './catalog'
import {
  effectiveBookcaseRule, formatDestination, listDestinationReviews, organizationModes,
  previewArrivals, type DestinationLocation, type OrganizationMode,
} from './destinations'
import { intendedVolumes } from './display'
import { caseProtection, isShelfLocked, PlacementConflict, shelfGaps, shelfNumbers, shelfRow } from './nook'
import {
  densityPreset, densityPresets, orderLabel, organizationOrders,
  type DensityPresetId, type OrganizationOrder,
} from './organizePresets'
import { ReadingError } from './reading'
import { DEFAULT_BOOKCASE_ID } from './scene/layout'
import { ReservedGaps, ShelfDividers, shelfProps, Spines } from './ShelfEditor'
import './destinations.css'

function destinationValue(target?: DestinationLocation): string {
  if (!target) return ''
  return target.scope === 'bookcase' ? 'bookcase' : `shelf:${target.shelf}`
}

function parseDestinationValue(value: string): DestinationLocation | null {
  if (!value) return null
  if (value === 'bookcase') return { scope: 'bookcase' }
  if (value.startsWith('shelf:')) {
    const shelf = Number(value.slice('shelf:'.length))
    if (Number.isInteger(shelf)) return { scope: 'shelf', shelf }
  }
  return null
}

function modeLabel(mode: OrganizationMode): string {
  return organizationModes.find(entry => entry.id === mode)?.label ?? 'Assisted'
}

function shortOrderLabel(order: OrganizationOrder): string {
  return order === 'genre' ? 'Genre' : orderLabel(order)
}

const actionLabels: Record<string, string> = {
  automatic: 'Automatic',
  assisted: 'Assisted',
  'manual-waiting': 'Manual',
  'review-required': 'Needs review',
  blocked: 'Waiting (blocked)',
}

export function DestinationsDialog({
  library,
  caseId,
  history,
  initialSection = 'rules',
  onSaved,
  exit,
}: {
  library: GuestLibrary
  /** The bookcase that receives arrivals. */
  caseId?: string
  history: ShelfHistory
  initialSection?: 'rules' | 'arrivals'
  onSaved: (library: GuestLibrary, notice?: string, close?: boolean) => void
  exit: () => void
}) {
  const config = caseConfig(library, caseId ?? DEFAULT_BOOKCASE_ID)
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const arrivalsSection = useRef<HTMLElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])

  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true })
    if (initialSection === 'arrivals') {
      arrivalsSection.current?.scrollIntoView({ block: 'start' })
    }
  }, [initialSection])

  const rules = library.placementRules
  const bookcase = effectiveBookcaseRule(rules)
  const collections = library.collections ?? []
  const assignmentsByColId = useMemo(
    () => new Map((rules?.assignments ?? []).map(entry => [entry.collectionId, entry])),
    [rules?.assignments],
  )
  const reviews = useMemo(() => listDestinationReviews(library), [library])
  const arrivals = useMemo(() => previewArrivals(library, { modeFilter: 'all', caseId }), [library, caseId])
  const protection = caseId === undefined ? undefined : caseProtection(library.protection, caseId)
  const displayBooks = useMemo(
    () => intendedVolumes(library.books).map(volume => volume.book),
    [library.books],
  )
  const arrivingHighlightIds = useMemo(
    () => new Set(arrivals.items.filter(item => item.suggested).map(item => item.bookId)),
    [arrivals.items],
  )

  async function runRule(action: () => Promise<GuestLibrary>, feedback: string) {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const saved = await action()
      setNotice(feedback)
      onSaved(saved)
    } catch (cause) {
      setError(cause instanceof PlacementConflict || cause instanceof ReadingError
        ? cause.message
        : 'Placement rule not saved. Free up device space and try again.')
    } finally {
      setBusy(false)
    }
  }

  async function approveArrivals() {
    if (busy || arrivals.readyCount === 0) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const saved = await history.confirmArrivals(library, undefined, caseId)
      const count = arrivals.readyCount
      onSaved(
        saved,
        `Placed ${count} arriving ${count === 1 ? 'volume' : 'volumes'} into permitted shelves.`,
        true,
      )
    } catch (cause) {
      setError(cause instanceof PlacementConflict
        ? cause.message
        : 'Could not place arrivals. Free up device space and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <dialog
      ref={dialog}
      className="history destinations-dialog"
      aria-labelledby="destinations-title"
      onCancel={event => {
        event.preventDefault()
        if (!busy) exit()
      }}
    >
      <button
        type="button"
        className="dismiss"
        aria-label="Close destinations and arrivals"
        disabled={busy}
        onClick={exit}
      >
        <X size={20} />
      </button>

      <h2 id="destinations-title" ref={heading} tabIndex={-1}>
        <Route size={22} aria-hidden /> Destinations &amp; arrivals
      </h2>
      <p className="work">
        Assign collections to preferred locations, resolve competing rules, and control how newly finished books arrive. Locked shelves, locked books, and reserved gaps stay protected.
      </p>

      {error && <p role="alert">{error}</p>}
      {!error && notice && (
        <p className="organize-note" role="status">
          <Check size={16} aria-hidden /> {notice}
        </p>
      )}

      <section className="organize-section" aria-label="Placement rules">
        <div className="organize-section-head">
          <h3>Bookcase placement mode</h3>
          <span>Default: Assisted (preview first)</span>
        </div>
        <div className="dest-mode-grid" role="group" aria-label="Bookcase placement mode">
          {organizationModes.map(entry => {
            const active = bookcase.mode === entry.id
            return (
              <button
                type="button"
                key={entry.id}
                className={`preset-card${active ? ' is-active' : ''}`}
                aria-pressed={active}
                disabled={busy}
                onClick={() => void runRule(
                  () => setBookcasePlacementRule({ mode: entry.id }),
                  `Bookcase placement mode set to ${entry.label}.`,
                )}
              >
                <strong>
                  <span>{entry.label}</span>
                  {entry.id === 'assisted' && <span className="preset-pill">Default</span>}
                </strong>
                <span className="preset-meta">{entry.summary}</span>
              </button>
            )
          })}
        </div>

        <div className="dest-defaults-grid">
          <label>
            Default sort order
            <select
              aria-label="Bookcase default sort order"
              disabled={busy}
              value={bookcase.order}
              onChange={event => {
                const next = event.target.value as OrganizationOrder
                void runRule(
                  () => setBookcasePlacementRule({ order: next }),
                  `Default sort order set to ${orderLabel(next)}.`,
                )
              }}
            >
              {organizationOrders.map(entry => (
                <option key={entry.id} value={entry.id}>{entry.label}</option>
              ))}
            </select>
          </label>
          <label>
            Default shelf density
            <select
              aria-label="Bookcase default density"
              disabled={busy}
              value={bookcase.density}
              onChange={event => {
                const next = event.target.value as DensityPresetId
                void runRule(
                  () => setBookcasePlacementRule({ density: next }),
                  `Default density set to ${densityPreset(next).label}.`,
                )
              }}
            >
              {densityPresets.map(preset => (
                <option key={preset.id} value={preset.id}>
                  {preset.label} ({preset.rangeLabel})
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="dest-subsection">
          <h4>Shelf overrides</h4>
          <p className="dest-help">
            More specific shelf rules override bookcase defaults while respecting shelf locks and reserved gaps.
          </p>
          <div className="dest-shelf-rules">
            {shelfNumbers(config).map(shelfNum => {
              const locked = isShelfLocked(protection, shelfNum)
              const gaps = shelfGaps(protection, shelfNum)
              const override = rules?.shelfRules?.find(entry => entry.shelf === shelfNum)
              const summary = arrivals.shelves.find(entry => entry.shelf === shelfNum)!
              return (
                <div className="dest-shelf-card" key={shelfNum}>
                  <div className="dest-shelf-card-head">
                    <strong>
                      {locked && <Lock size={14} aria-hidden />}
                      Shelf {shelfNum}
                      {locked ? ' · Locked' : ''}
                    </strong>
                    <span className="organize-badge" data-status={summary.effective.mode === 'manual' ? 'split' : undefined}>
                      Effective: {modeLabel(summary.effective.mode)}
                      {summary.effective.inherited.mode ? ' (Inherited)' : ' (Override)'}
                    </span>
                  </div>
                  {gaps.length > 0 && (
                    <p className="dest-help">
                      {gaps.length} reserved {gaps.length === 1 ? 'gap' : 'gaps'} protected on Shelf {shelfNum}.
                    </p>
                  )}
                  <div className="dest-shelf-controls">
                    <label>
                      Placement mode
                      <select
                        aria-label={`Shelf ${shelfNum} placement mode`}
                        disabled={busy}
                        value={override?.mode ?? ''}
                        onChange={event => {
                          const raw = event.target.value
                          const mode = raw ? (raw as OrganizationMode) : undefined
                          void runRule(
                            () => setShelfPlacementRule(shelfNum, { mode }),
                            mode
                              ? `Shelf ${shelfNum} set to ${modeLabel(mode)} mode.`
                              : `Shelf ${shelfNum} inherits bookcase mode.`,
                          )
                        }}
                      >
                        <option value="">Inherit ({modeLabel(bookcase.mode)})</option>
                        {organizationModes.map(entry => (
                          <option key={entry.id} value={entry.id}>{entry.label}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Sort order
                      <select
                        aria-label={`Shelf ${shelfNum} sort order`}
                        disabled={busy}
                        value={override?.order ?? ''}
                        onChange={event => {
                          const raw = event.target.value
                          const order = raw ? (raw as OrganizationOrder) : undefined
                          void runRule(
                            () => setShelfPlacementRule(shelfNum, { order }),
                            order
                              ? `Shelf ${shelfNum} sort order set to ${orderLabel(order)}.`
                              : `Shelf ${shelfNum} inherits bookcase sort order.`,
                          )
                        }}
                      >
                        <option value="">Inherit ({shortOrderLabel(bookcase.order)})</option>
                        {organizationOrders.map(entry => (
                          <option key={entry.id} value={entry.id}>{entry.label}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Density
                      <select
                        aria-label={`Shelf ${shelfNum} density`}
                        disabled={busy}
                        value={override?.density ?? ''}
                        onChange={event => {
                          const raw = event.target.value
                          const density = raw ? (raw as DensityPresetId) : undefined
                          void runRule(
                            () => setShelfPlacementRule(shelfNum, { density }),
                            density
                              ? `Shelf ${shelfNum} density set to ${densityPreset(density).label}.`
                              : `Shelf ${shelfNum} inherits bookcase density.`,
                          )
                        }}
                      >
                        <option value="">Inherit ({densityPreset(bookcase.density).label})</option>
                        {densityPresets.map(preset => (
                          <option key={preset.id} value={preset.id}>{preset.label}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </section>

      <section className="organize-section" aria-label="Collection destinations and priority">
        <div className="organize-section-head">
          <h3><MapPin size={17} aria-hidden /> Collection destinations</h3>
          <span>1 = highest priority</span>
        </div>
        <p className="dest-help">
          Link collections to preferred shelves without duplicating copies. Lower priority numbers win (1 beats 2); equal priorities targeting different shelves prompt for your review.
        </p>
        {!collections.length ? (
          <p className="organize-note">
            No collections yet. Create manual lists or saved filters in Collections to assign preferred destinations.
          </p>
        ) : (
          <div className="dest-assignments">
            {collections.map(col => {
              const assignment = assignmentsByColId.get(col.id)
              const destVal = destinationValue(assignment?.target)
              const priorityOptions = Array.from(
                new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, ...(assignment ? [assignment.priority] : [])]),
              ).sort((a, b) => a - b)
              return (
                <article className="dest-assignment-card" key={col.id}>
                  <div className="dest-assignment-meta">
                    <strong><bdi>{col.name}</bdi></strong>
                    <span className="collection-kind" data-kind={col.kind}>
                      {col.kind === 'manual' ? 'Manual list' : 'Saved filter'}
                    </span>
                  </div>
                  <div className="dest-assignment-controls">
                    <label>
                      Preferred location
                      <select
                        aria-label={`Destination for ${col.name}`}
                        disabled={busy}
                        value={destVal}
                        onChange={event => {
                          const target = parseDestinationValue(event.target.value)
                          const priority = assignment?.priority ?? 1
                          void runRule(
                            () => assignCollectionDestination(col.id, target, priority),
                            target
                              ? `Assigned “${col.name}” to ${formatDestination(target)} (priority ${priority}).`
                              : `Cleared destination for “${col.name}”.`,
                          )
                        }}
                      >
                        <option value="">No preferred destination</option>
                        <option value="bookcase">Bookcase</option>
                        {[...new Set([
                          ...shelfNumbers(config),
                          ...(assignment?.target.scope === 'shelf' ? [assignment.target.shelf] : []),
                        ])].sort().map(shelfNum => (
                          <option key={shelfNum} value={`shelf:${shelfNum}`}>
                            Shelf {shelfNum}{shelfNumbers(config).includes(shelfNum) ? '' : ' (not in this bookcase)'}
                          </option>
                        ))}
                      </select>
                    </label>
                    {assignment && (
                      <label>
                        Priority
                        <select
                          aria-label={`Priority for ${col.name}`}
                          disabled={busy}
                          value={String(assignment.priority)}
                          onChange={event => {
                            const priority = Number(event.target.value)
                            void runRule(
                              () => assignCollectionDestination(col.id, assignment.target, priority),
                              `Updated priority for “${col.name}” to ${priority}.`,
                            )
                          }}
                        >
                          {priorityOptions.map(value => (
                            <option key={value} value={String(value)}>
                              {value === 1 ? '1 (Highest)' : String(value)}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>

      {(reviews.conflicts.length > 0 || reviews.resolved.length > 0) && (
        <section className="organize-section" aria-label="Competing destinations review">
          <div className="organize-section-head">
            <h3>
              <AlertTriangle size={17} aria-hidden /> Competing rules review
            </h3>
            <span>{reviews.conflicts.length} awaiting decision</span>
          </div>
          <div className="dest-reviews">
            {reviews.conflicts.map(entry => (
              <article className="dest-review-card" data-state="conflict" key={entry.work.id}>
                <div>
                  <strong><bdi>{entry.work.title}</bdi></strong>
                  <p>
                    <bdi>{entry.work.author}</bdi> · Tied at priority {entry.competing[0].assignment.priority} (keeps 1 physical copy)
                  </p>
                </div>
                <div className="dest-review-actions">
                  {entry.competing.map(({ collection, assignment }) => (
                    <button
                      type="button"
                      key={collection.id}
                      className="secondary"
                      disabled={busy}
                      onClick={() => void runRule(
                        () => resolveDestinationReview(entry.work.id, collection.id),
                        `Assigned “${entry.work.title}” to ${formatDestination(assignment.target)} via “${collection.name}”.`,
                      )}
                    >
                      Place with {collection.name} ({formatDestination(assignment.target)})
                    </button>
                  ))}
                </div>
              </article>
            ))}

            {reviews.resolved.map(entry => {
              const chosen = entry.competing.find(c => c.collection.id === entry.chosenCollectionId)
              return (
                <article className="dest-review-card" data-state="resolved" key={entry.work.id}>
                  <div>
                    <strong><bdi>{entry.work.title}</bdi></strong>
                    <p>
                      <bdi>{entry.work.author}</bdi> · Reviewed choice:{' '}
                      {chosen ? `${chosen.collection.name} (${formatDestination(chosen.assignment.target)})` : 'Chosen'}
                    </p>
                  </div>
                  <div className="dest-review-actions">
                    {entry.competing
                      .filter(c => c.collection.id !== entry.chosenCollectionId)
                      .map(({ collection, assignment }) => (
                        <button
                          type="button"
                          key={collection.id}
                          className="secondary"
                          disabled={busy}
                          onClick={() => void runRule(
                            () => resolveDestinationReview(entry.work.id, collection.id),
                            `Switched “${entry.work.title}” to ${formatDestination(assignment.target)} via “${collection.name}”.`,
                          )}
                        >
                          Use {collection.name} ({formatDestination(assignment.target)})
                        </button>
                      ))}
                    <button
                      type="button"
                      className="secondary"
                      disabled={busy}
                      aria-label={`Clear choice for ${entry.work.title}`}
                      onClick={() => void runRule(
                        () => resolveDestinationReview(entry.work.id, null),
                        `Cleared review choice for “${entry.work.title}”.`,
                      )}
                    >
                      Clear choice
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
        </section>
      )}

      <section className="organize-section" ref={arrivalsSection} aria-label="Waiting arrivals">
        <div className="organize-section-head">
          <h3>Waiting arrivals</h3>
          <span>{arrivals.items.length} unshelved</span>
        </div>

        <div className="organize-metrics" aria-live="polite" aria-atomic="true">
          <div>
            <span>Waiting copies</span>
            <strong>{arrivals.items.length}</strong>
            <small>Completed off-shelf</small>
          </div>
          <div>
            <span>Ready to place</span>
            <strong>{arrivals.readyCount}</strong>
            <small>{arrivals.assistedCount} assisted · {arrivals.automaticCount} auto</small>
          </div>
          <div>
            <span>Needs review</span>
            <strong>{arrivals.reviewRequiredCount}</strong>
            <small>Equal-priority ties</small>
          </div>
          <div>
            <span>Held / Manual</span>
            <strong>{arrivals.manualWaitingCount + arrivals.blockedCount}</strong>
            <small>{arrivals.manualWaitingCount} manual · {arrivals.blockedCount} blocked</small>
          </div>
        </div>

        {arrivals.items.length === 0 ? (
          <p className="organize-note">
            No completed books are waiting off-shelf right now. New completions and imports follow the placement rules above.
          </p>
        ) : (
          <>
            <div className="organize-shelves dest-arrivals-shelves">
              {arrivals.shelves.map(summary => {
                const row = shelfRow(arrivals.previewPlacements, summary.shelf)
                const gaps = shelfGaps(protection, summary.shelf)
                return (
                  <div className="editor-row" key={summary.shelf}>
                    <div className="shelf-summary-line">
                      <strong>
                        {summary.locked && <Lock size={14} aria-hidden />}
                        Shelf {summary.shelf}
                        {summary.locked ? ' · Locked' : ` · ${modeLabel(summary.effective.mode)}`}
                      </strong>
                      <span>
                        {summary.addedCount > 0 ? `+${summary.addedCount} arriving · ` : ''}
                        {summary.locked
                          ? 'Protected'
                          : `${summary.remainingPhysicalMm} mm free (${summary.remainingTargetMm} mm target)`}
                      </span>
                    </div>
                    <div
                      className="shelf"
                      role="group"
                      aria-label={`Shelf ${summary.shelf} arrival preview`}
                      data-locked={summary.locked || undefined}
                      {...shelfProps(config, summary.shelf)}
                    >
                      <ShelfDividers config={config} shelf={summary.shelf} />
                      <Spines books={displayBooks} placements={row} highlights={arrivingHighlightIds} config={config} />
                      <ReservedGaps gaps={gaps} config={config} />
                    </div>
                  </div>
                )
              })}
            </div>

            <ul className="organize-list destinations-list">
              {arrivals.items.map(item => (
                <li key={item.bookId}>
                  <div>
                    <strong><bdi>{item.title}</bdi></strong>{' '}
                    <span className="organize-muted">by <bdi>{item.author}</bdi></span>
                    <div className="organize-muted"><bdi>{item.reason}</bdi></div>
                  </div>
                  <span
                    className="organize-badge"
                    data-status={
                      item.action === 'review-required' || item.action === 'blocked'
                        ? 'split'
                        : item.action === 'manual-waiting'
                          ? 'manual'
                          : undefined
                    }
                  >
                    {actionLabels[item.action] ?? item.action}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <div className="history-actions">
        <button type="button" className="secondary" disabled={busy} onClick={exit}>
          {arrivals.readyCount > 0 ? 'Leave waiting' : 'Close'}
        </button>
        <button type="button" disabled={busy || arrivals.readyCount === 0} onClick={() => void approveArrivals()}>
          {busy ? 'Saving…' : `Approve suggested placements (${arrivals.readyCount})`}
        </button>
      </div>
    </dialog>
  )
}
