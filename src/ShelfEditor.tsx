import { useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import type { CompletedBook, GuestLibrary } from './catalog'
import {
  isShelved, locationName, PlacementConflict, previewMove, shelfRow, shelves, shelfWidth,
  type Destination, type Placement, type Position,
} from './nook'

export function Spines({ books, placements, highlight }: { books: CompletedBook[], placements: Placement[], highlight?: string }) {
  return placements.map(copy => {
    const book = books.find(b => b.id === copy.bookId)!
    const label = `${locationName(copy)} · ${book.title} by ${book.author}`
    return <span className="spine" key={copy.copyId} role="img" aria-label={label}
      style={{ left: `${copy.offset / shelfWidth * 100}%`, width: `${copy.dimensions.thickness / shelfWidth * 100}%` }}
      title={label} data-binding={parseInt(copy.bookId[0], 16) % 3} data-moving={highlight === copy.bookId || undefined}>
      <bdi>{book.title}</bdi>
    </span>
  })
}

type EditorProps = GuestLibrary & {
  selected: CompletedBook
  start?: Position
  saving: boolean
  confirm: (target: Destination) => void
  cancel: () => void
  clearError: () => void
}

export function ShelfEditor({ books, placements, selected, start, saving, confirm, cancel, clearError }: EditorProps) {
  const displayed = placements.find(p => p.bookId === selected.id)
  const current = displayed && isShelved(displayed) ? displayed : undefined
  const [shelf, setShelf] = useState(start?.shelf ?? 1)
  const [value, setValue] = useState(String(start?.offset ?? 0))
  const [snap, setSnap] = useState('')
  const before = shelfRow(placements, shelf)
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
    row = previewMove(placements, selected.id, target)
  } catch (error) {
    if (!(error instanceof PlacementConflict)) throw error
    problem = error.message
  }
  const moving = row.find(p => p.bookId === selected.id)
  const offset = snap && !problem ? String(moving!.offset) : value
  const unchanged = !!current && row.every((p, i) =>
    p.offset === before[i].offset && p.copyId === before[i].copyId,
  )
  const shifts = neighbors.flatMap(copy => {
    const next = row.find(p => p.copyId === copy.copyId)!
    return next.offset === copy.offset ? [] : [`“${title(copy)}” moves from ${copy.offset} to ${next.offset} mm.`]
  })

  function fineTune(next: string) {
    clearError()
    setSnap('')
    setValue(next)
  }

  return <div className="editor">
    <h3>{displayed ? 'Move' : 'Place'} “<bdi>{selected.title}</bdi>”</h3>
    <div className="editor-row">
      <strong>Shelf {shelf} · {problem ? 'Saved positions' : 'Preview'}</strong>
      <div className="shelf" role="group" aria-label="Shelf arrangement">
        <Spines books={books} placements={row} highlight={problem ? undefined : selected.id} />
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
      {problem ? <strong>{problem}</strong> : unchanged ? 'Choose a new position to preview a move.' : <>
        {displayed && !current && 'From the reading desk to '}
        <strong>{current ? `${current.offset} → ` : ''}{offset} mm from the left.</strong>
        {shifts.length ? shifts.map((shift, i) => <p key={i}>{shift}</p>) : ' No other books move.'}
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
