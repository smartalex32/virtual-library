import { useEffect, useId, useRef, useState } from 'react'
import { FocusButton } from './ShelfFocus'
import { Explore } from './Explore'
import { Plus, Redo2, Undo2 } from 'lucide-react'
import { ShelfHistory, type CompletedBook, type GuestLibrary } from './catalog'
import { ShelfEditor, Spines } from './ShelfEditor'
import { locationName, occupant, PlacementConflict, shelfRow, shelves, type Destination, type Position } from './nook'
import armchair from './armchair.svg'
import table from './table.svg'
import './nook.css'

type Props = {
  demo: true
  library: GuestLibrary
  selected?: never
  onCancel?: never
  onSaved?: never
} | {
  demo?: false
  library: GuestLibrary
  selected?: CompletedBook
  onCancel: () => void
  onSaved: (library: GuestLibrary) => void
}

export function ReadingNook({ library, selected, onCancel, onSaved, demo }: Props) {
  const titleId = useId()
  const { books, placements } = library
  const [history] = useState(() => new ShelfHistory())
  const [precise, setPrecise] = useState(false)
  const current = placements.find(p => p.bookId === selected?.id)
  const editing = precise || !!current || (!!selected && shelves.every(row =>
    row.every(position => occupant(placements, position)),
  ))
  const [preview, setPreview] = useState<Position>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const room = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!selected) return
    setNotice('')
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

  function cancel() {
    reset()
    onCancel?.()
  }

  async function save(action: Destination | 'undo' | 'redo') {
    if (!onSaved || saving) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const saved = typeof action === 'string'
        ? await history[action]()
        : await history.confirm(placements, selected!.id, action)
      if (typeof action === 'string') {
        setNotice(action === 'undo' ? 'Shelf change undone.' : 'Shelf change redone.')
      } else {
        const copy = saved.placements.find(p => p.bookId === selected!.id)!
        setNotice(`${current ? 'Moved' : 'Placed'} “${selected!.title}” on ${locationName(copy)}.`)
      }
      reset()
      onSaved(saved)
      room.current?.focus()
    } catch (cause) {
      setError(cause instanceof PlacementConflict ? cause.message :
        'Placement not saved. Check browser storage and try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="nook" aria-labelledby={titleId} ref={room} tabIndex={-1}
      onKeyDown={event => { if (selected && !saving && event.key === 'Escape') cancel() }}>
      <div className="nook-heading">
        <h2 id={titleId}>Reading Nook</h2>
        <span>{placements.length} on display</span>
        {!selected && <div className="nook-actions">
          <FocusButton library={library} />
          <Explore library={library} demo={demo} />
        </div>}
      </div>
      {selected && editing ? <ShelfEditor {...library} selected={selected} start={current ?? preview}
        saving={saving} confirm={save} cancel={cancel} clearError={() => setError('')} /> : <>
        {selected && <p id="instructions">Choose an open position for <strong>“{selected.title}”</strong>.</p>}
        <div className="room" role={selected ? 'radiogroup' : 'group'}
          aria-label="Bookcase" aria-describedby={selected ? 'instructions' : undefined}>
          <img src={armchair} alt="Armchair by an arched window" />
          <div className="bookcase">
            {shelves.map(row => (
              <div className="shelf" key={row[0].shelf}>
                <Spines books={books} placements={shelfRow(placements, row[0].shelf)} />
                {selected && row.map((position, index) => {
                  if (occupant(placements, position)) return null
                  const name = locationName(position)
                  return (
                    <label className="space" key={name} style={{ gridColumn: index + 1 }}>
                      <input type="radio" name="position" aria-label={name}
                        checked={position === preview} disabled={saving}
                        onChange={() => { setPreview(position); setError('') }} />
                      {position === preview
                        ? <span className="spine" data-binding={parseInt(selected.id[0], 16) % 3} aria-hidden="true"><bdi>{selected.title}</bdi></span>
                        : <Plus size={16} aria-hidden="true" />}
                    </label>
                  )
                })}
              </div>
            ))}
          </div>
          <img src={table} alt="Side table with a lamp and a potted plant" />
        </div>
        {selected ? (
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
          <p className="notice" aria-live="polite">{notice}</p>
          {(history.canUndo || history.canRedo) && <>
            <button className="secondary" disabled={saving || !history.canUndo} onClick={() => save('undo')}>
              <Undo2 size={17} aria-hidden />Undo
            </button>
            <button className="secondary" disabled={saving || !history.canRedo} onClick={() => save('redo')}>
              <Redo2 size={17} aria-hidden />Redo
            </button>
          </>}
        </div>}
      </>}
      {error && <div role="alert">{error}</div>}
    </section>
  )
}
