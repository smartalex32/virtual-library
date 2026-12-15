import { useState } from 'react'
import { Lock, Minus, Plus } from 'lucide-react'
import type { CompletedBook, GuestLibrary } from './catalog'
import {
  gapLabel, isShelved, isShelfLocked, locationName, PlacementConflict, previewMove,
  shelfGaps, shelfRow, shelves, shelfWidth, suggestAlternatives,
  type Destination, type Placement, type Position, type ReservedGap,
} from './nook'

export function Spines({
  books, placements, highlight, highlights,
}: {
  books: CompletedBook[]
  placements: Placement[]
  highlight?: string
  highlights?: Set<string>
}) {
  return placements.map(copy => {
    const book = books.find(b => b.id === copy.bookId)!
    const label = `${locationName(copy)} · ${book.title} by ${book.author}${copy.locked ? ' · Locked' : ''}`
    return <span className="spine" key={copy.copyId} role="img" aria-label={label}
      style={{ left: `${copy.offset / shelfWidth * 100}%`, width: `${copy.dimensions.thickness / shelfWidth * 100}%` }}
      title={label} data-binding={parseInt(copy.bookId[0], 16) % 3}
      data-moving={highlight === copy.bookId || highlights?.has(copy.bookId) || undefined}
      data-locked={copy.locked || undefined}>
      <bdi>{book.title}</bdi>
      {copy.locked && <Lock className="spine-lock" size={11} aria-hidden />}
    </span>
  })
}

export function ReservedGaps({ gaps }: { gaps: ReservedGap[] }) {
  return gaps.map(gap => {
    const range = gapLabel(gap)
    const label = gap.label
      ? `Reserved gap, ${range} · ${gap.label}`
      : `Reserved gap, ${range}`
    return <span className="reserved-gap" key={gap.id} role="img" aria-label={label} title={label}
      style={{ left: `${gap.offset / shelfWidth * 100}%`, width: `${gap.width / shelfWidth * 100}%` }}>
      <bdi>{gap.label ?? 'Reserved'}</bdi>
    </span>
  })
}

type EditorProps = GuestLibrary & {
  selected: CompletedBook
  start?: Position
  saving: boolean
  confirm: (target: Destination) => void
  onDesk?: () => void
  cancel: () => void
  clearError: () => void
}

export function ShelfEditor({
  books, placements, protection, selected, start, saving, confirm, onDesk, cancel, clearError,
}: EditorProps) {
  const displayed = placements.find(p => p.bookId === selected.id)
  const current = displayed && isShelved(displayed) ? displayed : undefined
  const [shelf, setShelf] = useState(start?.shelf ?? (current?.shelf ?? 1))
  const [value, setValue] = useState(String(start?.offset ?? 0))
  const [snap, setSnap] = useState('')
  const before = shelfRow(placements, shelf)
  const gaps = shelfGaps(protection, shelf)
  const shelfLocked = isShelfLocked(protection, shelf)
  const neighbors = before.filter(p => p !== current)
  const title = (copy: Placement) => books.find(b => b.id === copy.bookId)!.title
  const options = neighbors.flatMap(copy => (['before', 'after'] as const).map(side => ({
    key: side + copy.copyId,
    label: `${side === 'before' ? 'Before' : 'After'} “${title(copy)}” · ${copy.offset} mm`,
    target: { shelf, neighbor: copy.copyId, side },
  })))
  const target = options.find(o => o.key === snap)?.target ?? { shelf, offset: value ? Number(value) : NaN }
  let row = before
  let problem = ''
  try {
    row = previewMove(placements, selected.id, target, undefined, protection)
  } catch (error) {
    if (!(error instanceof PlacementConflict)) throw error
    problem = error.message
  }
  const moving = row.find(p => p.bookId === selected.id)
  const offset = snap && !problem && moving ? String(moving.offset) : value
  const unchanged = !!current && current.shelf === shelf &&
    row.length === before.length &&
    row.every((p, i) => p.offset === before[i].offset && p.copyId === before[i].copyId)
  const shifts = problem ? [] : neighbors.flatMap(copy => {
    const next = row.find(p => p.copyId === copy.copyId)!
    return next.offset === copy.offset ? [] : [`“${title(copy)}” moves from ${copy.offset} to ${next.offset} mm.`]
  })
  const alternatives = problem
    ? suggestAlternatives(
      placements,
      selected.id,
      shelf,
      protection,
      'offset' in target && Number.isFinite(target.offset) ? target.offset : undefined,
    )
    : []
  const shelfChoices = alternatives.filter((a): a is Extract<typeof a, { kind: 'shelf' }> => a.kind === 'shelf').slice(0, 2)
  const deskChoice = onDesk && alternatives.some(a => a.kind === 'desk')

  function fineTune(next: string) {
    clearError()
    setSnap('')
    setValue(next)
  }

  return <div className="editor">
    <h3>{displayed ? 'Move' : 'Place'} “<bdi>{selected.title}</bdi>”</h3>
    <div className="editor-row">
      <strong>Shelf {shelf}{shelfLocked ? ' · Locked' : ''} · {problem ? 'Saved positions' : 'Preview'}</strong>
      <div className="shelf" role="group" aria-label="Shelf arrangement" data-locked={shelfLocked || undefined}>
        <Spines books={books} placements={row} highlight={problem ? undefined : selected.id} />
        <ReservedGaps gaps={gaps} />
      </div>
    </div>
    <div className="adjust">
      {!current && <label>Shelf
        <select value={shelf} disabled={saving} onChange={event => {
          setShelf(Number(event.target.value))
          fineTune('0')
        }}>
          {shelves.map(([p]) => <option key={p.shelf} value={p.shelf}>Shelf {p.shelf}</option>)}
        </select>
      </label>}
      <label>Snap beside
        <select value={snap} disabled={saving || !neighbors.length} onChange={event => {
          clearError()
          setValue(offset)
          setSnap(event.target.value)
        }}>
          <option value="">Custom position</option>
          {options.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
        </select>
      </label>
      <div>
        <label htmlFor="offset">From left (mm)</label>
        <div className="stepper">
          <button className="secondary" disabled={saving || Number(offset) <= 0} aria-label="Move left 1 mm"
            onClick={() => fineTune(String(Number(offset) - 1))}><Minus size={18} /></button>
          <input id="offset" type="number" inputMode="numeric" min="0" max={shelves[0].at(-1)!.offset}
            disabled={saving} value={offset} onChange={event => fineTune(event.target.value)} />
          <button className="secondary" disabled={saving || Number(offset) >= shelves[0].at(-1)!.offset}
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
                  setShelf(alt.position.shelf)
                  setSnap('')
                  setValue(String(alt.position.offset))
                }}>
                Use {locationName(alt.position)}
              </button>
            ))}
            {deskChoice && (
              <button type="button" className="secondary" disabled={saving} onClick={onDesk}>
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
              setSnap('')
              setValue(String(current.offset))
            }}>Back to Shelf {current.shelf}</button>
          </div>
        )}
      </>}
    </div>
    <div className="placement">
      <button className="secondary" disabled={saving} onClick={cancel}>Cancel</button>
      <button disabled={saving || !!problem || unchanged} onClick={() => confirm(target)}>
        {saving ? 'Saving…' : displayed ? 'Confirm move' : 'Confirm placement'}
      </button>
    </div>
  </div>
}
