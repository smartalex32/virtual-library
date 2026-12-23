import { useEffect, useMemo, useRef, useState } from 'react'
import { Layers, Lock, Minus, Plus } from 'lucide-react'
import type { CompletedBook, GuestLibrary } from './catalog'
import { CatalogInspection } from './ShelfFocus'
import { ReservedGaps, ShelfDividers, shelfProps, Spines } from './ShelfEditor'
import type { BookcaseConfig } from './scene/layout'
import {
  emptyProtection, groupMovingUnits, groupOf, groupOrder, isShelved, isShelfLocked, locationName,
  PlacementConflict, previewGroupMove, settleShelfRemoval, shelfGaps, shelfNumbers, shelfRow,
  shelfUnits, suggestGroupIntactAlternatives,
  type DisplayPlacement, type GroupAlignment, type GroupDestination, type GroupMovePreview,
  type Placement, type ShelfGroup, type ShelfProtection,
} from './nook'

type AlignOption = 'position' | GroupAlignment

type GroupEditorProps = {
  catalog: GuestLibrary
  library: {
    books: CompletedBook[]
    placements: DisplayPlacement[]
    protection?: ShelfProtection
    groups?: ShelfGroup[]
  }
  config: BookcaseConfig
  saving: boolean
  confirm: (bookIds: string[], target: GroupDestination, allowSplit: boolean) => void
  saveGroup: (bookIds: string[], name?: string) => void
  ungroup: (groupId: string) => void
  cancel: () => void
  clearError: () => void
  coordinate: (bookIds: string[], groupId?: string) => void
}

export function GroupEditor({
  catalog, library, config, saving, confirm, saveGroup, ungroup, cancel, clearError, coordinate,
}: GroupEditorProps) {
  const { books, placements, protection = emptyProtection, groups } = library
  const heading = useRef<HTMLHeadingElement>(null)
  const booksById = useMemo(() => new Map(books.map(book => [book.id, book])), [books])
  const shelvedByBook = useMemo(
    () => new Map(placements.filter(isShelved).map(copy => [copy.bookId, copy])),
    [placements],
  )
  const shelvedByCopy = useMemo(
    () => new Map(placements.filter(isShelved).map(copy => [copy.copyId, copy])),
    [placements],
  )

  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [shelf, setShelf] = useState(1)
  const [alignment, setAlignment] = useState<AlignOption>('position')
  const [snap, setSnap] = useState('')
  const [offsetInput, setOffsetInput] = useState('0')
  const [allowSplit, setAllowSplit] = useState(false)
  const [groupName, setGroupName] = useState('')
  const [inspectingBook, setInspectingBook] = useState<CompletedBook>()
  const inspectTrigger = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    heading.current?.scrollIntoView({ block: 'nearest' })
    heading.current?.focus({ preventScroll: true })
  }, [])

  const orderedSelected = useMemo(
    () => selectedIds
      .map(id => shelvedByBook.get(id))
      .filter((copy): copy is Placement => !!copy)
      .sort(groupOrder),
    [selectedIds, shelvedByBook],
  )
  const orderedBookIds = useMemo(() => orderedSelected.map(p => p.bookId), [orderedSelected])
  const selectedBookSet = useMemo(() => new Set(orderedBookIds), [orderedBookIds])
  const selectedCopyKey = orderedSelected.map(p => p.copyId).join('|')
  const matchingGroup = useMemo(
    () => groups?.find(g => g.copyIds.length === orderedSelected.length && g.copyIds.join('|') === selectedCopyKey),
    [groups, orderedSelected.length, selectedCopyKey],
  )

  const movingUnits = useMemo(() => groupMovingUnits(orderedSelected), [orderedSelected])
  const totalWidth = useMemo(() => movingUnits.reduce((sum, u) => sum + u.width, 0), [movingUnits])

  let rest: DisplayPlacement[] = placements.filter(isShelved).filter(p => !selectedBookSet.has(p.bookId))
  try {
    if (orderedBookIds.length) rest = settleShelfRemoval(placements, orderedBookIds, protection)
  } catch {
    // A lock above a selected stacked copy blocks leaving; previewGroupMove surfaces the message.
  }

  const destRowSaved = shelfRow(placements, shelf)
  const destUnits = shelfUnits(shelfRow(rest, shelf))
  const title = (copy: Placement) => booksById.get(copy.bookId)?.title ?? 'Book'
  const snapOptions = destUnits.flatMap(unit => {
    const first = unit.items[0]
    return (['before', 'after'] as const).map(side => ({
      key: side + first.copyId,
      label: `${side === 'before' ? 'Before' : 'After'} “${title(first)}” · ${unit.offset} mm`,
      target: { shelf, mode: 'snap', neighbor: first.copyId, side } as GroupDestination,
    }))
  })
  const snapOption = snapOptions.find(o => o.key === snap)

  const target: GroupDestination = snapOption
    ? snapOption.target
    : alignment === 'position'
      ? { shelf, mode: 'position', offset: offsetInput ? Number(offsetInput) : NaN }
      : { shelf, mode: 'align', alignment }

  let preview: GroupMovePreview | undefined
  let conflict = ''
  if (orderedBookIds.length >= 2) {
    try {
      preview = previewGroupMove(placements, orderedBookIds, target, protection, groups, config)
    } catch (cause) {
      if (!(cause instanceof PlacementConflict)) throw cause
      conflict = cause.message
    }
  }

  const intactAlternatives = useMemo(
    () => (conflict && orderedBookIds.length >= 2
      ? suggestGroupIntactAlternatives(placements, orderedBookIds, shelf, protection, true, config)
      : []),
    [conflict, orderedBookIds, placements, protection, shelf, config],
  )

  const displayedOffset = (snapOption || alignment !== 'position') && preview?.kind === 'ok'
    ? String(preview.startOffset)
    : offsetInput
  const maxOffset = Math.max(0, config.width - totalWidth)
  const shelfLocked = isShelfLocked(protection, shelf)
  const gaps = shelfGaps(protection, shelf)

  function clearPreviewState() {
    clearError()
    setAllowSplit(false)
  }

  function toggleBook(bookId: string) {
    clearPreviewState()
    setSnap('')
    setSelectedIds(prev => prev.includes(bookId) ? prev.filter(id => id !== bookId) : [...prev, bookId])
  }

  function toggleShelfSelection(shelfNum: number) {
    clearPreviewState()
    setSnap('')
    const row = shelfRow(placements, shelfNum)
    const shelfLockedHere = isShelfLocked(protection, shelfNum)
    const unlockedIds = shelfLockedHere ? row.map(p => p.bookId) : row.filter(p => !p.locked).map(p => p.bookId)
    const picks = unlockedIds.length ? unlockedIds : row.map(p => p.bookId)
    const allSelected = picks.length > 0 && picks.every(id => selectedBookSet.has(id))
    if (allSelected) {
      const remove = new Set(picks)
      setSelectedIds(prev => prev.filter(id => !remove.has(id)))
    } else {
      setSelectedIds(prev => [...new Set([...prev, ...picks])])
    }
  }

  function applySavedGroup(group: ShelfGroup, targetShelf?: number) {
    clearPreviewState()
    setSnap('')
    const members = group.copyIds
      .map(id => shelvedByCopy.get(id))
      .filter((copy): copy is Placement => !!copy)
    setSelectedIds(members.map(m => m.bookId))
    if (targetShelf !== undefined) setShelf(targetShelf)
    else if (members.length) setShelf(members[0].shelf)
    setAlignment('position')
    setOffsetInput(targetShelf !== undefined ? '0' : members.length ? String(members[0].offset) : '0')
  }

  function fineTune(next: string) {
    clearPreviewState()
    setAlignment('position')
    setSnap('')
    setOffsetInput(next)
  }

  const shiftsAt = (from: Placement[], after: Placement[], where: string) => from.flatMap(copy => {
    const next = after.find(p => p.copyId === copy.copyId)
    if (!next) return []
    return [
      ...(next.offset === copy.offset ? [] : [`“${title(copy)}” moves from ${copy.offset} to ${next.offset} mm.`]),
      ...((next.elevation ?? 0) === (copy.elevation ?? 0) ? [] : [
        `“${title(copy)}”${where} settles from ${copy.elevation ?? 0} to ${next.elevation ?? 0} mm up.`]),
    ]
  })

  const neighborShifts = preview?.kind === 'ok'
    ? preview.shelves.flatMap(s => {
      const beforeShelf = shelfRow(placements, s).filter(p => !selectedBookSet.has(p.bookId))
      const afterShelf = shelfRow(preview.after, s)
      return shiftsAt(beforeShelf, afterShelf, s === shelf ? '' : ` on Shelf ${s}`)
    })
    : []

  const splitSurfaces = preview?.kind === 'split-required' && preview.split
    ? preview.split.segments.map(seg =>
      seg.surface === 'desk' ? 'the reading desk' : `Shelf ${seg.surface}`,
    )
    : []
  const surfaceSummary = splitSurfaces.length > 1
    ? `${splitSurfaces.slice(0, -1).join(', ')} and ${splitSurfaces.at(-1)}`
    : splitSurfaces[0] ?? 'multiple shelves'

  const splitsSavedGroups = preview?.kind === 'ok' ? (preview.splitsGroups ?? []) : []
  const needsPartialGroupPermission = preview?.kind === 'ok' && !preview.unchanged && splitsSavedGroups.length > 0
  const needsSplitPermission = (preview?.kind === 'split-required' && !!preview.split) || needsPartialGroupPermission

  const canConfirm = !saving && orderedBookIds.length >= 2 && !conflict && !!preview && (
    (preview.kind === 'ok' && !preview.unchanged && (!needsPartialGroupPermission || allowSplit)) ||
    (preview.kind === 'split-required' && !!preview.split && allowSplit)
  )

  const confirmLabel = saving
    ? 'Saving…'
    : needsSplitPermission
      ? 'Confirm split move'
      : alignment !== 'position' && orderedSelected.every(p => p.shelf === shelf)
        ? 'Confirm alignment'
        : 'Confirm move'

  return (
    <div className="editor group-editor">
      <h3 ref={heading} tabIndex={-1}>
        <Layers size={20} aria-hidden /> Move or align a group
      </h3>

      {!!groups?.length && (
        <div className="saved-groups" role="group" aria-label="Saved groups">
          <strong>Saved groups</strong>
          <div className="saved-group-list">
            {groups.map((group, idx) => {
              const members = group.copyIds
                .map(id => shelvedByCopy.get(id))
                .filter((p): p is Placement => !!p)
              const label = group.name ?? `Group ${idx + 1}`
              const names = members.map(m => `“${title(m)}”`).join(', ')
              return (
                <div className="saved-group-item" key={group.id}>
                  <div>
                    <strong><bdi>{label}</bdi></strong>
                    <span>{members.length} books: <bdi>{names}</bdi></span>
                  </div>
                  <div className="saved-group-actions">
                    <button type="button" className="secondary" disabled={saving}
                      aria-label={`Select ${label}`} onClick={() => applySavedGroup(group)}>
                      Select group
                    </button>
                    <button type="button" className="secondary" disabled={saving} aria-label={`Coordinate series ${label}`}
                      onClick={() => coordinate(members.map(m => m.bookId), group.id)}>
                      Coordinate series
                    </button>
                    <button type="button" className="secondary" disabled={saving}
                      aria-label={`Ungroup ${label}`} onClick={() => {
                        clearPreviewState()
                        ungroup(group.id)
                      }}>
                      Ungroup
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      <div className="group-picker" role="group" aria-label="Select books to move together">
        <div className="group-picker-head">
          <strong>Select books ({orderedSelected.length} selected)</strong>
          {orderedSelected.length > 0 && (
            <button type="button" className="secondary" disabled={saving} onClick={() => {
              clearPreviewState()
              setSelectedIds([])
            }}>Clear selection</button>
          )}
        </div>
        {shelfNumbers(config).map(number => {
          const row = shelfRow(placements, number)
          if (!row.length) return null
          const rowLocked = isShelfLocked(protection, number)
          const picks = (rowLocked ? row : row.filter(p => !p.locked)).map(p => p.bookId)
          const allRowSelected = (picks.length ? picks : row.map(p => p.bookId)).every(id => selectedBookSet.has(id))
          return (
            <div className="group-shelf" key={number}>
              <div className="group-shelf-head">
                <span>Shelf {number}{rowLocked ? ' · Locked' : ''}</span>
                <button type="button" className="secondary" disabled={saving}
                  onClick={() => toggleShelfSelection(number)}>
                  {allRowSelected ? `Deselect Shelf ${number}` : `Select Shelf ${number}`}
                </button>
              </div>
              <ul className="group-volumes">
                {row.map(copy => {
                  const book = booksById.get(copy.bookId)
                  if (!book) return null
                  const savedGroup = groupOf(groups, copy.copyId)
                  const copyLocked = !!(copy.locked || rowLocked)
                  return (
                    <li className="group-volume" key={copy.copyId}>
                      <label className="group-check">
                        <input
                          type="checkbox"
                          checked={selectedBookSet.has(copy.bookId)}
                          disabled={saving}
                          onChange={() => toggleBook(copy.bookId)}
                        />
                        <span>
                          <strong><bdi>{book.title}</bdi></strong>
                          <small>
                            {locationName(copy)}
                            {copyLocked && <> · <Lock size={11} aria-hidden /> Locked</>}
                            {savedGroup && <> · {savedGroup.name ? `Group “${savedGroup.name}”` : 'Grouped'}</>}
                          </small>
                        </span>
                      </label>
                      <button
                        type="button"
                        className="secondary group-inspect"
                        aria-label={`Inspect ${book.title}`}
                        disabled={saving}
                        onClick={event => {
                          inspectTrigger.current = event.currentTarget
                          setInspectingBook(book)
                        }}
                      >
                        Inspect
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        })}
      </div>

      {orderedSelected.length >= 2 && (
        matchingGroup ? (
          <div className="save-group-bar">
            <span>Saved group{matchingGroup.name ? `: “${matchingGroup.name}”` : ''}</span>
            <button type="button" className="secondary" disabled={saving}
              onClick={() => coordinate(orderedBookIds, matchingGroup.id)}>Coordinate series</button>
          </div>
        ) : (
          <div className="save-group-bar">
            <label>Group name (optional)
              <input
                type="text"
                dir="auto"
                value={groupName}
                disabled={saving}
                placeholder="e.g. Earthsea"
                onChange={e => setGroupName(e.target.value)}
              />
            </label>
            <button type="button" className="secondary" disabled={saving} onClick={() => {
              clearPreviewState()
              saveGroup(orderedBookIds, groupName)
              setGroupName('')
            }}>Save group</button>
            <button type="button" className="secondary" disabled={saving}
              onClick={() => coordinate(orderedBookIds)}>Coordinate series</button>
          </div>
        )
      )}

      {preview?.kind === 'split-required' && preview.split ? (
        <div className="split-previews">
          {preview.split.segments.map(seg => {
            if (seg.surface === 'desk') {
              const deskTitle = booksById.get(seg.bookIds[0])?.title ?? ''
              return (
                <p className="split-desk-note" key="desk">
                  <strong>Reading desk · Split preview:</strong> “<bdi>{deskTitle}</bdi>” moves flat to the reading desk.
                </p>
              )
            }
            const segShelf = seg.surface
            const segLocked = isShelfLocked(protection, segShelf)
            return (
              <div className="editor-row" key={segShelf}>
                <strong>Shelf {segShelf}{segLocked ? ' · Locked' : ''} · Split preview</strong>
                <div className="shelf" role="group" aria-label={`Shelf ${segShelf} split preview`} data-locked={segLocked || undefined}
                  {...shelfProps(config, segShelf)}>
                  <ShelfDividers config={config} shelf={segShelf} />
                  <Spines
                    books={books}
                    placements={shelfRow(preview.split!.placements, segShelf)}
                    highlights={selectedBookSet}
                    config={config}
                  />
                  <ReservedGaps gaps={shelfGaps(protection, segShelf)} config={config} />
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="editor-row">
          <strong>
            Shelf {shelf}{shelfLocked ? ' · Locked' : ''} · {preview?.kind === 'ok' ? 'Preview' : 'Saved positions'}
          </strong>
          <div className="shelf" role="group" aria-label="Group shelf arrangement" data-locked={shelfLocked || undefined}
            {...shelfProps(config, shelf)}>
            <ShelfDividers config={config} shelf={shelf} />
            <Spines
              books={books}
              placements={preview?.kind === 'ok' ? preview.row : destRowSaved}
              highlights={preview?.kind === 'ok' ? selectedBookSet : undefined}
              config={config}
            />
            <ReservedGaps gaps={gaps} config={config} />
          </div>
        </div>
      )}

      <div className="adjust">
        <label className="shelf-select">Destination shelf
          <select value={shelf} disabled={saving} onChange={event => {
            clearPreviewState()
            setShelf(Number(event.target.value))
            setSnap('')
            setOffsetInput('0')
          }}>
            {shelfNumbers(config).map(n => <option key={n} value={n}>Shelf {n}</option>)}
          </select>
        </label>
        <label>Alignment
          <select value={alignment} disabled={saving || orderedBookIds.length < 2} onChange={event => {
            clearPreviewState()
            setSnap('')
            setAlignment(event.target.value as AlignOption)
          }}>
            <option value="position">Pack at offset</option>
            <option value="left">Align left</option>
            <option value="center">Align center</option>
            <option value="right">Align right</option>
            <option value="distribute">Distribute evenly</option>
          </select>
        </label>
        <label>Snap beside
          <select value={snap} disabled={saving || orderedBookIds.length < 2 || !snapOptions.length} onChange={event => {
            clearPreviewState()
            setAlignment('position')
            setSnap(event.target.value)
          }}>
            <option value="">None</option>
            {snapOptions.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
          </select>
        </label>
        <div>
          <label htmlFor="group-offset">From left (mm)</label>
          <div className="stepper">
            <button type="button" className="secondary"
              disabled={saving || orderedBookIds.length < 2 || Number(displayedOffset) <= 0}
              aria-label="Move group left 1 mm"
              onClick={() => fineTune(String(Math.max(0, Number(displayedOffset) - 1)))}>
              <Minus size={18} />
            </button>
            <input id="group-offset" type="number" inputMode="numeric" min="0" max={maxOffset}
              disabled={saving || orderedBookIds.length < 2}
              value={displayedOffset}
              onChange={event => fineTune(event.target.value)} />
            <button type="button" className="secondary"
              disabled={saving || orderedBookIds.length < 2 || Number(displayedOffset) >= maxOffset}
              aria-label="Move group right 1 mm"
              onClick={() => fineTune(String(Math.min(maxOffset, Number(displayedOffset) + 1)))}>
              <Plus size={18} />
            </button>
          </div>
        </div>
      </div>

      <div className="change-summary" aria-live="polite" aria-atomic="true">
        {orderedBookIds.length < 2 ? (
          'Select at least two shelved books to move or align them together.'
        ) : conflict ? (
          <>
            <strong>{conflict}</strong>
            {intactAlternatives.length > 0 && (
              <div className="alternatives">
                {intactAlternatives.map(alt => (
                  <button type="button" className="secondary" key={`${alt.shelf}-${alt.offset}`}
                    disabled={saving} onClick={() => {
                      clearPreviewState()
                      setShelf(alt.shelf)
                      setAlignment('position')
                      setSnap('')
                      setOffsetInput(String(alt.offset))
                    }}>
                    Move intact to Shelf {alt.shelf} ({alt.offset} mm)
                  </button>
                ))}
              </div>
            )}
          </>
        ) : preview?.kind === 'split-required' ? (
          <>
            <strong>{preview.reason}</strong>
            {preview.intact.length > 0 && (
              <div className="alternatives">
                {preview.intact.map(alt => (
                  <button type="button" className="secondary" key={`${alt.shelf}-${alt.offset}`}
                    disabled={saving} onClick={() => {
                      clearPreviewState()
                      setShelf(alt.shelf)
                      setAlignment('position')
                      setSnap('')
                      setOffsetInput(String(alt.offset))
                    }}>
                    Move intact to Shelf {alt.shelf} ({alt.offset} mm)
                  </button>
                ))}
              </div>
            )}
            {preview.split ? (
              <div className="split-prompt">
                <p>Splitting this group keeps relative order across:</p>
                <ul className="split-list">
                  {preview.split.segments.map(seg => {
                    const titles = seg.bookIds.map(id => `“${booksById.get(id)?.title ?? ''}”`).join(', ')
                    return (
                      <li key={String(seg.surface)}>
                        {seg.surface === 'desk'
                          ? <><strong>Reading desk:</strong> <bdi>{titles}</bdi></>
                          : <><strong>Shelf {seg.surface}:</strong> <bdi>{titles}</bdi> ({seg.offset}–{(seg.offset ?? 0) + (seg.width ?? 0)} mm)</>}
                      </li>
                    )
                  })}
                </ul>
                <label className="split-permission">
                  <input type="checkbox" checked={allowSplit} disabled={saving}
                    onChange={e => setAllowSplit(e.target.checked)} />
                  Allow splitting this group across {surfaceSummary}
                </label>
              </div>
            ) : (
              <p>No split arrangement can fit every book in this group right now. Choose fewer books, unlock a shelf, or release a reserved gap.</p>
            )}
          </>
        ) : preview?.kind === 'ok' ? (
          preview.unchanged ? (
            'Choose a destination shelf, alignment, or offset to preview moving this group.'
          ) : (
            <>
              <strong>
                {alignment === 'distribute'
                  ? `Distribute ${orderedBookIds.length} books on Shelf ${shelf} (${preview.startOffset}–${preview.endOffset} mm).`
                  : `Move ${orderedBookIds.length} books together to Shelf ${shelf}, ${preview.startOffset}–${preview.endOffset} mm.`}
              </strong>
              <p>Order: {preview.orderedBookIds.map(id => `“${booksById.get(id)?.title ?? ''}”`).join(' → ')}</p>
              {neighborShifts.length > 0
                ? neighborShifts.map((shift, i) => <p key={i}>{shift}</p>)
                : <p>No other books move.</p>}
              <p className="clearance">
                <span>Group width {preview.totalWidth} of {config.width} mm</span>
                <span>Span {preview.startOffset}–{preview.endOffset} mm</span>
              </p>
              {needsPartialGroupPermission && (
                <div className="split-prompt">
                  <p>
                    Moving only part of{' '}
                    {splitsSavedGroups.length === 1
                      ? `saved group${splitsSavedGroups[0].name ? ` “${splitsSavedGroups[0].name}”` : ''}`
                      : 'saved groups'}{' '}
                    splits it across shelves.
                  </p>
                  {splitsSavedGroups.length === 1 && (
                    <div className="alternatives">
                      <button type="button" className="secondary" disabled={saving}
                        onClick={() => applySavedGroup(splitsSavedGroups[0], shelf)}>
                        Select full group
                      </button>
                    </div>
                  )}
                  <label className="split-permission">
                    <input type="checkbox" checked={allowSplit} disabled={saving}
                      onChange={e => setAllowSplit(e.target.checked)} />
                    Allow splitting{' '}
                    {splitsSavedGroups.length === 1
                      ? `saved group${splitsSavedGroups[0].name ? ` “${splitsSavedGroups[0].name}”` : ''}`
                      : 'saved groups'}{' '}
                    across shelves
                  </label>
                </div>
              )}
            </>
          )
        ) : null}
      </div>

      <div className="placement">
        <button type="button" className="secondary" disabled={saving} onClick={cancel}>Cancel</button>
        <button type="button" disabled={!canConfirm}
          onClick={() => confirm(orderedBookIds, target, allowSplit)}>
          {confirmLabel}
        </button>
      </div>

      {inspectingBook && (
        <CatalogInspection
          library={catalog}
          book={inspectingBook}
          backLabel="Back to group"
          exit={() => {
            setInspectingBook(undefined)
            requestAnimationFrame(() => inspectTrigger.current?.focus())
          }}
        />
      )}
    </div>
  )
}
