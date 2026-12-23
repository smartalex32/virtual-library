import { useState, type CSSProperties } from 'react'
import { Lock, Minus, Plus } from 'lucide-react'
import { bindingCssVars, bindingDataAttrs, resolveBinding } from './binding'
import type { CompletedBook, GuestLibrary } from './catalog'
import { FormatMark, useBlobUrl } from './FormatMark'
import { PanoramaSlice } from './PanoramaSlice'
import {
  angledYawDeg, clearHeight, defaultDimensions, describeClearance, footprint, gapLabel, groupOf, isShelved, isShelfLocked,
  leanAngleDeg, locationName, orientationLabel, PlacementConflict, previewMove, settleShelfRemoval,
  shelfDividers, shelfGaps, shelfNumbers, shelfOrientations, shelfRow, shelfUnits, suggestAlternatives,
  type Destination, type Dimensions, type Placement, type Position, type ReservedGap, type ShelfOrientation,
} from './nook'
import { defaultBookcaseConfig, DIVIDER_THICKNESS, type BookcaseConfig } from './scene/layout'

// A tilted copy occupies a parallelogram inside its footprint, lowest at the left foot.
export function leaningClip(copy: Placement) {
  const { thickness: t, height: h } = copy.dimensions
  const sin = Math.sin(leanAngleDeg * Math.PI / 180), cos = Math.cos(leanAngleDeg * Math.PI / 180)
  const { width: w, height: ht } = footprint(copy.dimensions, 'leaning')
  const point = (x: number, y: number) => `${(x / w * 100).toFixed(1)}% ${(100 - y / ht * 100).toFixed(1)}%`
  return `polygon(${point(h * sin, 0)}, ${point(w, t * sin)}, ${point(t * cos, ht)}, ${point(0, h * cos)})`
}

/** Where a copy sits in the 2D shelf, in proportion to the saved footprint. */
export function spineBox(copy: Placement, config: BookcaseConfig = defaultBookcaseConfig): CSSProperties {
  const fp = footprint(copy.dimensions, copy.orientation)
  const { width } = config, clear = clearHeight(config, copy.shelf)
  return {
    left: `${copy.offset / width * 100}%`,
    width: `${fp.width / width * 100}%`,
    bottom: `${(copy.elevation ?? 0) / clear * 100}%`,
    height: `${fp.height / clear * 100}%`,
    ...(copy.orientation === 'leaning' ? { clipPath: leaningClip(copy) } : {}),
    ...(copy.orientation === 'angled' ? { '--yaw': `${angledYawDeg}deg` } : {}),
  } as CSSProperties
}

/** Finish and height of a drawn shelf, in proportion to the original 225 mm one. */
export function shelfProps(config: BookcaseConfig, shelf: number) {
  return {
    'data-finish': config.finish,
    style: { '--shelf-scale': clearHeight(config, shelf) / defaultBookcaseConfig.shelfHeights[0] } as CSSProperties,
  }
}

export function ShelfDividers({ config, shelf }: { config: BookcaseConfig; shelf: number }) {
  return shelfDividers(config, shelf).map(({ id, offset }) => {
    const label = `Divider, ${offset} mm from left`
    return <span className="shelf-divider" key={id} role="img" aria-label={label} title={label}
      style={{ left: `${offset / config.width * 100}%`, width: `${DIVIDER_THICKNESS / config.width * 100}%` }} />
  })
}

function SpineItem({ book, copy, highlighted, config }: {
  book: CompletedBook; copy: Placement; highlighted: boolean; config?: BookcaseConfig
}) {
  const resolved = resolveBinding(book)
  const coverUrl = useBlobUrl(resolved.coverImage)
  const spineUrl = useBlobUrl(resolved.spineImage)
  const showFaceArt = (copy.orientation === 'face-out' || copy.orientation === 'angled') && coverUrl
  const label = `${locationName(copy)} · ${book.title} by ${book.author}${copy.locked ? ' · Locked' : ''}`
  return (
    <span
      className="spine"
      role="img"
      aria-label={label}
      style={{ ...spineBox(copy, config), ...bindingCssVars(resolved) }}
      data-orientation={copy.orientation}
      title={label}
      data-binding={parseInt(copy.bookId[0], 16) % 3}
      {...bindingDataAttrs(resolved)}
      data-moving={highlighted || undefined}
      data-locked={copy.locked || undefined}
    >
      <PanoramaSlice series={resolved.series} />
      {showFaceArt ? (
        <span className="spine-cover-art" data-square={resolved.frameSquareArt || undefined} aria-hidden="true">
          <img src={coverUrl} alt="" />
        </span>
      ) : spineUrl ? (
        <img className="spine-art-img" src={spineUrl} alt="" aria-hidden="true" />
      ) : null}
      <bdi>{book.title}</bdi>
      <FormatMark format={resolved.resolvedFormat} size={10} className="spine-format-mark" />
      {resolved.series?.numberLabel && (
        <span className="spine-series-number" aria-hidden="true">
          {resolved.series.numbering === 'volume' ? <><span className="number-prefix">Vol. </span>{resolved.series.number}</> : resolved.series.numberLabel}
        </span>
      )}
      {copy.locked && <Lock className="spine-lock" size={11} aria-hidden />}
    </span>
  )
}

export function Spines({
  books, placements, highlight, highlights, config,
}: {
  books: CompletedBook[]
  placements: Placement[]
  highlight?: string
  highlights?: Set<string>
  config?: BookcaseConfig
}) {
  return placements.map(copy => {
    const book = books.find(b => b.id === copy.bookId)!
    return (
      <SpineItem
        key={copy.copyId}
        book={book}
        copy={copy}
        highlighted={highlight === copy.bookId || !!highlights?.has(copy.bookId)}
        config={config}
      />
    )
  })
}

export function ReservedGaps({ gaps, config = defaultBookcaseConfig }: { gaps: ReservedGap[]; config?: BookcaseConfig }) {
  return gaps.map(gap => {
    const range = gapLabel(gap)
    const label = gap.label
      ? `Reserved gap, ${range} · ${gap.label}`
      : `Reserved gap, ${range}`
    return <span className="reserved-gap" key={gap.id} role="img" aria-label={label} title={label}
      style={{ left: `${gap.offset / config.width * 100}%`, width: `${gap.width / config.width * 100}%` }}>
      <bdi>{gap.label ?? 'Reserved'}</bdi>
    </span>
  })
}

type EditorProps = GuestLibrary & {
  config?: BookcaseConfig
  selected: CompletedBook
  start?: Position
  initialDimensions?: Dimensions
  saving: boolean
  confirm: (target: Destination) => void
  onDesk?: () => void
  onUnshelve?: () => void
  cancel: () => void
  clearError: () => void
}

export function ShelfEditor({
  books, placements, protection, groups, config = defaultBookcaseConfig, selected, start, initialDimensions, saving, confirm, onDesk, onUnshelve, cancel, clearError,
}: EditorProps) {
  const displayed = placements.find(p => p.bookId === selected.id)
  const current = displayed && isShelved(displayed) ? displayed : undefined
  const [shelf, setShelf] = useState(start?.shelf ?? (current?.shelf ?? 1))
  const [value, setValue] = useState(String(start?.offset ?? 0))
  const [snap, setSnap] = useState('')
  const [orientation, setOrientation] = useState<ShelfOrientation>(current?.orientation ?? 'upright')
  const [allowGroupSplit, setAllowGroupSplit] = useState(false)
  const savedGroup = current ? groupOf(groups, current.copyId) : undefined
  const groupMates = savedGroup
    ? savedGroup.copyIds
      .filter(id => id !== current?.copyId)
      .map(id => placements.find(p => p.copyId === id))
      .filter((p): p is Placement => !!p && isShelved(p))
    : []
  const alreadySplit = !!current && groupMates.some(mate => mate.shelf !== current.shelf)
  const wouldSplitGroup = !!savedGroup && groupMates.length > 0 &&
    groupMates.some(mate => mate.shelf !== shelf) && (!alreadySplit || shelf !== current?.shelf)
  const before = shelfRow(placements, shelf)
  const gaps = shelfGaps(protection, shelf)
  const shelfLocked = isShelfLocked(protection, shelf)
  // What stays once this copy leaves its place, including anything that settles above it.
  let rest = placements.filter(isShelved).filter(p => p.bookId !== selected.id)
  try {
    rest = settleShelfRemoval(placements, [selected.id], protection)
  } catch {
    // A lock above the volume blocks the move; the preview reports why.
  }
  const units = shelfUnits(shelfRow(rest, shelf))
  const title = (copy: Placement) => books.find(b => b.id === copy.bookId)!.title
  const options = units.flatMap(unit => {
    const first = unit.items[0], top = unit.items.at(-1)!
    return [
      ...(['before', 'after'] as const).map(side => ({
        key: side + first.copyId,
        label: `${side === 'before' ? 'Before' : 'After'} “${title(first)}” · ${unit.offset} mm`,
        target: { shelf, neighbor: first.copyId, side } as Destination,
        stacks: false,
      })),
      ...(first.orientation === 'stacked' ? [{
        key: 'stack' + top.copyId,
        label: `Stack on “${title(top)}” · ${unit.offset} mm`,
        target: { shelf, stackOn: top.copyId } as Destination,
        stacks: true,
      }] : []),
    ]
  })
  const option = options.find(o => o.key === snap)
  const target: Destination = option
    ? option.stacks ? option.target : { ...option.target, orientation } as Destination
    : { shelf, offset: value ? Number(value) : NaN, orientation }
  const baseDimensions = current?.dimensions ?? initialDimensions ?? defaultDimensions
  let row = before
  let problem = ''
  try {
    row = previewMove(placements, selected.id, target, undefined, protection, baseDimensions, config)
  } catch (error) {
    if (!(error instanceof PlacementConflict)) throw error
    problem = error.message
  }
  const clearance = describeClearance(placements, selected.id, target, protection, baseDimensions, config)
  const activeFootprint = footprint(baseDimensions, orientation)
  const moving = row.find(p => p.bookId === selected.id)
  const offset = snap && !problem && moving ? String(moving.offset) : value
  const unchanged = !!current && current.shelf === shelf &&
    row.length === before.length &&
    row.every((p, i) => p.offset === before[i].offset && p.copyId === before[i].copyId &&
      p.orientation === before[i].orientation && (p.elevation ?? 0) === (before[i].elevation ?? 0))
  const shiftsAt = (from: Placement[], after: Placement[], where: string) => from.flatMap(copy => {
    const next = after.find(p => p.copyId === copy.copyId)
    if (!next) return []
    return [
      ...(next.offset === copy.offset ? [] : [`“${title(copy)}” moves from ${copy.offset} to ${next.offset} mm.`]),
      ...((next.elevation ?? 0) === (copy.elevation ?? 0) ? [] : [
        `“${title(copy)}”${where} settles from ${copy.elevation ?? 0} to ${next.elevation ?? 0} mm up.`]),
    ]
  })
  const shifts = problem ? [] : [
    ...shiftsAt(before.filter(p => p.bookId !== selected.id), row, ''),
    ...(current && current.shelf !== shelf
      ? shiftsAt(shelfRow(placements, current.shelf).filter(p => p.bookId !== selected.id),
        shelfRow(rest, current.shelf), ` on Shelf ${current.shelf}`)
      : []),
  ]
  const alternatives = problem
    ? suggestAlternatives(
      placements,
      selected.id,
      shelf,
      protection,
      'offset' in target && Number.isFinite(target.offset) ? target.offset : undefined,
      orientation,
      baseDimensions,
      config,
    )
    : []
  const shelfChoices = alternatives.filter((a): a is Extract<typeof a, { kind: 'shelf' }> => a.kind === 'shelf').slice(0, 2)
  const deskChoice = onDesk && alternatives.some(a => a.kind === 'desk')
  const unshelveBlocked = !!current && (current.locked || isShelfLocked(protection, current.shelf))
  const maxOffset = Math.max(0, config.width - activeFootprint.width)

  function fineTune(next: string) {
    clearError()
    setSnap('')
    setValue(next)
  }

  const fit = (ok: boolean) => ok ? undefined : 'over'

  return <div className="editor">
    <h3>{displayed ? 'Move' : 'Place'} “<bdi>{selected.title}</bdi>”</h3>
    <div className="editor-row">
      <strong>Shelf {shelf}{shelfLocked ? ' · Locked' : ''} · {problem ? 'Saved positions' : 'Preview'}</strong>
      <div className="shelf" role="group" aria-label="Shelf arrangement" data-locked={shelfLocked || undefined}
        {...shelfProps(config, shelf)}>
        <ShelfDividers config={config} shelf={shelf} />
        <Spines books={books} placements={row} highlight={problem ? undefined : selected.id} config={config} />
        <ReservedGaps gaps={gaps} config={config} />
      </div>
    </div>
    <div className="adjust">
      {!current && <label className="shelf-select">Shelf
        <select value={shelf} disabled={saving} onChange={event => {
          setShelf(Number(event.target.value))
          setAllowGroupSplit(false)
          fineTune('0')
        }}>
          {shelfNumbers(config).map(n => <option key={n} value={n}>Shelf {n}</option>)}
        </select>
      </label>}
      <label>Snap beside
        <select value={snap} disabled={saving || !options.length} onChange={event => {
          clearError()
          const next = options.find(o => o.key === event.target.value)
          setValue(offset)
          setSnap(event.target.value)
          if (next?.stacks) setOrientation('stacked')
        }}>
          <option value="">Custom position</option>
          {options.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
        </select>
      </label>
      <label>Orientation
        <select value={orientation} disabled={saving} onChange={event => {
          clearError()
          const next = event.target.value as ShelfOrientation
          // A stack target only exists for stacked copies.
          if (option?.stacks && next !== 'stacked') {
            setValue(offset)
            setSnap('')
          }
          setOrientation(next)
        }}>
          {shelfOrientations.map(o => <option key={o} value={o}>{orientationLabel(o)}</option>)}
        </select>
      </label>
      <div>
        <label htmlFor="offset">From left (mm)</label>
        <div className="stepper">
          <button className="secondary" disabled={saving || Number(offset) <= 0} aria-label="Move left 1 mm"
            onClick={() => fineTune(String(Number(offset) - 1))}><Minus size={18} /></button>
          <input id="offset" type="number" inputMode="numeric" min="0" max={maxOffset}
            disabled={saving} value={offset} onChange={event => fineTune(event.target.value)} />
          <button className="secondary" disabled={saving || Number(offset) >= maxOffset}
            aria-label="Move right 1 mm" onClick={() => fineTune(String(Number(offset) + 1))}><Plus size={18} /></button>
        </div>
      </div>
    </div>
    <div className="change-summary" aria-live="polite" aria-atomic="true">
      {problem ? <>
        <strong>{problem}</strong>
        {(shelfChoices.length > 0 || deskChoice) ? (
          <div className="alternatives">
            {shelfChoices.map(alt => (
              <button type="button" className="secondary" key={`${alt.position.shelf}-${alt.position.offset}`}
                disabled={saving} onClick={() => {
                  clearError()
                  setAllowGroupSplit(false)
                  setShelf(alt.position.shelf)
                  setSnap('')
                  setValue(String(alt.position.offset))
                }}>
                Use {locationName(alt.position)}
              </button>
            ))}
            {deskChoice && (
              <button type="button" className="secondary"
                disabled={saving || (!!savedGroup && groupMates.length > 0 && !allowGroupSplit)}
                onClick={onDesk}>
                Move to reading desk
              </button>
            )}
          </div>
        ) : !current && <p>No shelf has room right now. Leave it unshelved, or unlock a shelf or release a reserved gap.</p>}
      </> : unchanged ? 'Choose a new position to preview a move.' : <>
        {current ? (
          current.shelf !== shelf
            ? <strong>From Shelf {current.shelf} to Shelf {shelf}, {offset} mm from the left.</strong>
            : <strong>{current.offset} → {offset} mm from the left.</strong>
        ) : <>
          {displayed && 'From the reading desk to '}
          <strong>{offset} mm from the left.</strong>
        </>}
        {shifts.length ? shifts.map((shift, i) => <p key={i}>{shift}</p>) : ' No other books move.'}
        {current && current.shelf !== shelf && (
          <div className="alternatives">
            <button type="button" className="secondary" disabled={saving} onClick={() => {
              clearError()
              setShelf(current.shelf)
              setAllowGroupSplit(false)
              setSnap('')
              setValue(String(current.offset))
            }}>Back to Shelf {current.shelf}</button>
          </div>
        )}
      </>}
      <p className="clearance" aria-label={`${orientationLabel(orientation)} clearance`}>
        <span data-fit={fit(clearance.widthFits)}>Width {clearance.width} of {clearance.shelfWidth} mm</span>
        <span data-fit={fit(clearance.heightFits)}>Height {clearance.height} of {clearance.shelfHeight} mm</span>
        <span data-fit={fit(clearance.depthFits)}>Depth {clearance.depth} of {clearance.shelfDepth} mm</span>
        {clearance.overhang > 0 && <span>Overhangs {clearance.overhang} of {clearance.maxOverhang} mm</span>}
        {clearance.stackCount !== undefined && <span>Stack of {clearance.stackCount}, resting {clearance.elevation} mm up</span>}
      </p>
      {((wouldSplitGroup && !problem && !unchanged) || (deskChoice && !!savedGroup && groupMates.length > 0)) && (
        <label className="split-permission">
          <input type="checkbox" checked={allowGroupSplit} disabled={saving}
            onChange={e => setAllowGroupSplit(e.target.checked)} />
          Allow moving “<bdi>{selected.title}</bdi>” off its saved group{savedGroup?.name ? ` (“${savedGroup.name}”)` : ''}
        </label>
      )}
    </div>
    <div className="placement">
      <button className="secondary" disabled={saving} onClick={cancel}>Cancel</button>
      {current && onUnshelve && <button className="secondary" disabled={saving || unshelveBlocked}
        title={unshelveBlocked ? 'Unlock this book or shelf to unshelve it.' : undefined}
        onClick={onUnshelve}>Unshelve</button>}
      <button disabled={saving || !!problem || unchanged || (wouldSplitGroup && !allowGroupSplit)} onClick={() => confirm(target)}>
        {saving ? 'Saving…' : displayed ? 'Confirm move' : 'Confirm placement'}
      </button>
    </div>
  </div>
}
