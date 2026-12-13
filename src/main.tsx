import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowLeft, Compass, BookOpen, BookPlus, Check, HardDrive, UserRound } from 'lucide-react'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/lora'
import { addCompletedBook, openLibrary, type CompletedBook, type GuestLibrary } from './catalog'
import { Demonstration } from './Demonstration'
import { ReadingNook } from './ReadingNook'
import { locationName, shelves } from './nook'
import './style.css'

function BookForm({ onAdded }: { onAdded: (book: CompletedBook) => void }) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const titleInput = useRef<HTMLInputElement>(null)

  function clearFeedback() {
    setError('')
    setNotice('')
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const form = event.currentTarget
    const data = new FormData(form)
    clearFeedback()
    setSaving(true)
    try {
      const book = await addCompletedBook({
        title: String(data.get('title')),
        author: String(data.get('author')),
        completed: data.has('completed'),
      })
      onAdded(book)
      form.reset()
      setNotice('Added “' + book.title + '” to your library.')
      titleInput.current?.focus()
    } catch {
      setError('Book not saved. Check that this browser allows site storage and has space, then try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} onInput={clearFeedback} aria-labelledby="form-title">
      <h2 id="form-title">Add a book</h2>
      <label htmlFor="title">Book title</label>
      <input id="title" name="title" ref={titleInput} required pattern=".*\S.*" readOnly={saving} />
      <label htmlFor="author">Author</label>
      <input id="author" name="author" required pattern=".*\S.*" readOnly={saving} />
      <label className="confirmation">
        <input type="checkbox" name="completed" required disabled={saving} />
        I finished this book
      </label>
      <button disabled={saving}>
        <BookPlus size={19} aria-hidden="true" />
        {saving ? 'Saving…' : 'Add to library'}
      </button>
      <div role="alert">{error}</div>
      <div role="status">{notice}</div>
    </form>
  )
}

function Collection({ library, onSelect }: {
  library: GuestLibrary
  onSelect: (book: CompletedBook, button: HTMLButtonElement) => void
}) {
  const { books, placements } = library
  const full = placements.length === shelves.flat().length
  return (
    <section aria-labelledby="collection-title">
      <h2 id="collection-title">Completed books <span className="count">{books.length}</span></h2>
      {books.length === 0 ? (
        <div className="empty">
          <h3>Your shelf is waiting</h3>
          <p>Add the first book you’ve finished to start your collection.</p>
        </div>
      ) : (
        <ul>
          {books.map(book => {
            const copy = placements.find(p => p.bookId === book.id)
            return (
              <li key={book.id}>
                <div>
                  <h3>{book.title}</h3>
                  <p>{book.author}</p>
                  <span className="completed"><Check size={16} aria-hidden="true" /> Finished</span>
                </div>
                {copy ? <span>{locationName(copy)}</span> : full ? <span>Bookcase full</span> : (
                  <button className="secondary" aria-label={`Place on shelf · ${book.title}`}
                    onClick={event => onSelect(book, event.currentTarget)}>Place on shelf</button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function Library() {
  const [demo, setDemo] = useState(false)
  const [library, setLibrary] = useState<GuestLibrary>()
  const [selected, setSelected] = useState<CompletedBook>()
  const trigger = useRef<HTMLButtonElement | null>(null)
  const [unavailable, setUnavailable] = useState(false)

  useEffect(() => {
    openLibrary().then(setLibrary, () => setUnavailable(true))
  }, [])

  const exitLabel = !library ? 'Back to my library' : library.books.length ? 'Resume my library' : 'Start my library'

  return (
    <>
      <header>
        <div className="wrap">
          <span className="brand"><BookOpen size={30} aria-hidden="true" />Virtual Library</span>
          {!demo && <span className="guest"><UserRound size={17} aria-hidden="true" />Guest</span>}
        </div>
      </header>
      <main className="wrap">
        <div className="library-heading">
          <h1 aria-live="polite">{demo ? 'Demo library' : 'My library'}</h1>
          {!selected && <button className="secondary" onClick={() => setDemo(!demo)}>
            {demo ? <ArrowLeft size={18} aria-hidden /> : <Compass size={18} aria-hidden />}
            {demo ? exitLabel : 'Tour the demo'}
          </button>}
        </div>
        {demo && <Demonstration />}
        <div hidden={demo}>
          <p className="storage">
            <HardDrive size={18} aria-hidden="true" />
            Saved only in this browser. Clearing site data will erase your library.
          </p>
          {unavailable ? (
            <div role="alert">
              Your library couldn’t open. Allow site storage, close other library tabs and reload.
            </div>
          ) : library ? (
            <>
              <ReadingNook library={library} selected={selected}
                onCancel={() => {
                  setSelected(undefined)
                  requestAnimationFrame(() => trigger.current?.focus())
                }}
                onSaved={saved => {
                  setLibrary(saved)
                  setSelected(undefined)
                }} />
              <div className="layout" inert={!!selected}>
                <BookForm onAdded={book => setLibrary(current => ({
                  ...current!, books: [book, ...current!.books],
                }))} />
                <Collection library={library} onSelect={(book, button) => {
                  trigger.current = button
                  setSelected(book)
                }} />
              </div>
            </>
          ) : <p role="status">Opening your library…</p>}
        </div>
      </main>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<Library />)
