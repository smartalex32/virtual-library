import { useEffect, useId, useRef, useState } from 'react'
import { FocusButton } from './ShelfFocus'
import { Explore } from './Explore'
import { Plus } from 'lucide-react'
import { placeBook, type CompletedBook, type GuestLibrary } from './catalog'
import { locationName, occupant, PlacementConflict, shelves, type Position } from './nook'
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
  const [preview, setPreview] = useState<Position>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const room = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!selected) return
    setNotice('')
    room.current?.querySelector('input')?.focus({ preventScroll: true })
    room.current?.scrollIntoView({ block: 'center' })
  }, [selected])

  async function confirm() {
    if (!selected || !preview || saving) return
    setSaving(true)
    setError('')
    try {
      const saved = await placeBook(selected.id, preview)
      setNotice(`Placed “${selected.title}” on ${locationName(preview)}.`)
      setPreview(undefined)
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
    <section className="nook" aria-labelledby={titleId} ref={room} tabIndex={-1}>
      <div className="nook-heading">
        <h2 id={titleId}>Reading Nook</h2>
        <span>{placements.length} on display</span>
        {!selected && <div className="nook-actions">
          <FocusButton library={library} />
          <Explore library={library} demo={demo} />
        </div>}
      </div>
      {selected && <p id="instructions">Choose an open position for <strong>“{selected.title}”</strong>.</p>}
      <div className="room" role={selected ? 'radiogroup' : 'group'}
        aria-label="Bookcase" aria-describedby={selected ? 'instructions' : undefined}>
        <img src={armchair} alt="Armchair by an arched window" />
        <div className="bookcase">
          {shelves.map(row => (
            <div className="shelf" key={row[0].shelf}>
              {row.map(position => {
                const copy = occupant(placements, position)
                const name = locationName(position)
                if (copy) {
                  const book = books.find(b => b.id === copy.bookId)!
                  const label = `${name} · ${book.title} by ${book.author}`
                  return (
                    <span className="spine" key={name} role="img" aria-label={label}
                      title={label} data-binding={parseInt(copy.bookId[0], 16) % 3}>
                      <bdi>{book.title}</bdi>
                    </span>
                  )
                }
                if (!selected) return <span key={name} />
                return (
                  <label className="space" key={name}>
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
          <button className="secondary" disabled={saving} onClick={() => {
            setPreview(undefined)
            setError('')
            onCancel()
          }}>Cancel</button>
          <button disabled={!preview || saving} onClick={confirm}>
            {saving ? 'Saving…' : 'Confirm placement'}
          </button>
          {error && <div role="alert">{error}</div>}
        </div>
      ) : <p className="notice" aria-live="polite">{notice}</p>}
    </section>
  )
}
