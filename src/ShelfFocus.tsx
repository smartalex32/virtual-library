import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type Ref } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft, BookOpen, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Library, Lock, RotateCcw, RotateCw, X, ZoomIn, ZoomOut,
} from 'lucide-react'
import { BindingDialog } from './BindingDialog'
import { bindingCssVars, bindingDataAttrs, recordedDimensionsFor, resolveBinding, volumeBindingKey } from './binding'
import { EnrichEditionDialog } from './EnrichEditionDialog'
import { caseConfig, type CompletedBook, type GuestLibrary, type ShelfHistory } from './catalog'
import { BookJournal } from './BookJournal'
import { FormatMark, useBlobUrl } from './FormatMark'
import { PanoramaSlice } from './PanoramaSlice'
import { inspectionVolumes, relatedVolumes, type Volume } from './inspection'
import { editionLabel, historyOf, overallRating } from './reading'
import {
  caseView, clearHeight, defaultDimensions, footprint, gapLabel, groupOf, isDefaultDimensions, isShelved, isShelfLocked,
  locationName, onLockedShelf, placementCaseId, placeName, sameDimensions, shelfDividers, shelfGaps, shelfNumbers, shelfRow, shelfUnits,
  type Placement, type ReservedGap, type ShelfUnit,
} from './nook'
import {
  activeBookcases, DEFAULT_BOOKCASE_ID, defaultBookcaseConfig, DIVIDER_THICKNESS, sameBookcaseStructure,
  type BookcaseConfig, type ShelfDivider,
} from './scene/layout'
import { leaningClip } from './ShelfEditor'
import './focus.css'

type Props = {
  library: GuestLibrary
  history?: ShelfHistory
  onSaved?: (library: GuestLibrary) => void
  onCarry?: (book: CompletedBook) => void
  selected?: Placement
  /** Which bookcase to browse unless a selected copy stands in another. */
  caseId?: string
  onPause?: (paused: boolean) => void
}

export function FocusButton({ library, history, onSaved, selected, caseId, onPause, onCarry }: Props) {
  const [open, setOpen] = useState(false)
  function toggle(value: boolean) {
    onPause?.(value)
    setOpen(value)
  }
  return <>
    <button className="focus-trigger" onClick={() => toggle(true)}>
      <Library size={18} aria-hidden />Focus shelf
    </button>
    {open && createPortal(
      <ShelfFocus library={library} history={history} onSaved={onSaved} selected={selected} caseId={caseId}
        onCarry={onCarry} exit={() => toggle(false)} />,
      document.body,
    )}
  </>
}

function Zoom({ value, step, set }: { value: number, step: number, set: (n: number) => void }) {
  return <div className="book-zoom">
    <button aria-label="Zoom out" disabled={!value} onClick={() => set(value - 1)}><ZoomOut /></button>
    <output aria-label="Zoom">{100 + value * step}%</output>
    <button aria-label="Zoom in" disabled={value === 2} onClick={() => set(value + 1)}><ZoomIn /></button>
  </div>
}

function useModal() {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])
  return dialog
}

function FocusBinding({
  volume,
  copy,
  plain,
  margins,
  shelfLocked,
  active,
  config,
  spineRef,
  onFocusSelect,
  onInspect,
}: {
  volume: Volume
  copy: Placement
  plain: boolean
  margins: CSSProperties
  shelfLocked: boolean
  active: boolean
  config: BookcaseConfig
  spineRef: Ref<HTMLButtonElement> | null
  onFocusSelect: () => void
  onInspect: () => void
}) {
  const { book, edition } = volume
  const resolved = resolveBinding(book, edition)
  const coverUrl = useBlobUrl(resolved.coverImage)
  const spineUrl = useBlobUrl(resolved.spineImage)
  const copyLocked = !!(copy.locked || shelfLocked)
  const fp = footprint(copy.dimensions, copy.orientation)
  // On the original case a standard volume fills its whole slot; everything else is drawn to scale.
  const customSize = !isDefaultDimensions(copy.dimensions) || !sameBookcaseStructure(config, defaultBookcaseConfig)
  const clear = clearHeight(config, copy.shelf)
  const showFaceArt = (copy.orientation === 'face-out' || copy.orientation === 'angled') && coverUrl
  const style: CSSProperties = plain
    ? {
      ...margins,
      ...bindingCssVars(resolved),
      ...(customSize ? {
        width: `calc(var(--run) * ${fp.width / config.width})`,
        height: `calc(var(--shelf-h) * ${fp.height / clear})`,
        minHeight: 0,
      } : {}),
    }
    : {
      ...bindingCssVars(resolved),
      height: `${fp.height / clear * 100}%`,
      ...(copy.orientation === 'leaning' ? { clipPath: leaningClip(copy) } : {}),
    }
  return (
    <button
      className="binding"
      style={style}
      aria-label={`Inspect ${book.title} by ${book.author} · ${locationName(copy)}${copyLocked ? ' · Locked' : ''}`}
      aria-current={active || undefined}
      ref={spineRef ?? undefined}
      onFocus={event => {
        if (event.currentTarget.matches(':focus-visible')) onFocusSelect()
      }}
      onClick={onInspect}
      data-binding={parseInt(copy.bookId[0], 16) % 3}
      {...bindingDataAttrs(resolved)}
      data-orientation={copy.orientation}
      data-locked={copy.locked || undefined}
    >
      <PanoramaSlice series={resolved.series} />
      {showFaceArt ? (
        <span className="binding-cover-art" data-square={resolved.frameSquareArt || undefined} aria-hidden="true">
          <img src={coverUrl} alt="" />
        </span>
      ) : spineUrl ? (
        <img className="binding-art-img" src={spineUrl} alt="" aria-hidden="true" />
      ) : null}
      <bdi>{book.title}</bdi>
      <FormatMark format={resolved.resolvedFormat} size={13} className="binding-format-mark" />
      {resolved.series?.numberLabel && (
        <span className="binding-series-number" aria-hidden="true">{resolved.series.numberLabel}</span>
      )}
      {copy.locked && <Lock className="binding-lock" size={13} aria-hidden />}
    </button>
  )
}

function ShelfFocus({ library, history, onSaved, selected, caseId, exit, onCarry }: Props & { exit: () => void }) {
  const dialog = useModal()
  const spine = useRef<HTMLButtonElement>(null)
  const returnButton = useRef<HTMLButtonElement>(null)
  const bookcases = activeBookcases(library.bookcases)
  const browsing = selected ? placementCaseId(selected) : caseId ?? bookcases[0]?.id ?? DEFAULT_BOOKCASE_ID
  const view = useMemo(() => caseView(library, browsing), [library, browsing])
  const config = caseConfig(library, browsing)
  const numbers = shelfNumbers(config)
  const caseName = bookcases.length > 1 && bookcases.find(entry => entry.id === browsing)?.name
  const [shelf, setShelf] = useState(selected?.shelf ?? view.placements.find(isShelved)?.shelf ?? 1)
  const [zoom, setZoom] = useState(0)
  const [inspecting, inspect] = useState(false)
  const filled = shelfRow(view.placements, shelf)
  const shelfLocked = isShelfLocked(view.protection, shelf)
  const gaps = shelfGaps(view.protection, shelf)
  const entries: (
    | { kind: 'book'; offset: number; width: number; unit: ShelfUnit }
    | { kind: 'gap'; offset: number; width: number; gap: ReservedGap }
    | { kind: 'divider'; offset: number; width: number; divider: ShelfDivider }
  )[] = [
    ...shelfUnits(filled).map(unit => ({ kind: 'book' as const, offset: unit.offset, width: unit.width, unit })),
    ...gaps.map(gap => ({ kind: 'gap' as const, offset: gap.offset, width: gap.width, gap })),
    ...shelfDividers(config, shelf).map(divider =>
      ({ kind: 'divider' as const, offset: divider.offset, width: DIVIDER_THICKNESS, divider })),
  ].sort((a, b) => a.offset - b.offset)
  const [index, setIndex] = useState(() => Math.max(0, selected ? filled.findIndex(p => p.copyId === selected.copyId) : 0))
  const active = filled[index]
  const indexById = useMemo(() => inspectionVolumes(library), [library])
  const volume = active && indexById.get(active.bookId)
  const book = volume?.book

  useLayoutEffect(() => {
    if (inspecting) returnButton.current?.focus()
    else spine.current?.focus({ preventScroll: true })
  }, [inspecting])

  useLayoutEffect(() => {
    if (!inspecting) spine.current?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }, [active, zoom, inspecting])

  function browse(direction: number) {
    setShelf(shelf + direction)
    setIndex(0)
  }

  return <dialog ref={dialog} className="shelf-focus" aria-label={inspecting ? 'Inspect book' : 'Shelf Focus'}
    onCancel={event => {
      event.preventDefault()
      event.stopPropagation()
      if (inspecting) inspect(false)
      else exit()
    }}>
    <div className="focus-bar">
      {inspecting ? <button ref={returnButton} onClick={() => inspect(false)}><ArrowLeft />Return book</button>
        : <h2>Shelf Focus{caseName && <small> · {caseName}</small>}</h2>}
      {!inspecting && <div className="shelf-nav">
        <button aria-label="Previous shelf" disabled={shelf === 1} onClick={() => browse(-1)}><ChevronUp /></button>
        <strong aria-live="polite">Shelf {shelf} of {numbers.length}{shelfLocked ? ' · Locked' : ''}</strong>
        <button aria-label="Next shelf" disabled={shelf === numbers.length} onClick={() => browse(1)}><ChevronDown /></button>
        <Zoom value={zoom} set={setZoom} step={50} />
      </div>}
      <button onClick={exit} aria-label="Exit Shelf Focus"><X /></button>
    </div>
    <div hidden={inspecting}>
      <div className="shelf-window" key={shelf} role="group" aria-label={'Shelf ' + shelf}>
        <div className="walnut" data-zoom={zoom} data-finish={config.finish}
          data-custom={!sameBookcaseStructure(config, defaultBookcaseConfig) || undefined} style={{
          '--shelf-scale': clearHeight(config, shelf) / Math.max(defaultBookcaseConfig.shelfHeights[0], ...config.shelfHeights),
          '--width-scale': config.width / defaultBookcaseConfig.width,
        } as CSSProperties}>
          {!entries.length && <span aria-hidden />}
          {entries.map((entry, slot) => {
            const previous = entries[slot - 1]
            const gapBefore = entry.offset - (previous ? previous.offset + previous.width : 0)
            const trailing = slot === entries.length - 1 ? config.width - entry.offset - entry.width : 0
            const margins = {
              marginLeft: `calc(var(--run) * ${gapBefore / config.width})`,
              marginRight: `calc(var(--run) * ${trailing / config.width})`,
            }
            if (entry.kind === 'divider') {
              const label = `Divider, ${entry.offset} mm from left`
              return <span className="focus-divider" key={entry.divider.id} role="img" aria-label={label} title={label}
                style={{ ...margins, width: `calc(var(--run) * ${entry.width / config.width})` }} />
            }
            if (entry.kind === 'gap') {
              const range = gapLabel(entry.gap)
              const label = entry.gap.label
                ? `Reserved gap, ${range} · ${entry.gap.label}`
                : `Reserved gap, ${range}`
              return <span className="reserved-slot" key={entry.gap.id} role="img" aria-label={label} title={label}
                style={{ ...margins, width: `calc(var(--run) * ${entry.width / config.width})` }}>
                <bdi>{entry.gap.label ?? 'Reserved'}</bdi>
              </span>
            }
            const { unit } = entry
            const binding = (copy: Placement) => {
              const targetVolume = indexById.get(copy.bookId)!
              const plain = unit.items.length === 1 && copy.orientation === 'upright'
              return (
                <FocusBinding
                  key={copy.copyId}
                  volume={targetVolume}
                  copy={copy}
                  plain={plain}
                  margins={margins}
                  shelfLocked={shelfLocked}
                  active={active === copy}
                  config={config}
                  spineRef={active === copy ? spine : null}
                  onFocusSelect={() => setIndex(filled.indexOf(copy))}
                  onInspect={() => { setIndex(filled.indexOf(copy)); inspect(true) }}
                />
              )
            }
            const first = unit.items[0]
            if (unit.items.length === 1 && first.orientation === 'upright') return binding(first)
            return <div className="binding-stack" key={first.copyId} role={unit.items.length > 1 ? 'group' : undefined}
              aria-label={unit.items.length > 1 ? `Stack of ${unit.items.length} books` : undefined}
              style={{ ...margins, width: `calc(var(--run) * ${unit.width / config.width})` }}>
              {unit.items.map(binding)}
            </div>
          })}
        </div>
      </div>
      <div className="browse-caption">
        {book && active ? <>
          <button aria-label="Previous book" disabled={index === 0} onClick={() => setIndex(index - 1)}><ChevronLeft /></button>
          <button className="pull" onClick={() => inspect(true)} aria-live="polite">
            <span><bdi>{book.title}</bdi> · <bdi>{book.author}</bdi><small>{locationName(active)}{active.locked || shelfLocked ? ' · Locked' : ''} · Inspect</small></span>
          </button>
          <button aria-label="Next book" disabled={index === filled.length - 1} onClick={() => setIndex(index + 1)}><ChevronRight /></button>
        </> : <p role="status">This shelf is empty.</p>}
      </div>
    </div>
    {inspecting && volume && (
      <Inspect library={library} history={history} onSaved={onSaved} index={indexById} initial={volume} exit={exit} onCarry={onCarry} />
    )}
  </dialog>
}

type Inspection = Pick<Props, 'library' | 'history' | 'onSaved' | 'onCarry'> & { exit: () => void }

export function CatalogInspection({
  book, backLabel = 'Back to catalog', ...props
}: Inspection & { book: CompletedBook; backLabel?: string }) {
  const dialog = useModal()
  const index = useMemo(() => inspectionVolumes(props.library), [props.library])
  return <dialog ref={dialog} className="shelf-focus" aria-label="Inspect book"
    onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); props.exit() }}>
    <div className="focus-bar">
      <button onClick={props.exit}><ArrowLeft />{backLabel}</button>
    </div>
    <Inspect {...props} index={index} initial={index.get(book.id)!} />
  </dialog>
}

function Inspect({ library, history, onSaved, index, initial, onCarry, exit }: Inspection & {
  index: Map<string, Volume>
  initial: Volume
}) {
  const [volume, browse] = useState(initial)
  const [open, setOpen] = useState(false)
  const activeVolume = useMemo(() => {
    if (volume.unbound) {
      const updatedWork = library.books.find(b => b.id === volume.work.id)
      const updatedEdition = updatedWork && volume.edition
        ? historyOf(updatedWork).editions.find(e => e.id === volume.edition!.id)
        : volume.edition
      return updatedWork ? { ...volume, work: updatedWork, book: updatedWork, edition: updatedEdition } : volume
    }
    return index.get(volume.book.id) ?? volume
  }, [library.books, index, volume])
  const groups = useMemo(() => relatedVolumes(library, index, activeVolume), [library, index, activeVolume])
  const { book, work, edition, copy } = activeVolume
  const copyLocked = !!(copy && isShelved(copy) && (copy.locked || onLockedShelf(library.protection, copy)))
  const group = copy && isShelved(copy) ? groupOf(library.groups, copy.copyId) : undefined
  const groupTag = group ? ` · ${group.name ? `Group “${group.name}”` : 'Grouped'}` : ''
  const location = work.display?.archived ? 'Archived'
    : copy ? `${placeName(copy, library.bookcases)}${copyLocked ? ' · Locked' : ''}${groupTag}`
    : activeVolume.unbound ? 'No display copy' : 'Unshelved'

  return <>
    <div className="inspect-actions">
      <button className="journal-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <BookOpen aria-hidden />{open ? 'Close journal' : 'Open journal'}
      </button>
      {!!groups.length && <span className="related-books">
        <select aria-label="Browse related books" value="" onChange={event => {
          const [group, option] = event.target.value.split('-').map(Number)
          browse(groups[group].options[option].volume)
        }}>
          <option value="" disabled>Browse books</option>
          {groups.map(({ label, options }, i) => <optgroup label={label} key={i}>
            {options.map((option, j) => <option key={j} value={i + '-' + j}>{option.label}</option>)}
          </optgroup>)}
        </select>
        <ChevronDown aria-hidden />
      </span>}
    </div>
    {open ? <BookJournal volume={activeVolume} location={location} key={JSON.stringify([book.id, edition?.id])} />
      : <Cover
        key={book.id}
        library={library}
        history={history}
        onSaved={onSaved}
        volume={activeVolume}
        location={location}
        carry={onCarry && copy && isShelved(copy) ? () => { exit(); onCarry(book) } : undefined}
      />}
  </>
}

function Cover({ library, history, onSaved, volume, location, carry }: {
  library: GuestLibrary
  history?: ShelfHistory
  onSaved?: (library: GuestLibrary) => void
  volume: Volume
  location: string
  carry?: () => void
}) {
  const { work, book, edition, copy } = volume
  const rating = overallRating(historyOf(book))
  const resolved = resolveBinding(book, edition)
  const coverUrl = useBlobUrl(resolved.coverImage)
  const spineUrl = useBlobUrl(resolved.spineImage)
  const recorded = recordedDimensionsFor(work, book.id)
  const enrichment = work.bindings?.[volumeBindingKey(work.id, book.id)]?.enrichment
  const activeDims = copy?.dimensions ?? recorded ?? defaultDimensions
  const [editingBinding, setEditingBinding] = useState(false)
  const [enriching, setEnriching] = useState(false)
  const bindingTrigger = useRef<HTMLButtonElement>(null)
  const enrichTrigger = useRef<HTMLButtonElement>(null)
  const [yaw, turn] = useState(20)
  const [pitch, tilt] = useState(-8)
  const [zoom, setZoom] = useState(0)
  const drag = useRef<{ x: number, y: number } | null>(null)
  function rotate(x: number, y: number) {
    turn(angle => angle + x)
    tilt(angle => Math.min(90, Math.max(-90, angle + y)))
  }

  const scale = 1 + zoom / 4
  const volumeStyle = {
    transform: `rotateX(${pitch}deg) rotateY(${yaw}deg) scale3d(${scale}, ${scale}, ${scale})`,
    ...bindingCssVars(resolved),
    '--vol-t': `${activeDims.thickness / 10}em`,
    '--vol-h': `${activeDims.height / 10}em`,
    '--vol-d': `${activeDims.depth / 10}em`,
  } as CSSProperties

  return <div className="inspect">
    <div className="turntable" role="img" aria-label={`${book.title} rotated ${Math.round(yaw)}°, tilted ${Math.round(pitch)}°`}
      onPointerDown={e => {
        if (!e.isPrimary || e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { x: e.clientX, y: e.clientY }
      }}
      onLostPointerCapture={() => { drag.current = null }}
      onPointerMove={e => {
        if (!drag.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return
        rotate((e.clientX - drag.current.x) * .8, (drag.current.y - e.clientY) * .6)
        drag.current = { x: e.clientX, y: e.clientY }
      }}>
      <div className="volume" aria-hidden style={volumeStyle}
        data-binding={parseInt(book.id[0], 16) % 3} {...bindingDataAttrs(resolved)}>
        <div className="cover front">
          {coverUrl ? (
            <div className="cover-art" data-square={resolved.frameSquareArt || undefined}>
              <img src={coverUrl} alt="" />
            </div>
          ) : <>
            <bdi className={book.title.length > 40 ? 'long-title' : undefined}>{book.title}</bdi>
            <span>❧</span>
            <bdi>{book.author}</bdi>
          </>}
          <FormatMark format={resolved.resolvedFormat} size={18} className="cover-format-mark" />
        </div>
        <div className="cover back"><span>❧</span></div>
        <div className="binding" {...bindingDataAttrs(resolved)}>
          <PanoramaSlice series={resolved.series} />
          {spineUrl && <img className="binding-art-img" src={spineUrl} alt="" />}
          <bdi>{book.title}</bdi>
          <FormatMark format={resolved.resolvedFormat} size={14} className="binding-format-mark" />
          {resolved.series?.numberLabel && <span className="binding-series-number">{resolved.series.numberLabel}</span>}
        </div>
        <div className="pages" /><div className="head" /><div className="tail" />
      </div>
    </div>
    <div className="book-details">
      <div className="metadata" aria-live="polite" tabIndex={0} role="group" aria-label="Book details">
        <p>{location}</p>
        <h2 dir="auto">{book.title}</h2>
        <p dir="auto">{book.author}</p>
        {edition && !book.title.endsWith(' · ' + editionLabel(edition)) && <p>{editionLabel(edition)}</p>}
        <p>{resolved.completions} {resolved.completions === 1 ? 'completed read' : 'completed reads'}</p>
        {resolved.series && (
          <p>
            Series · <bdi>{resolved.series.setName ?? work.series ?? 'Coordinated set'}</bdi>
            {' · '}{resolved.series.numberLabel ?? `Book ${resolved.series.index + 1}`} of {resolved.series.count}
          </p>
        )}
        <p>
          {activeDims.thickness} × {activeDims.height} × {activeDims.depth} mm
          {resolved.customized ? ` · ${resolved.paletteLabel}` : ''}
        </p>
        {recorded && !sameDimensions(recorded, activeDims) && (
          <p>Recorded size · {recorded.thickness} × {recorded.height} × {recorded.depth} mm</p>
        )}
        {(enrichment?.publisher || enrichment?.publishYear !== undefined) && (
          <p>{[enrichment.publisher, enrichment.publishYear].filter(Boolean).join(' · ')}</p>
        )}
        {enrichment?.isbn && <p>ISBN {enrichment.isbn}</p>}
        {enrichment?.pages !== undefined && <p>{enrichment.pages} pages (edition)</p>}
        {enrichment && <p>Source · {enrichment.provider}</p>}
        {rating !== null && <p>Overall · {rating} / 5</p>}
      </div>
      <div className="rotate">
        <button aria-label="Rotate left" onClick={() => rotate(-45, 0)}><RotateCcw /></button>
        <button aria-label="Tilt up" onClick={() => rotate(0, 20)}><ChevronUp /></button>
        <button aria-label="Tilt down" onClick={() => rotate(0, -20)}><ChevronDown /></button>
        <button aria-label="Rotate right" onClick={() => rotate(45, 0)}><RotateCw /></button>
      </div>
      <Zoom value={zoom} set={setZoom} step={25} />
      {history && onSaved && (
        <div className="inspect-volume-actions">
          <button ref={bindingTrigger} type="button" className="secondary" onClick={() => setEditingBinding(true)}>
            Personalize binding
          </button>
          <button ref={enrichTrigger} type="button" className="secondary" onClick={() => setEnriching(true)}>
            Enrich edition
          </button>
        </div>
      )}
      {carry && <button className="carry-action" onClick={carry}>Carry to desk</button>}
    </div>
    {editingBinding && history && onSaved && createPortal(
      <BindingDialog
        history={history}
        library={library}
        work={work}
        volumeBookId={book.id}
        edition={edition}
        onSaved={onSaved}
        exit={() => {
          setEditingBinding(false)
          requestAnimationFrame(() => bindingTrigger.current?.focus())
        }}
      />,
      document.body,
    )}
    {enriching && onSaved && createPortal(
      <EnrichEditionDialog
        library={library}
        work={work}
        volumeBookId={book.id}
        edition={edition}
        onSaved={onSaved}
        exit={() => {
          setEnriching(false)
          requestAnimationFrame(() => enrichTrigger.current?.focus())
        }}
      />,
      document.body,
    )}
  </div>
}
