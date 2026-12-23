import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowLeft, Compass, BookOpen, BookPlus, Check, HardDrive, Layers, NotebookPen, Search, UserRound, X } from 'lucide-react'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/lora'
import { bindingCssVars, bindingDataAttrs, resolveBinding } from './binding'
import { ShelfHistory, addToLibrary, matchingVolume, openLibrary, searchCompletedBooks, type BookInput, type CatalogBook, type CompletedBook, type GuestLibrary } from './catalog'
import { CatalogFiles, ExportButton } from './CatalogBackup'
import { CollectionsDialog } from './CollectionsDialog'
import { collectionsForWork } from './collections'
import { resolveWorkDestination } from './destinations'
import { Demonstration } from './Demonstration'
import { CatalogInspection } from './ShelfFocus'
import { JournalDialog } from './JournalDialog'
import { MilestonePanel, BookEmblem } from './MilestonePanel'
import { ReadingTotals } from './ReadingTotalsDialog'
import { ReadingHistoryDialog } from './ReadingHistoryDialog'
import { DisplayOptions } from './DisplayOptions'
import { displayCounts, volumes } from './display'
import { Credit } from './OmnibusEditor'
import { historyOf, overallRating } from './reading'
import { ReadingNook } from './ReadingNook'
import type { Carrying } from './Carry'
import { caseShelves, isShelved, onLockedShelf, placeName } from './nook'
import { activeBookcases } from './scene/layout'
import './style.css'

function BookForm({ onAdded }: { onAdded: (library: GuestLibrary) => void }) {
  const [saving, setSaving] = useState(false)
  const [unsaved, setUnsaved] = useState<BookInput>()
  const [notice, setNotice] = useState('')
  const titleInput = useRef<HTMLInputElement>(null)
  const authorInput = useRef<HTMLInputElement>(null)

  function clearFeedback() {
    setUnsaved(undefined)
    setNotice('')
  }

  async function save(form: HTMLFormElement, planning: boolean) {
    if (saving) return
    if (planning && (!titleInput.current?.reportValidity() || !authorInput.current?.reportValidity())) return
    const data = new FormData(form)
    clearFeedback()
    setSaving(true)
    const input = {
      title: String(data.get('title')),
      author: String(data.get('author')),
      completed: !planning && data.has('completed'),
    }
    try {
      const saved = await addToLibrary(input)
      onAdded(saved)
      form.reset()
      if (planning) {
        setNotice(`Added “${input.title.trim()}” to your reading list.`)
      } else {
        const added = saved.books[0]
        const copy = added ? saved.placements.find(p => p.bookId === added.id) : undefined
        if (copy) {
          setNotice(`Added “${added.title}” and placed automatically on ${placeName(copy, saved.bookcases)}.`)
        } else if (added && resolveWorkDestination(saved, added.id).effectiveMode === 'manual') {
          setNotice(`Added “${added.title}” to your library (waiting in Manual mode).`)
        } else {
          setNotice(`Added “${input.title.trim()}” to your library.`)
        }
      }
      titleInput.current?.focus()
    } catch {
      setUnsaved(input)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={event => { event.preventDefault(); void save(event.currentTarget, false) }} onInput={clearFeedback} aria-labelledby="form-title">
      <h2 id="form-title">Add a book</h2>
      <label htmlFor="title">Book title</label>
      <input id="title" name="title" ref={titleInput} required pattern=".*\S.*" readOnly={saving} />
      <label htmlFor="author">Author</label>
      <input id="author" name="author" ref={authorInput} required pattern=".*\S.*" readOnly={saving} />
      <label className="confirmation">
        <input type="checkbox" name="completed" required disabled={saving} />
        I finished this book
      </label>
      <button disabled={saving}>
        <BookPlus size={19} aria-hidden="true" />
        {saving ? 'Saving…' : 'Add to library'}
      </button>
      <button className="secondary plan" type="button" disabled={saving}
        onClick={event => void save(event.currentTarget.form!, true)}>Plan to read</button>
      <div role="alert">{unsaved && <>
        Book not saved. Free up space and retry, or export your catalog with “<bdi>{unsaved.title}</bdi>” before leaving.
      </>}</div>
      {unsaved && <ExportButton unsaved={unsaved} />}
      <div role="status">{notice}</div>
    </form>
  )
}

function Collection({ library, history, onSelect, onCarry, onSaved }: {
  history: ShelfHistory
  onSaved: (library: GuestLibrary) => void
  onCarry: (book: CompletedBook) => void
  library: GuestLibrary
  onSelect: (book: CompletedBook, button: HTMLButtonElement) => void
}) {
  const { books, placements, unfinished = [] } = library
  const [journalId, setJournalId] = useState<string>()
  const [collectionsWorkId, setCollectionsWorkId] = useState<string>()
  const collectionsTrigger = useRef<HTMLButtonElement>(null)
  function journalButton(book: CatalogBook) {
    return <button className="secondary" aria-haspopup="dialog" aria-label={`Journal · ${book.title}`}
      onClick={() => setJournalId(book.id)}>Journal</button>
  }
  function collectionsButton(book: CatalogBook) {
    return <button className="secondary" aria-haspopup="dialog" aria-label={`Collections · ${book.title}`}
      onClick={event => {
        collectionsTrigger.current = event.currentTarget
        setCollectionsWorkId(book.id)
      }}>Collections</button>
  }
  function collectionBadges(book: CatalogBook) {
    const items = collectionsForWork(library, book.id)
    if (!items.length) return null
    return <div className="book-collections" aria-label={`Collections for ${book.title}`}>
      {items.map(col => <span key={col.id} className="collection-badge" data-kind={col.kind}>
        {col.kind === 'smart' ? 'Filter' : 'Manual'} · <bdi>{col.name}</bdi>
      </span>)}
    </div>
  }
  const [query, setQuery] = useState('')
  const [inspecting, inspect] = useState<CompletedBook>()
  const [displayId, setDisplayId] = useState<string>()
  const displayBook = books.find(book => book.id === displayId)
  const counts = displayCounts(library)
  const [historyId, setHistoryId] = useState<string>()
  const groups = [
    { heading: 'Reading list', group: unfinished.filter(book => book.attempts.length) },
    { heading: 'Book journals', group: unfinished.filter(book => !book.attempts.length) },
  ]
  const historyBook = books.find(book => book.id === historyId) ?? unfinished.find(book => book.id === historyId)
  const historyTrigger = useRef<HTMLButtonElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const results = searchCompletedBooks(books, query)
  const furnished = activeBookcases(library.bookcases)
  const cases = furnished.length
  const full = placements.filter(isShelved).length >= furnished.flatMap(entry => caseShelves(entry.config).flat()).length
  function placementButton(book: CompletedBook, placed: boolean) {
    if (book.display?.archived) return null
    if (!cases) return <span>No bookcase</span>
    if (!placed && full) return <span>{cases > 1 ? 'Bookcases full' : 'Bookcase full'}</span>
    return <button className="secondary" aria-label={`${placed ? 'Move' : 'Place on shelf'} · ${book.title}`}
      onClick={event => onSelect(book, event.currentTarget)}>{placed ? 'Move' : 'Place on shelf'}</button>
  }

  return (
    <div className="collection">
      {groups.map(({ group, heading }) => group.length > 0 && <section key={heading} aria-label={heading}>
        <h2>{heading} <span className="count">{group.length}</span></h2>
        <ul>{group.map(book => {
          const last = book.attempts.at(-1)
          return <li key={book.id} data-binding={parseInt(book.id[0], 16) % 3}>
            <div>
              <h3><bdi>{book.title}</bdi></h3>
              <p><bdi>{book.author}</bdi></p>
              {book.favorite && <strong className="reading-state">Favorite</strong>}
              <strong className="reading-state">{!last ? 'Journal only' : last.state === 'planned' ? 'Planned' :
                (last.state === 'reading' ? 'Reading' : 'Abandoned') + ' · ' + last.percent + '%'}</strong>
              {collectionBadges(book)}
            </div>
            <div className="book-actions">
              <button aria-haspopup="dialog" aria-label={`Track reading · ${book.title}`}
                onClick={() => setHistoryId(book.id)}>Track reading</button>
              {journalButton(book)}
              {collectionsButton(book)}
            </div>
          </li>
        })}</ul>
      </section>)}
      <section aria-labelledby="collection-title">
      <h2 id="collection-title">
        <BookEmblem emblem={library.milestones?.emblem} />Completed books <span className="count">{books.length}</span>
      </h2>
      {library.milestones && <MilestonePanel key={library.milestones.earnedThrough} library={library} onSaved={onSaved} />}
      {books.length === 0 ? (
        <div className="empty">
          <h3>Your shelf is waiting</h3>
          <p>Add the first book you’ve finished to start your collection.</p>
        </div>
      ) : (
        <>
          <div className="catalog-totals">
            <p className="display-counts" aria-live="polite">
              {counts.placed} placed + {counts.waiting} waiting · <strong>{counts.intended} intended</strong>
              <br />{counts.archived} archived · {counts.completions} {counts.completions === 1 ? 'completion' : 'completions'}
            </p>
            <ReadingTotals library={library} onSaved={onSaved} />
          </div>
          <div className="catalog-search">
            <Search size={19} aria-hidden />
            <input ref={search} type="search" dir="auto" aria-label="Search completed books" aria-description="Search by title or author"
              placeholder="Search by title or author" value={query}
              onChange={event => setQuery(event.target.value)}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing) return
                if (event.key === 'Enter' && results.length) {
                  event.preventDefault()
                  inspect(matchingVolume(results[0], query))
                }
                if (event.key === 'Escape') setQuery('')
              }} />
            {query && <button aria-label="Clear search" onClick={() => {
              setQuery('')
              search.current?.focus()
            }}><X size={19} aria-hidden /></button>}
          </div>
          <p className="search-summary" aria-live="polite">
            {query.trim() && (results.length
              ? <>{results.length} of {books.length} {books.length === 1 ? 'book' : 'books'}
                <span className="keyboard-hint"> · Press Enter to inspect the first result</span></>
              : 'No matches. Try another title or author.')}
          </p>
          <ul>
            {results.map(book => {
              const rating = overallRating(historyOf(book))
              const copy = placements.find(p => p.bookId === book.id)
              const locked = !!(copy && isShelved(copy) && (copy.locked || onLockedShelf(library.protection, copy)))
              const location = book.display?.archived ? 'Archived' : copy ? `${placeName(copy, library.bookcases)}${locked ? ' · Locked' : ''}` : 'Unshelved'
              const omnibus = book.display?.omnibus
              const [primary, ...extras] = volumes(book)
              const resolved = resolveBinding(primary.book, primary.edition)
              return (
                <li key={book.id} data-binding={parseInt(book.id[0], 16) % 3}
                  style={bindingCssVars(resolved)} {...bindingDataAttrs(resolved)}>
                  <div>
                    <h3><bdi>{book.title}</bdi></h3>
                    <p><bdi>{book.author}</bdi></p>
                    <span className="completed"><Check size={16} aria-hidden /> Finished · {location}</span>
                    {omnibus && <p><Credit volume={omnibus} /></p>}
                    {extras.length > 0 && !book.display?.archived && <p><bdi>{primary.label}</bdi></p>}
                    {book.favorite && <strong className="reading-state">Favorite</strong>}
                    {rating !== null && <strong className="reading-state">Overall · {rating} / 5</strong>}
                    {book.attempts?.at(-1)?.state === 'reading' &&
                      <strong className="reading-state">Rereading · {book.attempts.at(-1)!.percent}%</strong>}
                    {collectionBadges(book)}
                  </div>
                  <div className="book-actions">
                    <button aria-label={`Inspect ${primary.book.title} by ${book.author} · ${location}`}
                      onClick={() => inspect(primary.book)}>Inspect</button>
                    <button ref={historyId === book.id ? historyTrigger : undefined} className="secondary" aria-haspopup="dialog" aria-label={`Reading history · ${book.title}`}
                      onClick={() => setHistoryId(book.id)}>Reading history</button>
                    {placementButton(primary.book, !!copy)}
                    <button className="secondary" aria-haspopup="dialog" aria-label={`Display options · ${book.title}`}
                      onClick={() => setDisplayId(book.id)}>Display options</button>
                    {journalButton(book)}
                    {collectionsButton(book)}
                  </div>
                  {!book.display?.archived && extras.map(({ book: volume, label }) => {
                    const position = placements.find(p => p.bookId === volume.id)
                    const extraLocked = !!(position && isShelved(position) && (position.locked || onLockedShelf(library.protection, position)))
                    const place = position ? `${placeName(position, library.bookcases)}${extraLocked ? ' · Locked' : ''}` : 'Unshelved'
                    return <div key={volume.id} className="extra-copy">
                      <div><strong><bdi>{label}</bdi></strong><p>{place}</p></div>
                      <div className="book-actions">
                        <button aria-label={`Inspect ${volume.title} · ${place}`} onClick={() => inspect(volume)}>Inspect</button>
                        {placementButton(volume, !!position)}
                      </div>
                    </div>
                  })}
                </li>
              )
            })}
          </ul>
          {inspecting && <CatalogInspection library={library} history={history} onSaved={onSaved} book={inspecting}
            onCarry={onCarry} exit={() => inspect(undefined)} />}
        </>
      )}
      </section>
      {journalId && <JournalDialog library={library} workId={journalId} onSaved={onSaved} exit={() => setJournalId(undefined)} />}
      {collectionsWorkId && <CollectionsDialog library={library} workId={collectionsWorkId} onSaved={onSaved} exit={() => {
        const trigger = collectionsTrigger.current
        setCollectionsWorkId(undefined)
        if (trigger) requestAnimationFrame(() => trigger.focus())
      }} />}
      {displayBook && <DisplayOptions history={history} book={displayBook} library={library} onSaved={onSaved} exit={() => setDisplayId(undefined)} />}
      {historyBook && <ReadingHistoryDialog book={historyBook} onSaved={saved => {
        if (!historyBook.completed && saved.books.some(b => b.id === historyId)) setQuery('')
        onSaved(saved)
      }} exit={() => {
        const trigger = historyTrigger.current
        setHistoryId(undefined)
        if (trigger) requestAnimationFrame(() => trigger.focus())
      }} />}
    </div>
  )
}

function Library() {
  const [history] = useState(() => new ShelfHistory())
  const [journal, showJournal] = useState(false)
  const [collectionsOpen, setCollectionsOpen] = useState(false)
  const [demo, setDemo] = useState(false)
  const [library, setLibrary] = useState<GuestLibrary>()
  const [selected, setSelected] = useState<CompletedBook>()
  const [grouping, setGrouping] = useState(false)
  const [carrying, carry] = useState<Carrying>()
  const trigger = useRef<HTMLButtonElement | null>(null)
  const collectionsTrigger = useRef<HTMLButtonElement>(null)
  const [unavailable, setUnavailable] = useState(false)

  useEffect(() => {
    openLibrary().then(setLibrary, () => setUnavailable(true))
  }, [])

  const exitLabel = !library ? 'Back to my library' : (library.books.length || library.unfinished?.length) ? 'Resume my library' : 'Start my library'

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
          {!selected && !carrying && !grouping && <div className="library-tools">
            {!demo && library && !!(library.books.length || library.unfinished?.length) && <button className="secondary" aria-haspopup="dialog" onClick={() => showJournal(true)}>
              <NotebookPen size={18} aria-hidden />Reading journal
            </button>}
            {!demo && library && !!(library.books.length || library.unfinished?.length || library.collections?.length) && <button ref={collectionsTrigger} className="secondary" aria-haspopup="dialog" onClick={() => setCollectionsOpen(true)}>
              <Layers size={18} aria-hidden />Collections
            </button>}
            <button className="secondary" onClick={() => setDemo(!demo)}>
              {demo ? <ArrowLeft size={18} aria-hidden /> : <Compass size={18} aria-hidden />}
              {demo ? exitLabel : 'Tour the demo'}
            </button>
          </div>}
        </div>
        {demo && <Demonstration />}
        {journal && library && <JournalDialog library={library} onSaved={setLibrary} exit={() => showJournal(false)} />}
        {collectionsOpen && library && <CollectionsDialog library={library} onSaved={setLibrary} exit={() => {
          setCollectionsOpen(false)
          requestAnimationFrame(() => collectionsTrigger.current?.focus())
        }} />}
        <div hidden={demo}>
          <div className="storage">
            <p><HardDrive size={18} aria-hidden="true" />
              Saved only in this browser. Clearing site data will erase your library.</p>
            {library && !selected && !carrying && !grouping &&
              <CatalogFiles empty={!library.books.length && !library.unfinished?.length} onSaved={setLibrary} />}
          </div>
          {unavailable ? (
            <div role="alert">
              Your library couldn’t open. Allow site storage, close other library tabs and reload.
            </div>
          ) : library ? (
            <>
              <ReadingNook history={history} library={library} selected={selected} grouping={grouping} onGrouping={setGrouping} carrying={carrying} carry={carry}
                onCancel={() => {
                  setSelected(undefined)
                  requestAnimationFrame(() => trigger.current?.focus())
                }}
                onSaved={saved => {
                  carry(undefined)
                  setLibrary(saved)
                  setSelected(undefined)
                }} />
              <div className="layout" inert={!!selected || !!carrying || grouping}>
                <BookForm onAdded={setLibrary} />
                <Collection history={history} library={library} onSaved={setLibrary} onCarry={book => carry({ book, inExplore: false })} onSelect={(book, button) => {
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
