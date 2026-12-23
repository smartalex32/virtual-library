import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react'
import { intendedVolumes, volumes } from './display'
import { FocusButton } from './ShelfFocus'
import { Carry, type Carrying } from './Carry'
import { Explore } from './Explore'
import { BookCopy, Layers, Lock, Map as MapIcon, Plus, Redo2, Route, Ruler, SlidersHorizontal, Undo2 } from 'lucide-react'
import { caseConfig, saveShelfGroup, ShelfHistory, ungroupCopies, type CompletedBook, type GuestLibrary } from './catalog'
import { previewArrivals } from './destinations'
import { CustomizeBookcaseDialog } from './CustomizeBookcaseDialog'
import { ReservedGaps, ShelfDividers, ShelfEditor, shelfProps, Spines } from './ShelfEditor'
import { FloorPlanDialog } from './FloorPlanDialog'
import { GroupEditor } from './GroupEditor'
import { OrganizeDialog } from './OrganizeDialog'
import { SeriesCoordinatorDialog } from './SeriesCoordinatorDialog'
import { DestinationsDialog } from './DestinationsDialog'
import { ShelfProtectionDialog } from './ShelfProtectionDialog'
import { ReadingError } from './reading'
import { bindingCssVars, bindingDataAttrs, initialDimensionsFor, resolveBinding } from './binding'
import { FormatMark } from './FormatMark'
import {
  casePlacements, caseShelves, caseView, hasOpenQuickSlot, isDefaultDimensions, isShelved, isShelfLocked, locationName,
  placementCaseId, placeName, PlacementConflict, shelfGaps, shelfRow, type Destination, type GroupDestination, type Position,
} from './nook'
import { activeBookcases, bookcaseDimensions3D, bookcaseLocation, DEFAULT_BOOKCASE_ID } from './scene/layout'
import armchair from './armchair.svg'
import table from './table.svg'
import './nook.css'

type Props = {
  history?: never
  demo: true
  library: GuestLibrary
  carrying?: never
  carry?: never
  selected?: never
  grouping?: never
  onGrouping?: never
  onCancel?: never
  onSaved?: never
} | {
  history: ShelfHistory
  demo?: false
  library: GuestLibrary
  carrying?: Carrying
  carry: (value?: Carrying) => void
  selected?: CompletedBook
  grouping?: boolean
  onGrouping?: (active: boolean) => void
  onCancel: () => void
  onSaved: (library: GuestLibrary) => void
}

export function ReadingNook({
  library: catalog, history = new ShelfHistory(), selected, grouping = false, onGrouping, carrying, carry, onCancel, onSaved, demo,
}: Props) {
  const titleId = useId()
  // Both views use the same volume keys. Keep work totals independent of this projection.
  const room3d = useMemo(() => ({
    books: intendedVolumes(catalog.books).map(volume => volume.book),
    placements: catalog.placements,
    protection: catalog.protection,
    groups: catalog.groups,
    ...(catalog.bookcases ? { bookcases: catalog.bookcases } : {}),
  }), [catalog])
  const bookcases = activeBookcases(catalog.bookcases)
  const [chosenCase, setChosenCase] = useState<string>()
  const [planning, setPlanning] = useState(false)
  const planTrigger = useRef<HTMLButtonElement>(null)
  const [customizing, setCustomizing] = useState(false)
  const customizeTrigger = useRef<HTMLButtonElement>(null)
  // A book already on a shelf is edited in its own bookcase.
  const selectedCopy = catalog.placements.find(p => p.bookId === (selected ?? carrying?.book)?.id)
  const active = bookcases.find(entry => entry.id === (selectedCopy && isShelved(selectedCopy)
    ? placementCaseId(selectedCopy) : chosenCase)) ?? bookcases[0]
  const activeId = active?.id ?? DEFAULT_BOOKCASE_ID
  // The organizer works on one bookcase at a time. The room and the catalog see them all.
  const library = useMemo(() => caseView(room3d, activeId), [room3d, activeId])
  const seriesView = useMemo(() => caseView(catalog, activeId), [catalog, activeId])
  const { books, placements } = library
  const config = caseConfig(catalog, activeId)
  const [precise, setPrecise] = useState(false)
  const [protecting, setProtecting] = useState(false)
  const [organizing, setOrganizing] = useState(false)
  const [destinationsSection, setDestinationsSection] = useState<'rules' | 'arrivals' | null>(null)
  const [series, setSeries] = useState<{ bookIds?: string[]; groupId?: string }>()
  const seriesReturn = useRef<HTMLElement | null>(null)
  const protectTrigger = useRef<HTMLButtonElement>(null)
  const organizeTrigger = useRef<HTMLButtonElement>(null)
  const destinationsTrigger = useRef<HTMLButtonElement>(null)
  const groupTrigger = useRef<HTMLButtonElement>(null)
  const arrivals = useMemo(() => (demo ? undefined : previewArrivals(catalog, { modeFilter: 'all', caseId: active?.id })),
    [catalog, demo, active?.id])
  const current = placements.find(p => p.bookId === selected?.id)
  const selectedDimensions = selected && !current ? initialDimensionsFor(selected, selected.id) : undefined
  const resolvedSelected = selected ? resolveBinding(selected) : undefined
  const desk = placements.find(p => !isShelved(p))
  const deskBook = books.find(b => b.id === desk?.bookId)
  const resolvedDesk = deskBook ? resolveBinding(deskBook) : undefined
  const shelvedCount = placements.filter(isShelved).length
  const editing = precise || !!current ||
    (!!selectedDimensions && !isDefaultDimensions(selectedDimensions)) ||
    (!!selected && caseShelves(config).every(row =>
      row.every(position => !hasOpenQuickSlot(placements, library.protection, position, config, selectedDimensions)),
    ))
  const [preview, setPreview] = useState<Position>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState<{ library: GuestLibrary; text: string }>()
  const room = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!selected) return
    setNotice(undefined)
    setError('')
    const control = room.current?.querySelector<HTMLElement>('select:enabled, input:enabled, .placement button:enabled')
    const panel = room.current?.querySelector('.editor') ?? room.current
    panel?.scrollIntoView({ block: 'center' })
    control?.focus()
  }, [selected, editing])

  function reset() {
    setPrecise(false)
    setPreview(undefined)
    setError('')
  }

  useEffect(() => {
    if (carrying) {
      setError('')
      setNotice(undefined)
    }
  }, [carrying])

  function cancelCarry() {
    if (saving) return
    setError('')
    setNotice(undefined)
    carry?.()
    if (!carrying?.inExplore) room.current?.focus()
  }

  function cancel() {
    reset()
    onCancel?.()
  }

  function cancelGroup() {
    setError('')
    onGrouping?.(false)
    requestAnimationFrame(() => groupTrigger.current?.focus())
  }

  async function saveGroupMove(bookIds: string[], target: GroupDestination, allowSplit: boolean) {
    if (!onSaved || saving) return
    setSaving(true)
    setError('')
    setNotice(undefined)
    try {
      const saved = await history.confirmGroup(placements, bookIds, target, library.protection, {
        allowSplit,
        groups: library.groups,
      }, config)
      const movedSurfaces = new Set(
        bookIds
          .map(id => saved.placements.find(p => p.bookId === id))
          .filter((p): p is NonNullable<typeof p> => !!p)
          .map(p => (isShelved(p) ? p.shelf : 'desk')),
      )
      const text = movedSurfaces.size > 1
        ? `Moved ${bookIds.length} grouped books across surfaces in order.`
        : `Moved ${bookIds.length} books as a group to Shelf ${target.shelf}.`
      onGrouping?.(false)
      setNotice({ library: saved, text })
      onSaved(saved)
      room.current?.focus()
    } catch (cause) {
      setError(cause instanceof PlacementConflict ? cause.message :
        'Group placement not saved. Free up device space without clearing site data, then retry.')
    } finally {
      setSaving(false)
    }
  }

  function coordinate(bookIds?: string[], groupId?: string) {
    seriesReturn.current = document.activeElement as HTMLElement | null
    setError('')
    setNotice(undefined)
    setSeries({ bookIds, groupId })
  }

  async function persistGroup(bookIds: string[], name?: string) {
    if (!onSaved || saving) return
    setSaving(true)
    setError('')
    setNotice(undefined)
    try {
      const saved = await saveShelfGroup(bookIds, name)
      setNotice({ library: saved, text: name?.trim() ? `Saved group “${name.trim()}”.` : 'Saved group.' })
      onSaved(saved)
    } catch (cause) {
      setError(cause instanceof PlacementConflict ? cause.message :
        'Group not saved. Free up device space without clearing site data, then retry.')
    } finally {
      setSaving(false)
    }
  }

  async function removeSavedGroup(groupId: string) {
    if (!onSaved || saving) return
    setSaving(true)
    setError('')
    setNotice(undefined)
    try {
      const saved = await ungroupCopies(groupId)
      setNotice({ library: saved, text: 'Group removed. Books stayed in place.' })
      onSaved(saved)
    } catch (cause) {
      setError(cause instanceof PlacementConflict ? cause.message :
        'Group change not saved. Free up device space without clearing site data, then retry.')
    } finally {
      setSaving(false)
    }
  }

  async function save(action: Destination | 'undo' | 'redo' | 'desk', deskBookId?: string) {
    if (!onSaved || saving) return
    setSaving(true)
    setError('')
    setNotice(undefined)
    try {
      let saved: GuestLibrary
      let text: string
      if (action === 'desk') {
        const targetBook = deskBookId ? books.find(b => b.id === deskBookId)! : carrying!.book
        saved = await history.toDesk(placements, targetBook.id, library.protection)
        text = `Moved “${targetBook.title}” to the reading desk.`
      } else if (typeof action === 'string') {
        saved = await history[action]()
        text = action === 'undo' ? 'Shelf change undone.' : 'Shelf change redone.'
      } else {
        saved = await history.confirm(placements, selected!.id, action, library.protection, selectedDimensions, activeId, config)
        const copy = saved.placements.find(p => p.bookId === selected!.id)!
        text = `${current ? 'Moved' : 'Placed'} “${selected!.title}” on ${placeName(copy, saved.bookcases)}.`
      }
      reset()
      setNotice({ library: saved, text })
      onSaved(saved)
      if (!carrying?.inExplore) room.current?.focus()
    } catch (cause) {
      setError(cause instanceof PlacementConflict ? cause.message :
        'Placement not saved. Free up device space without clearing site data, then retry.')
    } finally {
      setSaving(false)
    }
  }

  async function unshelve() {
    if (!onSaved || saving || !selected || !current) return
    const work = catalog.books.find(book => volumes(book).some(v => v.book.id === selected.id))
    if (!work) return
    setSaving(true)
    setError('')
    setNotice(undefined)
    try {
      const saved = await history.display(catalog, work.id, { type: 'unshelve', bookId: selected.id })
      const settled = saved.placements.filter(p => {
        const was = placements.find(old => old.copyId === p.copyId)
        return was && isShelved(was) && isShelved(p) && (was.elevation ?? 0) !== (p.elevation ?? 0)
      }).length
      const text = `Unshelved “${selected.title}”.` + (settled
        ? ` ${settled === 1 ? 'The book above it settled' : `${settled} books above it settled`} down the stack.`
        : '')
      reset()
      setNotice({ library: saved, text })
      onSaved(saved)
      room.current?.focus()
    } catch (cause) {
      setError(cause instanceof PlacementConflict || cause instanceof ReadingError ? cause.message :
        'Change not saved. Free up device space without clearing site data, then retry.')
    } finally {
      setSaving(false)
    }
  }

  function openPlan() {
    setError('')
    setNotice(undefined)
    setPlanning(true)
  }

  const panel = carrying && <Carry library={room3d} carrying={carrying} error={error}
    saving={saving} cancel={cancelCarry} confirm={() => save('desk')} />

  return (
    <section className="nook" aria-labelledby={titleId} ref={room} tabIndex={-1}
      onKeyDown={event => {
        if (event.key !== 'Escape' || saving) return
        if (selected) cancel()
        else if (grouping) cancelGroup()
        if (carrying && !carrying.inExplore) cancelCarry()
      }}>
      <div className="nook-heading">
        <h2 id={titleId}>Reading Nook</h2>
        <span>{catalog.placements.length} on display</span>
        {!selected && !grouping && <div className="nook-actions">
          {!demo && !carrying && <button ref={planTrigger} className="secondary floorplan-trigger" aria-haspopup="dialog" onClick={openPlan}>
            <MapIcon size={17} aria-hidden />Floor plan
          </button>}
          {!demo && !carrying && active && <button ref={customizeTrigger} className="secondary customize-trigger" aria-haspopup="dialog" onClick={() => {
            setError('')
            setNotice(undefined)
            setCustomizing(true)
          }}>
            <Ruler size={17} aria-hidden />Customize bookcase
          </button>}
          {!demo && !carrying && active && <button ref={protectTrigger} className="secondary protect-trigger" onClick={() => setProtecting(true)}>
            <Lock size={17} aria-hidden />Protect shelves
          </button>}
          {!demo && !carrying && (books.length > 0 || !!catalog.collections?.length || !!catalog.placementRules) && (
            <button ref={destinationsTrigger} className="secondary destinations-trigger" aria-haspopup="dialog" onClick={() => {
              setError('')
              setNotice(undefined)
              setDestinationsSection('rules')
            }}>
              <Route size={17} aria-hidden />Destinations &amp; arrivals
            </button>
          )}
          {!demo && !carrying && active && books.length > 0 && (
            <button ref={organizeTrigger} className="secondary organize-trigger" aria-haspopup="dialog" onClick={() => {
              setError('')
              setNotice(undefined)
              setOrganizing(true)
            }}>
              <SlidersHorizontal size={17} aria-hidden />Organize shelves
            </button>
          )}
          {!demo && !carrying && shelvedCount >= 2 && (
            <button ref={groupTrigger} className="secondary group-trigger" onClick={() => {
              setError('')
              setNotice(undefined)
              onGrouping?.(true)
            }}>
              <Layers size={17} aria-hidden />Move group
            </button>
          )}
          {!demo && !carrying && shelvedCount >= 2 && (
            <button className="secondary series-trigger" aria-haspopup="dialog" onClick={() => coordinate()}>
              <BookCopy size={17} aria-hidden />Coordinate series
            </button>
          )}
          {!carrying && active && <FocusButton library={catalog} caseId={activeId} history={demo ? undefined : history} onSaved={demo ? undefined : onSaved}
            onCarry={carry && (book => carry({ book, inExplore: false }))} />}
          {(!carrying || carrying.inExplore) && <Explore library={room3d} catalog={catalog} caseId={activeId} demo={demo}
            history={demo ? undefined : history} onSaved={demo ? undefined : onSaved}
            onCarry={carry && (book => carry({ book, inExplore: true }))}
            panel={panel} saving={saving} cancelCarry={cancelCarry} />}
        </div>}
      </div>
      {!demo && active && (
        <div className="bookcase-bar" role="group" aria-label="Bookcase on view">
          {bookcases.length > 1 && !grouping && !(selectedCopy && isShelved(selectedCopy)) && bookcases.map(entry => (
            <button key={entry.id} className="secondary" aria-pressed={entry === active} disabled={saving}
              onClick={() => { reset(); setChosenCase(entry.id) }}>
              {entry.name} · {casePlacements(catalog.placements, entry.id).length}
            </button>
          ))}
          <span aria-live="polite">{bookcaseLocation(active)}</span>
        </div>
      )}
      {grouping ? <GroupEditor catalog={catalog} library={library} config={config} saving={saving}
        confirm={saveGroupMove} saveGroup={persistGroup} ungroup={removeSavedGroup}
        cancel={cancelGroup} clearError={() => setError('')} coordinate={coordinate} />
        : selected && editing ? <ShelfEditor key={activeId} {...library} config={config} selected={selected} start={current && isShelved(current) ? current : preview}
        initialDimensions={selectedDimensions}
        saving={saving} confirm={save} onDesk={() => save('desk', selected.id)}
        onUnshelve={current ? unshelve : undefined} cancel={cancel} clearError={() => setError('')} /> : <>
        {selected && <p id="instructions">Choose an open position for <strong>“{selected.title}”</strong>.</p>}
        <div className="room" role={selected ? 'radiogroup' : 'group'}
          aria-label="Bookcase" aria-describedby={selected ? 'instructions' : undefined}>
          <img src={armchair} alt="Armchair by an arched window" />
          {!active ? <div className="no-bookcase">
            <p><strong>No bookcase stands here.</strong> Your books are safe in the catalog.</p>
            {!demo && !carrying && !selected && <button onClick={openPlan}>Add bookcase</button>}
          </div> : <div className="bookcase" data-finish={config.finish} style={{
            '--case-scale': bookcaseDimensions3D(config).outerWidth / bookcaseDimensions3D().outerWidth,
          } as CSSProperties}>
            {caseShelves(config).map((row, shelfIndex) => {
              const shelfNum = shelfIndex + 1
              const { style, ...finish } = shelfProps(config, shelfNum)
              const locked = isShelfLocked(library.protection, shelfNum)
              const gaps = shelfGaps(library.protection, shelfNum)
              return (
                <div className="shelf" key={shelfNum} data-locked={locked || undefined} {...finish}
                  style={{ ...style, gridTemplateColumns: `repeat(${Math.floor(config.width / 30)}, ${3000 / config.width}%)` }}>
                  <ShelfDividers config={config} shelf={shelfNum} />
                  <Spines books={books} placements={shelfRow(placements, shelfNum)} config={config} />
                  <ReservedGaps gaps={gaps} config={config} />
                  {locked && (
                    <span className="shelf-lock-badge" role="img" aria-label={`Shelf ${shelfNum} locked`} title={`Shelf ${shelfNum} locked`}>
                      <Lock size={12} aria-hidden />
                    </span>
                  )}
                  {selected && row.map(position => {
                    if (!hasOpenQuickSlot(placements, library.protection, position, config, selectedDimensions)) return null
                    const name = locationName(position)
                    return (
                      <label className="space" key={name} style={{ gridColumn: position.offset / 30 + 1 }}>
                        <input type="radio" name="position" aria-label={name}
                          checked={position.shelf === preview?.shelf && position.offset === preview.offset} disabled={saving}
                          onChange={() => { setPreview(position); setError('') }} />
                        {position.shelf === preview?.shelf && position.offset === preview.offset
                          ? <span className="spine" data-binding={parseInt(selected.id[0], 16) % 3}
                            style={resolvedSelected ? bindingCssVars(resolvedSelected) : undefined}
                            {...(resolvedSelected ? bindingDataAttrs(resolvedSelected) : {})}
                            aria-hidden="true">
                            <bdi>{selected.title}</bdi>
                            <FormatMark format={resolvedSelected?.resolvedFormat} size={10} className="spine-format-mark" />
                          </span>
                          : <Plus size={16} aria-hidden="true" />}
                      </label>
                    )
                  })}
                </div>
              )
            })}
          </div>}
          <div className="desk">
            <img src={table} alt="Side table used as a reading desk, with a lamp and a potted plant" />
            {deskBook && <span role="img" aria-label={`Reading desk · ${deskBook.title} by ${deskBook.author}`}
              style={resolvedDesk ? bindingCssVars(resolvedDesk) : undefined}
              {...(resolvedDesk ? bindingDataAttrs(resolvedDesk) : {})}
              data-binding={parseInt(deskBook.id[0], 16) % 3} />}
          </div>
        </div>
        {carrying ? (!carrying.inExplore && panel) : selected ? (
          <div className="placement">
            <p aria-live="polite">{preview ? locationName(preview) : 'No position selected'}</p>
            <button className="secondary" disabled={saving} onClick={cancel}>Cancel</button>
            <button disabled={!preview || saving} onClick={() => save(preview!)}>
              {saving ? 'Saving…' : 'Confirm placement'}
            </button>
            <button className="secondary" disabled={saving} onClick={() => {
              setError('')
              setPrecise(true)
            }}>Snap or fine-tune</button>
          </div>
        ) : <div className="placement">
          <div className="notice" aria-live="polite">
            {deskBook && <strong>Reading desk · <bdi>{deskBook.title}</bdi></strong>}
            {notice?.library === catalog && <p>{notice.text}</p>}
          </div>
          {(history.canUndo || history.canRedo) && <>
            <button className="secondary" disabled={saving || !history.canUndo} onClick={() => save('undo')}>
              <Undo2 size={17} aria-hidden />Undo
            </button>
            <button className="secondary" disabled={saving || !history.canRedo} onClick={() => save('redo')}>
              <Redo2 size={17} aria-hidden />Redo
            </button>
          </>}
        </div>}
        {!demo && !selected && !grouping && !carrying && arrivals &&
          (arrivals.readyCount > 0 || arrivals.reviewRequiredCount > 0) && (
          <div className="arrivals-bar">
            <p>
              {arrivals.readyCount > 0 && (
                <>
                  <strong>{arrivals.readyCount}</strong>{' '}
                  {arrivals.readyCount === 1 ? 'waiting copy has' : 'waiting copies have'} a suggested shelf placement.
                </>
              )}
              {arrivals.readyCount > 0 && arrivals.reviewRequiredCount > 0 && ' '}
              {arrivals.reviewRequiredCount > 0 && (
                <>
                  <strong>{arrivals.reviewRequiredCount}</strong>{' '}
                  {arrivals.reviewRequiredCount === 1 ? 'book needs' : 'books need'} destination review.
                </>
              )}
            </p>
            <button
              type="button"
              className="secondary"
              aria-haspopup="dialog"
              onClick={() => {
                setError('')
                setNotice(undefined)
                setDestinationsSection('arrivals')
              }}
            >
              Review arrivals
            </button>
          </div>
        )}
      </>}
      {!carrying && error && <div role="alert">{error}</div>}
      {planning && !demo && !selected && !grouping && !carrying && (
        <FloorPlanDialog
          library={catalog}
          history={history}
          caseId={active?.id}
          onCase={setChosenCase}
          onSaved={(saved, text) => {
            setNotice({ library: saved, text })
            onSaved?.(saved)
          }}
          exit={() => {
            setPlanning(false)
            requestAnimationFrame(() => planTrigger.current?.focus())
          }}
        />
      )}
      {customizing && !demo && !selected && !grouping && !carrying && (
        <CustomizeBookcaseDialog
          library={catalog}
          history={history}
          caseId={activeId}
          onCase={setChosenCase}
          onSaved={(saved, text) => {
            setNotice({ library: saved, text })
            onSaved?.(saved)
            setCustomizing(false)
            requestAnimationFrame(() => customizeTrigger.current?.focus())
          }}
          exit={() => {
            setCustomizing(false)
            requestAnimationFrame(() => customizeTrigger.current?.focus())
          }}
        />
      )}
      {protecting && !demo && !selected && !grouping && !carrying && (
        <ShelfProtectionDialog
          key={activeId}
          library={library}
          caseId={activeId}
          history={history}
          onSaved={(saved, text) => {
            if (text) setNotice({ library: saved, text })
            onSaved?.(saved)
          }}
          exit={() => {
            setProtecting(false)
            requestAnimationFrame(() => protectTrigger.current?.focus())
          }}
        />
      )}
      {series && !demo && !selected && !carrying && (
        <SeriesCoordinatorDialog
          library={seriesView}
          catalog={catalog}
          caseId={activeId}
          history={history}
          initialBookIds={series.bookIds}
          initialGroupId={series.groupId}
          onSaved={(saved, text) => {
            setNotice({ library: saved, text })
            onSaved?.(saved)
          }}
          exit={() => {
            setSeries(undefined)
            requestAnimationFrame(() => seriesReturn.current?.focus())
          }}
        />
      )}
      {organizing && !demo && !selected && !grouping && !carrying && (
        <OrganizeDialog
          library={catalog}
          caseId={activeId}
          history={history}
          onSaved={(saved, text) => {
            setNotice({ library: saved, text })
            onSaved?.(saved)
            setOrganizing(false)
            room.current?.focus()
          }}
          exit={() => {
            setOrganizing(false)
            requestAnimationFrame(() => organizeTrigger.current?.focus())
          }}
        />
      )}
      {destinationsSection && !demo && !selected && !grouping && !carrying && (
        <DestinationsDialog
          library={catalog}
          caseId={active?.id}
          history={history}
          initialSection={destinationsSection}
          onSaved={(saved, text, close) => {
            if (text) setNotice({ library: saved, text })
            onSaved?.(saved)
            if (close) {
              setDestinationsSection(null)
              room.current?.focus()
            }
          }}
          exit={() => {
            setDestinationsSection(null)
            requestAnimationFrame(() => destinationsTrigger.current?.focus())
          }}
        />
      )}
    </section>
  )
}
