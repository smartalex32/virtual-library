import { useLayoutEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { BindingDialog } from './BindingDialog'
import { recordedDimensionsFor, resolveBinding } from './binding'
import type { CompletedBook, DisplayAction, GuestLibrary, ShelfHistory } from './catalog'
import { EnrichEditionDialog } from './EnrichEditionDialog'
import { Credit, OmnibusEditor } from './OmnibusEditor'
import { completedEditions, volumes } from './display'
import { defaultDimensions, placeName, PlacementConflict, sameDimensions } from './nook'
import { editionLabel, ReadingError, type Edition } from './reading'

export function DisplayOptions({ library, book, history, onSaved, exit }: {
  history: ShelfHistory
  library: GuestLibrary
  book: CompletedBook
  onSaved: (library: GuestLibrary) => void
  exit: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const [editing, setEditing] = useState<'series' | 'genre' | 'omnibus'>()
  const omnibus = book.display?.omnibus
  const [confirm, setConfirm] = useState<DisplayAction>()
  const [bindingVolume, setBindingVolume] = useState<{ volumeBookId: string; edition?: Edition }>()
  const [enrichVolume, setEnrichVolume] = useState<{ volumeBookId: string; edition?: Edition }>()
  const bindingTrigger = useRef<HTMLButtonElement | null>(null)
  const enrichTrigger = useRef<HTMLButtonElement | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const copies = volumes(book)
  const editions = completedEditions(book)
  const available = editions.filter(e => !copies.some(copy => copy.edition?.id === e.id))
  const archived = book.display?.archived

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])

  useLayoutEffect(() => {
    if (bindingVolume || enrichVolume) return
    heading.current?.focus({ preventScroll: true })
    dialog.current!.scrollTop = 0
  }, [book, confirm, editing, error, bindingVolume, enrichVolume])

  async function save(action: DisplayAction) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      onSaved(await history.display(library, book.id, action))
      setConfirm(undefined)
      setEditing(undefined)
      setNotice({
        series: 'Series updated.',
        genre: 'Genre updated.',
        omnibus: 'Volume saved. Your original reading is unchanged.',
        add: 'Copy added. Choose its shelf position in the catalog.',
        unshelve: 'Copy unshelved. It’s still waiting for a place.',
        archive: 'Book archived. Your reading history is unchanged.',
        restore: 'Restored to your unshelved copies.',
        remove: 'Extra copy removed. Its edition stays in your reading history.',
      }[action.type])
    } catch (cause) {
      setError(cause instanceof ReadingError || cause instanceof PlacementConflict
        ? cause.message : 'Change not saved. Free up space and try again.')
    } finally {
      setBusy(false)
    }
  }

  function cancel() {
    if (busy) return
    if (confirm || editing) {
      setEditing(undefined)
      setConfirm(undefined)
      setError('')
    } else exit()
  }

  const removing = confirm?.type === 'remove' && copies.find(v => v.book.id === confirm.bookId)
  return <dialog ref={dialog} className="history display-options" aria-labelledby="display-title"
    onCancel={event => { event.preventDefault(); cancel() }}>
    <button className="dismiss" aria-label="Close display options" onClick={exit} disabled={busy}><X size={20} /></button>
    <h2 id="display-title" ref={heading} tabIndex={-1}>{editing === 'omnibus' ? 'Omnibus or anthology' : editing ? 'Edit ' + editing : 'Display options'}</h2>
    <p className="work"><bdi>{book.title}</bdi> · <bdi>{book.author}</bdi></p>
    {error && <p role="alert">{error}</p>}
    {!confirm && !editing && !error && <p role="status">{notice}</p>}
    {editing && editing !== 'omnibus' ? <form onSubmit={event => {
      event.preventDefault()
      void save({ type: editing, name: String(new FormData(event.currentTarget).get(editing)) })
    }}>
      <p>{editing === 'series' ? 'Use the same name on each book to browse the series during inspection.' :
        'Choose a genre to compare books in Reading patterns.'} Leave blank to remove it.</p>
      <label>{editing === 'series' ? 'Series' : 'Genre'} name
        <input name={editing} dir="auto" defaultValue={book[editing]} disabled={busy} list="classification-names" />
      </label>
      <datalist id="classification-names">
        {[...new Set(library.books.map(b => b[editing]))].map(name => name && <option key={name} value={name} />)}
      </datalist>
      <div className="history-actions">
        <button type="button" className="secondary" disabled={busy} onClick={cancel}>Cancel</button>
        <button disabled={busy}>Save {editing}</button>
      </div>
    </form> : editing ? <OmnibusEditor book={book} library={library} busy={busy} cancel={cancel}
      save={draft => save({ type: 'omnibus', draft })} /> : confirm ? <>
      {removing ? <p>Remove “<bdi>{removing.book.title}</bdi>” from your intended copies?
        This frees its position and keeps the edition in your reading history.</p> :
        <p>Archive this book and free all its positions? Your reads and ratings stay in the catalog.
          Restoring brings the copies back unshelved.</p>}
      <div className="history-actions">
        <button className="secondary" disabled={busy} onClick={cancel}>Cancel</button>
        <button disabled={busy} onClick={() => save(confirm)}>{removing ? 'Remove copy' : 'Confirm archive'}</button>
      </div>
    </> : <>
      <div className="volume-settings">
        {omnibus && <p><strong>{omnibus.kind} · {omnibus.split ? 'Separate volumes' : 'One volume'}</strong>
          <br /><Credit volume={omnibus} /></p>}
        <button className="secondary" disabled={busy} onClick={() => { setError(''); setEditing('omnibus') }}>
          {omnibus ? 'Edit volume' : 'Omnibus or anthology'}
        </button>
      </div>
      {(['series', 'genre'] as const).map(field => <div className="volume-settings" key={field}>
        {book[field] && <p>{field === 'series' ? 'Series' : 'Genre'} · <strong><bdi>{book[field]}</bdi></strong></p>}
        <button className="secondary" disabled={busy} onClick={() => { setError(''); setEditing(field) }}>
          {book[field] ? 'Edit' : 'Add'} {field}
        </button>
      </div>)}
      {archived ? <>
        <p>This book is off display. Restore it to make its copies available for placement.</p>
        <button disabled={busy} onClick={() => save({ type: 'restore' })}>Restore book</button>
      </> : <>
        {copies.map(({ book: volume, edition, label, extra }) => {
          const position = library.placements.find(p => p.bookId === volume.id)
          const resolved = resolveBinding(volume, edition)
          const recorded = recordedDimensionsFor(book, volume.id)
          const sizeNote = position && !sameDimensions(position.dimensions, defaultDimensions)
            ? `${position.dimensions.thickness} × ${position.dimensions.height} × ${position.dimensions.depth} mm`
            : recorded && (!position || !sameDimensions(recorded, position.dimensions))
              ? `Recorded ${recorded.thickness} × ${recorded.height} × ${recorded.depth} mm`
              : ''
          return <article key={volume.id} aria-label={label}>
            <div>
              <h3><bdi>{label}</bdi></h3>
              <p>
                {position ? placeName(position, library.bookcases) : 'Unshelved'}
                {sizeNote ? ` · ${sizeNote}` : ''}
                {resolved.customized ? ` · ${resolved.paletteLabel}` : ''}
              </p>
            </div>
            <div className="book-actions">
              <button className="secondary" disabled={busy} onClick={event => {
                bindingTrigger.current = event.currentTarget
                setBindingVolume({ volumeBookId: volume.id, edition })
              }}>Personalize binding</button>
              <button className="secondary" disabled={busy} onClick={event => {
                enrichTrigger.current = event.currentTarget
                setEnrichVolume({ volumeBookId: volume.id, edition })
              }}>Enrich edition</button>
              {position && <button className="secondary" disabled={busy}
                onClick={() => save({ type: 'unshelve', bookId: volume.id })}>Unshelve</button>}
              {extra && <button className="secondary" disabled={busy}
                onClick={() => setConfirm({ type: 'remove', bookId: volume.id })}>Remove copy</button>}
            </div>
          </article>
        })}
        {available.map(edition => <article key={edition.id} aria-label={editionLabel(edition)}>
          <h3><bdi>{editionLabel(edition)}</bdi></h3>
          <button disabled={busy} onClick={() => save({ type: 'add', editionId: edition.id })}>Add copy</button>
        </article>)}
        {editions.length < 2 && <p>To add another copy, record a second edition in Reading history.</p>}
        <button className="secondary" disabled={busy} onClick={() => setConfirm({ type: 'archive' })}>Archive book</button>
      </>}
    </>}
    {bindingVolume && (
      <BindingDialog
        history={history}
        library={library}
        work={book}
        volumeBookId={bindingVolume.volumeBookId}
        edition={bindingVolume.edition}
        onSaved={onSaved}
        exit={() => {
          setBindingVolume(undefined)
          requestAnimationFrame(() => bindingTrigger.current?.focus())
        }}
      />
    )}
    {enrichVolume && (
      <EnrichEditionDialog
        library={library}
        work={book}
        volumeBookId={enrichVolume.volumeBookId}
        edition={enrichVolume.edition}
        onSaved={saved => {
          onSaved(saved)
          setNotice('Edition details updated.')
        }}
        exit={() => {
          setEnrichVolume(undefined)
          requestAnimationFrame(() => enrichTrigger.current?.focus())
        }}
      />
    )}
  </dialog>
}
